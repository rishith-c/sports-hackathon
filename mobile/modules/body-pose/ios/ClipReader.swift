import AVFoundation
import Foundation
import Vision
import simd

/// What the camera writes into its own films, so they can be measured later as well as they were filmed.
struct FilmNotes: Codable {
  /// Date.now() of the first frame, in milliseconds.
  var startMs: Double
  /// Upright field of view from top to bottom, in radians.
  var fov: Double
  /// [seconds from the first frame, up.x, up.y, up.z]
  var up: [[Double]]

  func up(at t: Double) -> SIMD3<Double>? {
    guard let i = up.indices.min(by: { abs(up[$0][0] - t) < abs(up[$1][0] - t) }), up[i].count == 4 else { return nil }
    return SIMD3(up[i][1], up[i][2], up[i][3])
  }
}

/// A film, measured.
struct Film {
  var events: [Tracked] = []
  var fps = 0.0
  /// Seconds from the first frame. `off` is how far each can be from the truth.
  var contact: (takeoff: Double, land: Double, off: Double)?
  var startMs = 0.0
  var near: String?
  var facing = 0
  var hipRise: Double?
  var problem: String?
}

/// Measures a jump in a saved film: a quick look at about 30 frames a second, then every frame where the feet leave and touch the floor.
enum ClipReader {
  private struct Shot { var t: Double; var people: [Body2D] }
  private struct Line { var t: Double; var b: Body2D }

