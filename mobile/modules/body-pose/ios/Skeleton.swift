import Foundation
import Vision
import simd

// Plain Swift, no Expo and no iOS-only calls, so the same code can be measured on a Mac.

/// The 19 points of Apple's 2D body tracker, in the order used by `Body2D.j`.
enum P: Int, CaseIterable {
  case nose, lEye, rEye, lEar, rEar, neck, lShoulder, rShoulder, lElbow, rElbow, lWrist, rWrist, root, lHip, rHip, lKnee, rKnee, lAnkle, rAnkle

  var name: VNHumanBodyPoseObservation.JointName {
    switch self {
    case .nose: .nose
    case .lEye: .leftEye
    case .rEye: .rightEye
    case .lEar: .leftEar
    case .rEar: .rightEar
    case .neck: .neck
    case .lShoulder: .leftShoulder
    case .rShoulder: .rightShoulder
    case .lElbow: .leftElbow
    case .rElbow: .rightElbow
    case .lWrist: .leftWrist
    case .rWrist: .rightWrist
    case .root: .root
    case .lHip: .leftHip
    case .rHip: .rightHip
    case .lKnee: .leftKnee
    case .rKnee: .rightKnee
    case .lAnkle: .leftAnkle
    case .rAnkle: .rightAnkle
    }
  }

  /// Index in the 33-joint order of web/src/types.ts, for points that exist there.
  var mp: Int? {
    switch self {
    case .nose: 0
    case .lEye: 2
    case .rEye: 5
    case .lEar: 7
    case .rEar: 8
    case .lShoulder: 11
    case .rShoulder: 12
    case .lElbow: 13
    case .rElbow: 14
    case .lWrist: 15
    case .rWrist: 16
    case .lHip: 23
    case .rHip: 24
    case .lKnee: 25
    case .rKnee: 26
    case .lAnkle: 27
    case .rAnkle: 28
    case .neck, .root: nil
    }
  }
}

/// Below this the tracker's point is treated as not seen.
let seenAt = 0.3

/// One tracked point. x to the right, y up. Units depend on the stage: picture heights first, metres later.
struct Point {
  var p = SIMD2<Double>(0, 0)
  var c = 0.0
}

/// One person in one frame.
struct Body2D {
  var j = [Point](repeating: Point(), count: P.allCases.count)
  subscript(_ i: P) -> Point {
    get { j[i.rawValue] }
    set { j[i.rawValue] = newValue }
  }

  /// Middle of a left and right pair, leaning on whichever was seen better.
  func mid(_ a: P, _ b: P) -> Point {
    let l = self[a], r = self[b]
    let w = l.c + r.c
    guard w > 0.01 else { return Point() }
    return Point(p: (l.p * l.c + r.p * r.c) / w, c: max(l.c, r.c))
  }
  var hip: Point { mid(.lHip, .rHip) }
  var shoulder: Point { mid(.lShoulder, .rShoulder) }
  var ankle: Point { mid(.lAnkle, .rAnkle) }

  /// Shin, thigh and trunk laid end to end. It stays the same in a crouch, so it tells the size of the body in the picture.
  var length: Double? {
    guard shoulder.c >= seenAt, hip.c >= seenAt else { return nil }
    func leg(_ h: P, _ k: P, _ a: P) -> (Double, Double)? {
      let c = min(self[h].c, self[k].c, self[a].c)
      return c >= seenAt ? (simd_distance(self[h].p, self[k].p) + simd_distance(self[k].p, self[a].p), c) : nil
    }
    let legs = [leg(.lHip, .lKnee, .lAnkle), leg(.rHip, .rKnee, .rAnkle)].compactMap { $0 }
    guard let best = legs.max(by: { $0.1 < $1.1 }) else { return nil }
    return best.0 + simd_distance(shoulder.p, hip.p)
  }

  /// How sure we are that a whole person is there.
  var confidence: Double {
    let c = [shoulder.c, hip.c, max(self[.lKnee].c, self[.rKnee].c), ankle.c]
    return c.reduce(0, +) / 4
  }
}

/// How the camera was held, so that y really is up against gravity and a lean of the phone does not bend the body.
struct CameraView {
  /// Width divided by height of the upright picture.
  var aspect: Double
  /// Upright field of view from top to bottom, in radians. 0 when unknown.
  var fov = 0.0
  /// Which way is up, in the axes of the upright picture (x right, y up, z out of the picture towards the player's back... towards the holder of the phone).
  var up: SIMD3<Double>?

  /// From the tracker's 0...1 picture coordinates to a flat upright plane through the player.
  func flat(_ x: Double, _ y: Double) -> SIMD2<Double> {
    let u = (x - 0.5) * aspect, v = y - 0.5
    guard let up, fov > 0.1 else { return [u, v] }
    let f = 0.5 / tan(fov / 2)
    let ray = SIMD3<Double>(u, v, -f)
    let yw = simd_normalize(up)
    var zw = SIMD3<Double>(0, 0, 1) - yw * yw.z
    guard simd_length(zw) > 0.3 else { return [u, v] }
    zw = simd_normalize(zw)
    let xw = simd_cross(yw, zw)
    let depth = max(0.2, -simd_dot(ray, zw))
    return SIMD2(simd_dot(ray, xw), simd_dot(ray, yw)) / depth * f
  }
}

