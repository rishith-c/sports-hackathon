import Foundation
import simd

/// One tracked frame, ready to send.
struct Tracked {
  var t = 0.0
  var joints = [Double](repeating: 0, count: 99)
  var foot = 0.0
  var confidence = 0.0
  var seen: [Int] = []
}

/// A jump found in the live frames, in seconds on the camera's clock. `from` and `to` are what the film is cut to.
struct JumpSpan {
  var from: Double, takeoff: Double, land: Double, to: Double
}

/// Watches one person's hips and lower ankle, in metres above the floor, and says when a jump is over.
struct JumpWatch {
  private struct Sample { var t, hip, ankle: Double }
  private var past: [Sample] = []
  private var takeoff: Double?, peak = 0.0
  private var landed: (takeoff: Double, land: Double)?
  /// Set when a flight ends, before the film can be cut.
  private(set) var lastLanding = -10.0

  /// `h` is the player's height in metres.
  mutating func push(t: Double, hip: Double, ankle: Double, height h: Double) -> JumpSpan? {
    if let last = past.last, t - last.t > 0.4 { past.removeAll(); takeoff = nil }
    // No ankle moves 0.35 body heights between two frames: a wrong sample.
    if let last = past.last, abs(ankle - last.ankle) > 0.35 * h, t - last.t < 0.1 { return nil }
    past.append(Sample(t: t, hip: hip, ankle: ankle))
    past.removeAll { $0.t < t - 5 }

    var cut: JumpSpan?
    if let start = takeoff {
      peak = max(peak, hip)
      // On a floor of another height the feet stop while the hips still sink.
      let before = past.last { $0.t < t - 0.12 } ?? past[0]
      let stopped = abs(ankle - before.ankle) < 0.015 * h && before.hip - hip > 0.03 * h && peak - hip > 0.08 * h
      if t - start > 1.3 { takeoff = nil }
      else if t - start > 0.12, ankle < 0.065 * h || stopped {
        takeoff = nil
        // A step or a kick lifts the feet but not the hips.
        if peak > 0.54 * h { landed = (start, t); lastLanding = t }
      }
    } else if ankle > 0.09 * h, let ground = past.last(where: { $0.ankle < 0.06 * h }), t - ground.t < 0.25, hip - ground.hip > 0.02 * h {
      // The next jump begins before the last one was handed over: hand it over now.
      if let done = landed { cut = span(done, to: ground.t, h); landed = nil }
      takeoff = ground.t; peak = hip
    }
    if let done = landed, t >= done.land + 1 { cut = span(done, to: done.land + 1, h); landed = nil }
    return cut
  }

  private func span(_ j: (takeoff: Double, land: Double), to: Double, _ h: Double) -> JumpSpan {
    JumpSpan(from: dipStart(j.takeoff, h) - 1, takeoff: j.takeoff, land: j.land, to: to)
  }

  /// When the hips started to go down for this jump.
  private func dipStart(_ takeoff: Double, _ h: Double) -> Double {
    let before = past.filter { $0.t <= takeoff && $0.t > takeoff - 2.5 }
    guard let low = before.min(by: { $0.hip < $1.hip }) else { return takeoff - 0.8 }
    let down = before.filter { $0.t <= low.t }
    guard let stand = down.map(\.hip).max(), stand - low.hip > 0.03 * h else { return takeoff - 0.8 }
    return down.last { $0.hip > stand - 0.02 * h }?.t ?? low.t
  }
}

/// Follows everybody in view through the live frames, picks the player, and turns them into 33 joints in metres.
final class LiveBody {
  var height = 1.75

  private final class Person {
    var body: Body2D, t: Double, born: Double
    var filters = [OneEuro](repeating: OneEuro(), count: P.allCases.count)
    var lifter = Lifter(), watch = JumpWatch()
    /// The last three seconds: how long the body looked, and how low the lowest foot or hand was, in picture units.
    var recent: [(t: Double, length: Double?, low: Double?)] = []
    var length = 0.0
    var out = Tracked(), jumpedAt = -100.0
    init(_ b: Body2D, _ t: Double) { body = b; self.t = t; born = t }
  }
  private var people: [Person] = []
  private weak var player: Person?
  private var last = Tracked()
  private var lastT = 0.0

