// Reads the film of one jump with the body models inside macOS. Nothing is downloaded and nothing leaves this Mac.
// body <film.mp4> '{"stand":0,"dip":900,...}' : times in ms from the first picture. Writes one JSON object to stdout.
// body warm : has macOS prepare the models for this program. The first time that takes 5 to 10 seconds, once.
import AVFoundation
import CoreImage
import Vision

/// The most pictures a second it looks at.
let QUICK = 30.0
let WORKERS = 8

struct Fail: Error { let why: String; init(_ why: String) { self.why = why } }
func ms() -> Double { Double(DispatchTime.now().uptimeNanoseconds) / 1e6 }
func short(_ v: Double) -> Double { (v * 1e4).rounded() / 1e4 }

/// Runs the work for every index, a few at a time.
func each<T>(_ n: Int, _ work: @escaping (Int) -> T?) -> [T?] {
  var out = [T?](repeating: nil, count: n)
  let q = OperationQueue(), lock = NSLock()
  q.maxConcurrentOperationCount = WORKERS
  for i in 0..<n { q.addOperation { autoreleasepool { let v = work(i); lock.withLock { out[i] = v } } } }
  q.waitUntilAllOperationsAreFinished()
  return out
}

typealias Two = VNHumanBodyPoseObservation.JointName
/// Names on the page, and Apple's.
let FLAT: [(String, Two)] = [("nose", .nose), ("leftEar", .leftEar), ("rightEar", .rightEar), ("leftShoulder", .leftShoulder), ("rightShoulder", .rightShoulder),
  ("leftElbow", .leftElbow), ("rightElbow", .rightElbow), ("leftWrist", .leftWrist), ("rightWrist", .rightWrist), ("leftHip", .leftHip), ("rightHip", .rightHip),
  ("leftKnee", .leftKnee), ("rightKnee", .rightKnee), ("leftAnkle", .leftAnkle), ("rightAnkle", .rightAnkle)]

struct Body { let points: [String: [Double]]; let box: CGRect }
let WHOLE = CGRect(x: 0, y: 0, width: 1, height: 1)

/// The Neural Engine is the fastest here, and it leaves the graphics chip to the page.
func neural<R: VNRequest>(_ r: R) -> R {
  for (stage, chips) in (try? r.supportedComputeStageDevices) ?? [:] { if let c = chips.first(where: { if case .neuralEngine = $0 { true } else { false } }) { r.setComputeDevice(c, for: stage) } }
  return r
}

func warm() {
  var blank: CVPixelBuffer?
  CVPixelBufferCreate(nil, 640, 640, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &blank)
  for r in [VNDetectHumanBodyPoseRequest(), VNGeneratePersonInstanceMaskRequest()] { try? VNImageRequestHandler(cvPixelBuffer: blank!).perform([neural(r)]) }
}

func main() async throws {
  if CommandLine.arguments.dropFirst().first == "warm" { return warm() }
  guard CommandLine.arguments.count == 3, let ask = CommandLine.arguments[2].data(using: .utf8),
    let moments = try JSONSerialization.jsonObject(with: ask) as? [String: Double] else { throw Fail("usage") }
  let began = ms(), asset = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
  guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw Fail("no film") }
  let reader = try AVAssetReader(asset: asset)
  let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
  output.alwaysCopiesSampleData = false
  reader.add(output)
  guard reader.startReading() else { throw Fail("no film") }
  var film: [(t: Double, picture: CVPixelBuffer)] = []
  while film.count < 400, let s = output.copyNextSampleBuffer() {
    let t = CMSampleBufferGetPresentationTimeStamp(s).seconds * 1000
    if let p = CMSampleBufferGetImageBuffer(s), t - (film.last?.t ?? -1000) > 1000 / QUICK - 5 { film.append((t, p)) }
  }
  guard film.count > 4 else { throw Fail("no film") }
  let zero = film[0].t
  try look(film.map { ($0.t - zero, $0.picture) }, moments, began)
}