/// Finds everybody in one picture.
struct BodyReader {
  private let request = VNDetectHumanBodyPoseRequest()

  func read(_ buffer: CVPixelBuffer, _ orientation: CGImagePropertyOrientation, _ view: CameraView) -> [Body2D] {
    let handler = VNImageRequestHandler(cvPixelBuffer: buffer, orientation: orientation)
    guard (try? handler.perform([request])) != nil else { return [] }
    return (request.results ?? []).compactMap { person in
      guard let points = try? person.recognizedPoints(.all) else { return nil }
      var b = Body2D()
      for i in P.allCases {
        guard let q = points[i.name], q.confidence > 0.05 else { continue }
        b[i] = Point(p: view.flat(q.location.x, q.location.y), c: Double(q.confidence))
      }
      return b.confidence >= 0.2 ? b : nil
    }
  }
}

/// Body measures as a share of standing height (Winter, Biomechanics and Motor Control of Human Movement).
enum Share {
  static let shoulders = 0.23, hips = 0.11, upperArm = 0.186, forearm = 0.146, thigh = 0.245, shin = 0.246
  static let ankleHeight = 0.045, ankleToToe = 0.125, heelBack = 0.03, wristHeight = 0.02
  /// Shin + thigh + trunk between Apple's points. Measured on standing people, see `Body2D.length`.
  static let length = 0.78
}

/// Turns a flat body in metres (y = 0 on the floor) into the 33 joints of web/src/types.ts.
/// Across and up come from the picture. Depth is worked out from body widths, because one camera does not measure it.
struct Lifter {
  /// Which way the chest points, seen side on: +1 clockwise from the spine (standing, facing right), -1 the other way.
  private var turn = 0.0
  /// 1 when the player faces the camera, -1 when the back is to the camera, 0 side on.
  private var front = 0.0

  /// Which way the player faces along x. 0 when facing the camera or away from it.
  var facing: Int { abs(front) > 0.75 ? 0 : (turn > 0 ? 1 : -1) }
  /// The side of the body nearest the camera, or nil when both are equally near.
  var near: String? { abs(front) > 0.75 ? nil : (turn > 0 ? "right" : "left") }

  mutating func update(_ b: Body2D, height: Double, travel: Double = 0) {
    guard b.shoulder.c >= seenAt, b.hip.c >= seenAt else { return }
    let spine = simd_normalize(b.shoulder.p - b.hip.p + [0, 1e-6])
    let side = SIMD2(spine.y, -spine.x)
    var vote = 0.0
    let ears = b.mid(.lEar, .rEar)
    if b[.nose].c >= seenAt, ears.c >= seenAt { vote += simd_dot(b[.nose].p - ears.p, side) / (0.06 * height) }
    for (h, k, a, sh, el, wr) in [(P.lHip, P.lKnee, P.lAnkle, P.lShoulder, P.lElbow, P.lWrist), (.rHip, .rKnee, .rAnkle, .rShoulder, .rElbow, .rWrist)] {
      if min(b[h].c, b[k].c, b[a].c) >= seenAt { vote += simd_dot(b[k].p - (b[h].p + b[a].p) / 2, side) / (0.06 * height) }
      if min(b[sh].c, b[el].c, b[wr].c) >= 0.5 { vote -= 0.5 * simd_dot(b[el].p - (b[sh].p + b[wr].p) / 2, side) / (0.06 * height) }
    }
    vote += travel
    turn = max(-4, min(4, turn * 0.95 + max(-1, min(1, vote)) * 0.25))
    if min(b[.lShoulder].c, b[.rShoulder].c) >= seenAt {
      let w = max(-1, min(1, simd_dot(b[.lShoulder].p - b[.rShoulder].p, side) / (Share.shoulders * height)))
      front += (w - front) * 0.1
    }
  }