  static func read(_ url: URL, height: Double, jump: Bool) async throws -> Film {
    let asset = AVURLAsset(url: url)
    guard let track = try await asset.loadTracks(withMediaType: .video).first else { return Film(problem: "This file has no video in it.") }
    let (size, transform, rate, length) = try await (track.load(.naturalSize), track.load(.preferredTransform), track.load(.nominalFrameRate), asset.load(.duration))
    var film = Film(fps: Double(rate))
    var notes: FilmNotes?
    for item in try await asset.load(.commonMetadata) where item.commonKey == .commonKeyDescription {
      if let text = try await item.load(.stringValue) { notes = try? JSONDecoder().decode(FilmNotes.self, from: Data(text.utf8)) }
    }
    film.startMs = notes?.startMs ?? 0
    let (orientation, sideways) = turned(transform)
    let upright = sideways ? CGSize(width: size.height, height: size.width) : size
    let reader = BodyReader()

    func shots(_ from: Double, _ to: Double, every gap: Double) throws -> [Shot] {
      let r = try AVAssetReader(asset: asset)
      r.timeRange = CMTimeRange(start: CMTime(seconds: max(0, from), preferredTimescale: 6000), end: CMTime(seconds: to, preferredTimescale: 6000))
      let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange])
      out.alwaysCopiesSampleData = false
      r.add(out)
      guard r.startReading() else { throw r.error ?? CocoaError(.fileReadCorruptFile) }
      var list: [Shot] = [], next = -1.0
      while let sample = out.copyNextSampleBuffer() {
        try Task.checkCancellation()
        let t = CMSampleBufferGetPresentationTimeStamp(sample).seconds
        guard t >= next, let picture = CMSampleBufferGetImageBuffer(sample) else { continue }
        next = t + gap - 0.002
        let view = CameraView(aspect: upright.width / upright.height, fov: notes?.fov ?? 0, up: notes?.up(at: t))
        autoreleasepool { list.append(Shot(t: t, people: reader.read(picture, orientation, view))) }
      }
      return list
    }

    let quick = try shots(0, min(30, length.seconds + 1), every: 1.0 / 30)
    guard quick.contains(where: { !$0.people.isEmpty }) else { film.problem = "Nobody was found in this film."; return film }

    // Everybody in view is followed. The player is whoever jumps, or else the biggest person.
    let tracks = follow(quick)
    var best: (line: [Line], span: (Double, Double))?
    if jump {
      for line in tracks {
        if let f = flight(line, height), best == nil || f.1 - f.0 > best!.span.1 - best!.span.0 { best = (line, f) }
      }
    }
    var line = best?.line ?? tracks.max { weight($0) < weight($1) } ?? []

    if let (a, b) = best?.span {
      // Every single frame around take-off and landing, and the same person in them.
      for (from, to) in [(a - 0.2, a + 0.16), (b - 0.2, b + 0.2)] {
        for shot in try shots(from, to, every: 0) {
          guard !line.contains(where: { abs($0.t - shot.t) < 1e-4 }),
            let i = line.indices.min(by: { abs(line[$0].t - shot.t) < abs(line[$1].t - shot.t) }),
            let same = shot.people.min(by: { simd_distance($0.hip.p, line[i].b.hip.p) < simd_distance($1.hip.p, line[i].b.hip.p) }),
            simd_distance(same.hip.p, line[i].b.hip.p) < 0.4 * (line[i].b.length ?? 1) else { continue }
          line.append(Line(t: shot.t, b: same))
          line.sort { $0.t < $1.t }
        }
      }
    }
    guard line.count > 3 else { film.problem = "Nobody stayed in view long enough to measure."; return film }

    // One fixed scale for the whole film, from the player's own height.
    line = clean(line)
    let lengths = line.filter { best == nil || $0.t < best!.span.0 || $0.t > best!.span.1 }.compactMap(\.b.length).sorted()
    guard !lengths.isEmpty else { film.problem = "The whole body has to be in the picture."; return film }
    let scale = Share.length * height / lengths[lengths.count * 7 / 10]
    for i in line.indices { for k in line[i].b.j.indices { line[i].b.j[k].p *= scale } }

    let floor = Floor(line, best?.span, height)
    for i in line.indices { for k in line[i].b.j.indices { line[i].b.j[k].p.y -= floor.at(line[i].t) } }

    if let span = best?.span {
      film.contact = contact(line, span, height, film.fps)
      if film.contact == nil { film.problem = "The feet were not clear enough to time the jump." }
    } else if jump {
      film.problem = "No jump was found in this film."
    }
    if let c = film.contact {
      let up = line.filter { $0.t >= c.takeoff && $0.t <= c.land && $0.b.hip.c >= seenAt }
      if let first = up.first, let top = up.map(\.b.hip.p.y).max() { film.hipRise = top - first.b.hip.p.y }
    }

    var lifter = Lifter()
    let travel = best.map { s in (line.last { $0.t <= s.span.1 }?.b.hip.p.x ?? 0) - (line.last { $0.t <= s.span.0 }?.b.hip.p.x ?? 0) } ?? 0
    // Which way the player faces does not change during a jump, so look at the whole film first.
    for _ in 0..<2 { for l in line { lifter.update(l.b, height: height, travel: abs(travel) > 0.4 * height ? travel / height : 0) } }
    film.near = lifter.near; film.facing = lifter.facing
    film.events = line.map { l in
      let f = lifter.lift(l.b, height: height)
      return Tracked(t: l.t, joints: f.joints, foot: f.foot, confidence: l.b.confidence, seen: f.seen)
    }
    // The first event is always the film's first picture, also when nobody was seen in it yet.
    if var first = film.events.first, let start = quick.first?.t, first.t > start {
      first.t = start; first.confidence = 0; first.seen = []
      film.events.insert(first, at: 0)
    }
    return film
  }

  /// Joins the people of each frame into one line per person.
  private static func follow(_ shots: [Shot]) -> [[Line]] {
    var lines: [[Line]] = []
    for shot in shots {
      var free = shot.people
      for i in lines.indices {
        guard let last = lines[i].last, shot.t - last.t < 0.7, let size = last.b.length ?? lines[i].compactMap(\.b.length).last,
          let k = free.indices.min(by: { simd_distance(free[$0].hip.p, last.b.hip.p) < simd_distance(free[$1].hip.p, last.b.hip.p) }),
          simd_distance(free[k].hip.p, last.b.hip.p) < (0.35 + 2 * (shot.t - last.t)) * size else { continue }
        lines[i].append(Line(t: shot.t, b: free.remove(at: k)))
      }
      for b in free where b.confidence >= 0.35 { lines.append([Line(t: shot.t, b: b)]) }
    }
    return lines.filter { $0.count > 5 }
  }

  private static func weight(_ l: [Line]) -> Double { l.reduce(0) { $0 + ($1.b.length ?? 0) } }

  /// The longest stretch in which the lower ankle is well off the floor and the hips go up and come down.
  private static func flight(_ raw: [Line], _ h: Double) -> (Double, Double)? {
    let line = clean(raw)
    let lengths = line.compactMap(\.b.length).sorted()
    guard !lengths.isEmpty else { return nil }
    let unit = Share.length / lengths[lengths.count * 7 / 10]
    let s = line.compactMap { l -> (t: Double, a: Double, hip: Double)? in
      let feet = [l.b[.lAnkle], l.b[.rAnkle]].filter { $0.c >= seenAt }.map { $0.p.y * unit }
      return feet.isEmpty || l.b.hip.c < seenAt ? nil : (l.t, feet.min()!, l.b.hip.p.y * unit)
    }
    var best: (Double, Double)?, i = 1
    while i < s.count {
      // Feet that rise faster than any step, from a floor that is where they stood a moment ago.
      let rest = s[..<i].filter { $0.t > s[i].t - 0.8 }.map(\.a).min()!
      guard s[i].a - rest > 0.065 else { i += 1; continue }
      var k = i
      while k + 1 < s.count {
        let v = (s[k + 1].a - s[k].a) / max(0.004, s[k + 1].t - s[k].t)
        if s[k].t - s[i].t > 0.08, s[k + 1].a - rest < 0.05 || (s[k].hip < s[i].hip && abs(v) < 0.25) { break }
        if s[k].t - s[i].t > 1.2 { break }
        k += 1
      }
      let hips = s[i...k].map(\.hip), a = s[i].t, b = s[min(k + 1, s.count - 1)].t
      let low = s[..<i].filter { $0.t > a - 0.5 }.map(\.hip).min()!
      if b - a > 0.1, b - a < 1.15, hips.max()! - low > 0.1, hips.max()! - max(s[i].hip, s[k].hip) > 0.008, best == nil || b - a > best!.1 - best!.0 { best = (a, b) }
      i = k + 1
    }
    return best
  }

  /// Where the floor is: under the feet before the jump and under the feet after it, and a straight line between.
  private struct Floor {
    var a = (t: 0.0, y: 0.0), b = (t: 1.0, y: 0.0)
    init(_ line: [Line], _ span: (Double, Double)?, _ h: Double) {
      func low(_ from: Double, _ to: Double) -> Double? {
        let ys = line.filter { $0.t >= from && $0.t <= to }.flatMap { l in
          [(P.lAnkle, Share.ankleHeight), (.rAnkle, Share.ankleHeight)].compactMap { l.b[$0.0].c >= seenAt ? l.b[$0.0].p.y - $0.1 * h : nil }
        }.sorted()
        return ys.isEmpty ? nil : ys[ys.count / 5]
      }
      guard let span else {
        let hands = line.flatMap { l in [P.lWrist, .rWrist].compactMap { l.b[$0].c >= seenAt ? l.b[$0].p.y - Share.wristHeight * h : nil } }.sorted()
        let y = min(low(-1, .infinity) ?? 0, hands.isEmpty ? .infinity : hands[hands.count / 5])
        a.y = y; b.y = y
        return
      }
      let before = low(span.0 - 0.5, span.0 - 0.14), after = low(span.1 + 0.05, span.1 + 0.4)
      a = (span.0, before ?? after ?? 0); b = (span.1, after ?? before ?? 0)
    }
    func at(_ t: Double) -> Double { a.y + (b.y - a.y) * max(0, min(1, (t - a.t) / max(0.01, b.t - a.t))) }
  }

  /// How far the ankle has risen from where it stood when the toes leave the floor, and when the foot touches it again, as a share of body height.
  /// Measured on 11 real jumps by stepping through the frames by eye: 0.035 and 0.045, each give or take 0.02.
  /// The times then scatter by 25 to 32 ms around the times by eye (30 frames a second films), so 30 ms is what we say.
  private static let ankleAtTakeoff = 0.035, ankleAtLanding = 0.045, ankleOff = 0.03

  /// The moment the last foot leaves and the first foot lands, finer than one frame. Each foot is compared with its own place on the floor.
  private static func contact(_ line: [Line], _ span: (Double, Double), _ h: Double, _ fps: Double) -> (takeoff: Double, land: Double, off: Double)? {
    let feet = [P.lAnkle, .rAnkle].compactMap { k -> (before: Double, after: Double, k: P)? in
      func level(_ from: Double, _ to: Double) -> Double? {
        let ys = line.filter { $0.t >= from && $0.t <= to && $0.b[k].c >= seenAt }.map(\.b[k].p.y).sorted()
        return ys.isEmpty ? nil : ys[ys.count / 2]
      }
      let before = level(span.0 - 0.5, span.0 - 0.14) ?? level(span.0 - 1, span.0 - 0.06), after = level(span.1 + 0.05, span.1 + 0.4)
      guard let one = before ?? after else { return nil }
      return (before ?? one, after ?? one, k)
    }
    func rise(_ after: Bool) -> [(t: Double, y: Double)] {
      line.compactMap { l in
        let up = feet.filter { l.b[$0.k].c >= seenAt }.map { l.b[$0.k].p.y - (after ? $0.after : $0.before) }
        return up.min().map { (l.t, $0) }
      }
    }
    func cross(_ list: [(t: Double, y: Double)], _ y: Double) -> Double? {
      for i in list.indices.dropLast() where list[i].y >= y && list[i + 1].y < y {
        return list[i].t + (list[i + 1].t - list[i].t) * (list[i].y - y) / (list[i].y - list[i + 1].y)
      }
      return nil
    }
    guard let top = rise(false).filter({ $0.t >= span.0 && $0.t <= span.1 }).max(by: { $0.y < $1.y }),
      let off = cross(rise(false).filter { $0.t <= top.t && $0.t > span.0 - 0.3 }.reversed(), ankleAtTakeoff * h),
      let on = cross(rise(true).filter { $0.t >= top.t && $0.t < span.1 + 0.3 }, ankleAtLanding * h), on - off > 0.08 else { return nil }
    return (off, on, max(ankleOff, 0.5 / max(1, fps)))
  }

  /// Takes out single wild points and fills them from their neighbours, then smooths evenly to both sides, so nothing is late.
  private static func clean(_ line: [Line]) -> [Line] {
    guard line.count > 4 else { return line }
    var out = line
    let size = line.compactMap(\.b.length).sorted()
    guard !size.isEmpty else { return line }
    let unit = size[size.count / 2]
    for k in P.allCases {
      var good = line.indices.filter { line[$0].b[k].c >= 0.15 }
      // Far from the straight line between its neighbours, and they agree with each other: wrong.
      let wild = Set(good.indices.dropFirst().dropLast().filter { n in
        let a = line[good[n - 1]], m = line[good[n]], b = line[good[n + 1]]
        let u = (m.t - a.t) / max(1e-6, b.t - a.t), guess = a.b[k].p + (b.b[k].p - a.b[k].p) * u
        return b.t - a.t < 0.2 && simd_distance(m.b[k].p, guess) > 0.12 * unit && simd_distance(a.b[k].p, b.b[k].p) < 0.15 * unit
      }.map { good[$0] })
      good.removeAll { wild.contains($0) }
      guard good.count > 2 else { continue }
      for i in line.indices {
        let t = line[i].t
        let near = good.filter { abs(line[$0].t - t) <= 0.022 }
        if near.count >= 5 {
          // Straight-line fit through about 45 ms: takes out the shake of fast films and keeps the speed.
          var w = 0.0, tt = 0.0, pp = SIMD2<Double>(0, 0)
          for n in near { let c = line[n].b[k].c; w += c; tt += c * line[n].t; pp += line[n].b[k].p * c }
          tt /= w; pp /= w
          var vt = 0.0, vp = SIMD2<Double>(0, 0)
          for n in near { let c = line[n].b[k].c, d = line[n].t - tt; vt += c * d * d; vp += (line[n].b[k].p - pp) * c * d }
          out[i].b[k].p = pp + (vt > 1e-9 ? vp / vt * (t - tt) : .zero)
        } else if wild.contains(i) || line[i].b[k].c < 0.15 {
          let a = good.last { $0 < i }, b = good.first { $0 > i }
          if let a, let b {
            let u = (t - line[a].t) / max(1e-6, line[b].t - line[a].t)
            out[i].b[k].p = line[a].b[k].p + (line[b].b[k].p - line[a].b[k].p) * u
          } else if let one = a ?? b { out[i].b[k].p = line[one].b[k].p }
          out[i].b[k].c = 0
        }
      }
    }
    return out
  }

  /// How Vision has to turn the stored picture to see it upright, and whether that swaps width and height.
  static func turned(_ t: CGAffineTransform) -> (CGImagePropertyOrientation, Bool) {
    switch (t.a.rounded(), t.b.rounded(), t.c.rounded(), t.d.rounded()) {
    case (0, 1, -1, 0): (.right, true)
    case (0, -1, 1, 0): (.left, true)
    case (-1, 0, 0, -1): (.down, false)
    case (0, 1, 1, 0): (.leftMirrored, true)
    case (0, -1, -1, 0): (.rightMirrored, true)
    case (-1, 0, 0, 1): (.upMirrored, false)
    default: (.up, false)
    }
  }
}