func look(_ film: [(t: Double, picture: CVPixelBuffer)], _ moments: [String: Double], _ began: Double) throws {
  var took: [String: Double] = [:], last = began
  func lap(_ k: String) { let n = ms(); took[k] = (n - last).rounded(); last = n }
  let width = CVPixelBufferGetWidth(film[0].picture), height = CVPixelBufferGetHeight(film[0].picture)
  lap("read")

  // Where every joint is in every picture. Several people can be in view.
  let seen: [[Body]] = each(film.count) { i in
    let r = neural(VNDetectHumanBodyPoseRequest())
    try? VNImageRequestHandler(cvPixelBuffer: film[i].picture).perform([r])
    return (r.results ?? []).compactMap { o in
      guard let all = try? o.recognizedPoints(.all) else { return nil }
      var points: [String: [Double]] = [:], box = CGRect.null
      for (name, joint) in FLAT { if let p = all[joint], p.confidence > 0.1 { points[name] = [short(p.x), short(1 - p.y), short(Double(p.confidence))]; box = box.union(CGRect(x: p.x, y: p.y, width: 1e-6, height: 1e-6)) } }
      return points.count < 6 ? nil : Body(points: points, box: box)
    }
  }.map { $0 ?? [] }
  // The player is the biggest one, and then whoever is nearest to where the player just was.
  let sizes = seen.map { $0.map(\.box.height).max() ?? 0 }
  var player = [Body?](repeating: nil, count: film.count)
  if let start = sizes.indices.max(by: { sizes[$0] < sizes[$1] }), sizes[start] > 0 {
    func follow(_ order: [Int], from: Body) { var now = from; for i in order { if let b = seen[i].min(by: { gap($0, now) < gap($1, now) }), gap(b, now) < 0.25 { player[i] = b; now = b } } }
    func gap(_ a: Body, _ b: Body) -> Double { hypot(a.box.midX - b.box.midX, a.box.midY - b.box.midY) + abs(a.box.height - b.box.height) * 0.5 }
    let first = seen[start].max { $0.box.height < $1.box.height }!
    player[start] = first
    follow(Array(start + 1..<film.count), from: first); follow(Array((0..<start).reversed()), from: first)
  }
  lap("flat")

  // The cut-outs are made from the part around the player, so they are sharp also when the player is small.
  let tall = player.compactMap { $0?.box.height }.max() ?? 0, side = tall * Double(height) * 1.7
  let paint = CIContext(), names = moments.keys.sorted { moments[$0]! < moments[$1]! }
  let cutouts: [[String: Any]?] = each(names.count) { k in
    let i = film.indices.min { abs(film[$0].t - moments[names[k]]!) < abs(film[$1].t - moments[names[k]]!) }!
    guard let b = player[i] else { return nil }
    let part = CGRect(x: b.box.midX - side / 2 / Double(width), y: b.box.midY - side / 2 / Double(height), width: side / Double(width), height: side / Double(height)).intersection(WHOLE)
    guard let png = try? cut(film[i].picture, part, b, tall * Double(height), paint) else { return nil }
    return ["what": names[k], "t": short(film[i].t), "png": png.0.base64EncodedString(), "box": png.1.map(short)]
  }
  lap("cut")

  let answer: [String: Any] = [
    "width": width, "height": height, "ms": took,
    "flat": film.indices.compactMap { i -> [String: Any]? in player[i].map { ["t": short(film[i].t), "points": $0.points] } },
    "cutouts": cutouts.compactMap { $0 },
  ]
  FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: answer))
}

/// The player without the room and without the others, as a PNG, and where that was in the picture: x, y, width, height from the top left.
func cut(_ picture: CVPixelBuffer, _ part: CGRect, _ body: Body, _ tall: Double, _ paint: CIContext) throws -> (Data, [Double]) {
  let w = Double(CVPixelBufferGetWidth(picture)), h = Double(CVPixelBufferGetHeight(picture))
  let image = CIImage(cvPixelBuffer: picture), area = CGRect(x: part.minX * w, y: part.minY * h, width: part.width * w, height: part.height * h).integral.intersection(image.extent)
  let piece = image.cropped(to: area).transformed(by: CGAffineTransform(translationX: -area.minX, y: -area.minY))
  guard let small = paint.createCGImage(piece, from: CGRect(origin: .zero, size: area.size)) else { throw Fail("cut") }
  let handler = VNImageRequestHandler(cgImage: small), who = neural(VNGeneratePersonInstanceMaskRequest())
  try handler.perform([who])
  guard let found = who.results?.first else { throw Fail("cut") }
  // Which of the people in the mask has most of the player's joints.
  let label = found.instanceMask
  CVPixelBufferLockBaseAddress(label, .readOnly)
  let lw = CVPixelBufferGetWidth(label), lh = CVPixelBufferGetHeight(label), row = CVPixelBufferGetBytesPerRow(label), at = CVPixelBufferGetBaseAddress(label)!.assumingMemoryBound(to: UInt8.self)
  var votes: [Int: Int] = [:]
  for p in body.points.values {
    let x = Int((p[0] * w - area.minX) / area.width * Double(lw)), y = Int((p[1] * h - (h - area.maxY)) / area.height * Double(lh))
    if x >= 0, y >= 0, x < lw, y < lh { let v = Int(at[y * row + x]); if v > 0 { votes[v, default: 0] += 1 } }
  }
  CVPixelBufferUnlockBaseAddress(label, .readOnly)
  guard let mine = votes.max(by: { $0.value < $1.value })?.key else { throw Fail("cut") }
  // The mask also takes bits of the room, so it only counts near the body. Its soft edge is drawn in a little, or a light rim shows.
  var mask = CIImage(cvPixelBuffer: try found.generateScaledMaskForImage(forInstances: IndexSet(integer: mine), from: handler))
    .applyingFilter("CIColorMatrix", parameters: ["inputRVector": CIVector(x: 2, y: 0, z: 0, w: 0), "inputBiasVector": CIVector(x: -0.8, y: 0, z: 0, w: 0)]).applyingFilter("CIColorClamp")
  if let near = near(body, tall, area.size, { CGPoint(x: $0[0] * w - area.minX, y: (1 - $0[1]) * h - area.minY) }) { mask = mask.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: near]) }
  let only = CIImage(cgImage: small).applyingFilter("CIBlendWithRedMask", parameters: [kCIInputBackgroundImageKey: CIImage.empty(), kCIInputMaskImageKey: mask])
  let tight = bounds(of: mask, paint).intersection(CGRect(origin: .zero, size: area.size))
  guard !tight.isEmpty, let space = CGColorSpace(name: CGColorSpace.sRGB), let png = paint.pngRepresentation(of: only.cropped(to: tight), format: .RGBA8, colorSpace: space) else { throw Fail("cut") }
  return (png, [(area.minX + tight.minX) / w, (h - area.minY - tight.maxY) / h, tight.width / w, tight.height / h])
}