  func lift(_ b: Body2D, height h: Double) -> (joints: [Double], seen: [Int], foot: Double) {
    var out = [SIMD3<Double>](repeating: .zero, count: 33)
    var seen: [Int] = []
    let spine2 = simd_normalize(b.shoulder.p - b.hip.p + [0, 1e-6])
    let across = sqrt(max(0, 1 - front * front))
    let s = turn >= 0 ? 1.0 : -1.0
    let spine = SIMD3(spine2, 0)
    let flatSide = SIMD3(spine2.y, -spine2.x, 0)
    let left = simd_normalize(flatSide * front + SIMD3(0, 0, -s * across) + [0, 0, 1e-9])
    let ahead = simd_cross(left, spine)
    let hiddenSide: String? = across > 0.8 ? (s > 0 ? "left" : "right") : nil

    func place(_ i: P, _ z: Double) -> SIMD3<Double> { SIMD3(b[i].p, z) }
    /// A bone that looks too short is pointing at the camera or away from it. Only trusted when not side on.
    func reach(_ from: SIMD3<Double>, _ to: P, _ bone: Double, _ way: Double) -> SIMD3<Double> {
      let flat = simd_distance(SIMD2(from.x, from.y), b[to].p), full = bone * h
      let dz = flat < full ? sqrt(full * full - flat * flat) : 0
      return SIMD3(b[to].p, from.z + dz * way * abs(front) * (front >= 0 ? 1 : -1))
    }

    var foot = Double.infinity
    let trunkSeen = b.shoulder.c >= seenAt && b.hip.c >= seenAt
    for (name, g, sh, el, wr, hp, kn, an, m) in [
      ("left", 1.0, P.lShoulder, P.lElbow, P.lWrist, P.lHip, P.lKnee, P.lAnkle, 0),
      ("right", -1.0, .rShoulder, .rElbow, .rWrist, .rHip, .rKnee, .rAnkle, 1),
    ] {
      let S = place(sh, left.z * g * Share.shoulders / 2 * h), H = place(hp, left.z * g * Share.hips / 2 * h)
      let E = reach(S, el, Share.upperArm, 0), W = reach(E, wr, Share.forearm, 1)
      let K = reach(H, kn, Share.thigh, 1), A = reach(K, an, Share.shin, -1)
      out[11 + m] = S; out[13 + m] = E; out[15 + m] = W; out[23 + m] = H; out[25 + m] = K; out[27 + m] = A
      let hand = simd_normalize(W - E + [1e-6, 0, 0])
      out[19 + m] = W + hand * 0.055 * h
      out[17 + m] = W + hand * 0.05 * h + left * g * 0.012 * h
      out[21 + m] = W + hand * 0.03 * h - left * g * 0.015 * h

      // The foot: hinged at the ankle, toes on the floor whenever they can reach it.
      let shin = simd_normalize(A - K + [0, -1e-6, 0])
      let fwd = simd_normalize(ahead - shin * simd_dot(ahead, shin) + [1e-9, 0, 0])
      var best = (gap: Double.infinity, d: fwd)
      for k in 0...14 {
        let a = (30 + Double(k) * 5) * .pi / 180
        let d = fwd * sin(a) + shin * cos(a)
        let gap = abs(A.y + d.y * Share.ankleToToe * h)
        if gap < best.gap - 1e-4 { best = (gap, d) }
      }
      let sole = simd_normalize(shin - best.d * simd_dot(shin, best.d) + [0, -1e-9, 0])
      var toe = A + best.d * Share.ankleToToe * h, heel = A - best.d * Share.heelBack * h + sole * Share.ankleHeight * 0.85 * h
      toe.y = max(0, toe.y); heel.y = max(0, heel.y)
      out[29 + m] = heel; out[31 + m] = toe
      foot = min(foot, toe.y, heel.y)

      if trunkSeen, name != hiddenSide {
        for i in [sh, el, wr, hp, kn, an] where b[i].c >= seenAt { seen.append(i.mp!) }
      }
    }

    // Head: the points that were seen, on a head that sits on the spine.
    let ears = b.mid(.lEar, .rEar)
    let neck = SIMD3(b.shoulder.p, 0)
    let skull = ears.c >= seenAt ? SIMD3(ears.p, 0) : neck + spine * 0.12 * h
    let nose = b[.nose].c >= seenAt ? SIMD3(b[.nose].p, ahead.z * 0.055 * h) : skull + ahead * 0.055 * h
    out[0] = nose
    let brow = skull + spine * 0.012 * h + ahead * 0.045 * h
    for (k, g) in [(1, 0.5), (2, 0.9), (3, 1.3), (4, -0.5), (5, -0.9), (6, -1.3)] { out[k] = brow + left * g * 0.018 * h }
    out[7] = skull + left * 0.042 * h; out[8] = skull - left * 0.042 * h
    let mouth = skull - spine * 0.03 * h + ahead * 0.048 * h
    out[9] = mouth + left * 0.012 * h; out[10] = mouth - left * 0.012 * h
    for i in [P.nose, .lEar, .rEar] where b[i].c >= seenAt { seen.append(i.mp!) }

    let clear = foot.isFinite && foot > 0.03 ? foot : 0
    return (out.flatMap { [$0.x, $0.y, $0.z] }, seen.sorted(), clear)
  }
}

/// One Euro filter (Casiez, Roussel, Vogel 2012): heavy smoothing when still, almost none when fast.
struct OneEuro {
  var slowest = 2.0, eager = 6.0
  private var x: SIMD2<Double>?, v = SIMD2<Double>(0, 0), t = 0.0
  init() {}

  mutating func push(_ p: SIMD2<Double>, _ now: Double) -> SIMD2<Double> {
    let dt = now - t
    guard let last = x, dt > 0, dt < 0.25 else { x = p; v = .zero; t = now; return p }
    func share(_ hz: Double) -> Double { let r = 2 * .pi * hz * dt; return r / (r + 1) }
    v += ((p - last) / dt - v) * share(3)
    let out = last + (p - last) * share(slowest + eager * simd_length(v))
    x = out; t = now
    return out
  }
}