  /// `steady` is false while the phone itself is being moved, so that a shaken phone is not taken for a jump.
  func push(_ bodies: [Body2D], t: Double, steady: Bool = true) -> (frame: Tracked, jump: JumpSpan?) {
    var free = bodies
    var jump: JumpSpan?
    for person in people.sorted(by: { $0.length > $1.length }) {
      let size = max(0.05, person.body.length ?? person.length)
      guard let i = free.indices.min(by: { gap(free[$0], person) < gap(free[$1], person) }), gap(free[i], person) < 0.6 * size else { continue }
      if let span = follow(person, free.remove(at: i), t, steady) { jump = span; person.jumpedAt = t; player = person }
    }
    for b in free where b.confidence >= 0.4 { let p = Person(b, t); people.append(p); _ = follow(p, b, t, steady) }
    people.removeAll { t - $0.t > 0.7 }

    // The player is the biggest person in view. Somebody else has to be clearly bigger, or to jump, to take over.
    let here = people.filter { $0.t == t }
    if let big = here.max(by: { $0.length < $1.length }) {
      if let now = player { if t - now.jumpedAt > 20, big !== now, big.length > now.length * 1.3 { player = big } } else { player = big }
    }

    let dt = lastT > 0 ? min(0.2, max(0, t - lastT)) : 0
    lastT = t
    if let p = player, p.t == t { last = p.out } else {
      // Nobody, or the player is hidden: hold still and get less sure. Never make up a movement.
      last.confidence *= exp(-dt / 0.15)
      last.seen = []
    }
    last.t = t
    return (last, jump)
  }

  private func gap(_ b: Body2D, _ p: Person) -> Double { simd_distance(b.hip.p, p.body.hip.p) }

  private func follow(_ p: Person, _ raw: Body2D, _ t: Double, _ steady: Bool) -> JumpSpan? {
    p.t = t
    let supports = [(P.lAnkle, Share.ankleHeight), (.rAnkle, Share.ankleHeight), (.lWrist, Share.wristHeight), (.rWrist, Share.wristHeight)]
    let unit = (raw.length ?? p.length) / Share.length
    p.recent.append((t, raw.length, supports.filter { raw[$0.0].c >= seenAt }.map { raw[$0.0].p.y - $0.1 * unit }.min()))
    p.recent.removeAll { $0.t < t - 3 }
    // How many metres one picture unit is. A turned or bent body only looks shorter, so nearly the longest of the last seconds counts.
    let lengths = p.recent.compactMap(\.length).sorted()
    guard !lengths.isEmpty else { p.body = raw; return nil }
    p.length = lengths[(lengths.count - 1) * 85 / 100]
    let scale = Share.length * height / p.length

    var b = raw
    for i in P.allCases {
      if raw[i].c >= seenAt { b[i].p = p.filters[i.rawValue].push(raw[i].p * scale, t) } else if raw[i].c > 0.05 { b[i].p *= scale } else { b[i] = Point(p: p.body[i].p * scale, c: 0) }
    }
    p.body = raw
    for i in P.allCases where raw[i].c <= 0.05 { p.body[i].p = b[i].p / scale }

    // The floor sits under the lowest foot or hand of the last 1.2 seconds. No jump lasts that long, so a jump does not lift it.
    let lows = p.recent.filter { $0.t > t - 1.2 }.compactMap(\.low).sorted()
    let floor = lows.isEmpty ? 0 : lows[lows.count / 10] * scale
    for i in P.allCases { b[i].p.y -= floor }

    p.lifter.update(b, height: height)
    let f = p.lifter.lift(b, height: height)
    p.out = Tracked(t: t, joints: f.joints, foot: f.foot, confidence: raw.confidence, seen: f.seen)

    guard steady, b.hip.c >= seenAt else { return nil }
    let ankles = [b[.lAnkle], b[.rAnkle]].filter { $0.c >= seenAt }.map(\.p.y)
    guard let low = ankles.min() else { return nil }
    return p.watch.push(t: t, hip: b.hip.p.y, ankle: low - Share.ankleHeight * height, height: height)
  }
}