/// White around the bones, as wide as a body is there, and black elsewhere. nil when too few joints were seen to be sure.
func near(_ body: Body, _ tall: Double, _ size: CGSize, _ at: ([Double]) -> CGPoint) -> CIImage? {
  let p = body.points.mapValues(at)
  guard p.count > 12, let c = CGContext(data: nil, width: Int(size.width), height: Int(size.height), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
  c.setStrokeColor(gray: 1, alpha: 1); c.setFillColor(gray: 1, alpha: 1); c.setLineCap(.round); c.setLineJoin(.round)
  func line(_ names: [String], _ wide: Double) { let l = names.compactMap { p[$0] }; if l.count > 1 { c.setLineWidth(wide * tall); c.addLines(between: l); c.strokePath() } }
  func dot(_ name: String, _ r: Double) { if let o = p[name] { c.fillEllipse(in: CGRect(x: o.x - r * tall, y: o.y - r * tall, width: 2 * r * tall, height: 2 * r * tall)) } }
  for s in ["left", "right"] {
    line([s + "Shoulder", s + "Elbow", s + "Wrist"], 0.16); line([s + "Shoulder", s + "Hip"], 0.24); line([s + "Hip", s + "Knee"], 0.22); line([s + "Knee", s + "Ankle"], 0.17)
    dot(s + "Wrist", 0.13); dot(s + "Ankle", 0.15); dot(s + "Ear", 0.13)
  }
  line(["leftShoulder", "rightShoulder", "rightHip", "leftHip", "leftShoulder"], 0.2); line(["nose", "leftShoulder"], 0.12); line(["nose", "rightShoulder"], 0.12); dot("nose", 0.14)
  return c.makeImage().map { CIImage(cgImage: $0).applyingGaussianBlur(sigma: tall * 0.012) }
}

/// The smallest box around everything in a mask, with a little room.
func bounds(of mask: CIImage, _ paint: CIContext) -> CGRect {
  let n = 128, e = mask.extent
  var px = [UInt8](repeating: 0, count: n * n)
  paint.render(mask.transformed(by: CGAffineTransform(scaleX: Double(n) / e.width, y: Double(n) / e.height)), toBitmap: &px, rowBytes: n, bounds: CGRect(x: 0, y: 0, width: n, height: n), format: .R8, colorSpace: nil)
  var box = CGRect.null
  for y in 0..<n { for x in 0..<n where px[y * n + x] > 20 { box = box.union(CGRect(x: x, y: n - 1 - y, width: 1, height: 1)) } }
  return box.isNull ? .zero : CGRect(x: box.minX / Double(n) * e.width, y: box.minY / Double(n) * e.height, width: box.width / Double(n) * e.width, height: box.height / Double(n) * e.height).insetBy(dx: -4, dy: -4).integral
}

do { try await main() } catch { FileHandle.standardError.write(Data("\((error as? Fail)?.why ?? "\(error)")\n".utf8)); exit(1) }
