import AVFoundation
import CoreMotion
import UIKit

/// The camera, the tracking and the rolling film. Everything here stops on `stop()` and in the background.
final class BodyCamera: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
  enum Status: String { case off, starting, on, interrupted, denied, unavailable, failed }

  var onBody: ((Tracked, Double) -> Void)?
  var onStatus: ((Status) -> Void)?
  /// Address of the saved film, frames a second, and start and end in Date.now() milliseconds.
  var onClip: ((URL, Double, Double, Double) -> Void)?

  let session = AVCaptureSession()
  private(set) var status = Status.off { didSet { if status != oldValue { onStatus?(status) } } }

  private let control = DispatchQueue(label: "body.control")
  private let camera = DispatchQueue(label: "body.camera", qos: .userInteractive)
  private let vision = DispatchQueue(label: "body.vision", qos: .userInteractive)
  private let output = AVCaptureVideoDataOutput()
  private let motion = CMMotionManager()

  private var device: AVCaptureDevice?
  private var coordinator: AVCaptureDevice.RotationCoordinator?
  private var watching: [NSObjectProtocol] = []
  private var wanted = false, front = false, films = false
  private var size = CMVideoDimensions(width: 1280, height: 720)
  private var fieldOfView = 0.0
  private var fps = 30.0
  private var checks: DispatchSourceTimer?

  // Used on the camera queue only.
  private var ring: FilmRing?
  private var nextLook = 0.0, angle = 90
  private var gravity: [(t: Double, up: SIMD3<Double>)] = []
  private var toWall = 0.0

  // Used on the vision queue only.
  private var live = LiveBody()
  private let reader = BodyReader()
  private var filmBroken = -10.0

  /// One frame is tracked at a time. A frame that arrives meanwhile is skipped, never queued.
  private let free = DispatchSemaphore(value: 1)

  static var folder: URL { FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("jumps", isDirectory: true) }

  // MARK: start and stop

  func start(front: Bool, films: Bool, height: Double?) async -> Status {
    guard await Self.allowed() else {
      status = .denied
      return status
    }
    return await withCheckedContinuation { done in
      control.async {
        self.wanted = true
        self.front = front; self.films = films
        self.vision.async { self.live = LiveBody(); if let height, height > 0.9, height < 2.4 { self.live.height = height } }
        self.run()
        done.resume(returning: self.status)
      }
    }
  }

  /// Asks the player the first time.
  static func allowed() async -> Bool {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized: true
    case .notDetermined: await AVCaptureDevice.requestAccess(for: .video)
    default: false
    }
  }

  func stop() {
    control.async {
      self.wanted = false
      self.halt()
      self.status = .off
    }
  }

  private func run() {
    status = .starting
    guard let found = Self.pick(front: front, films: films) else { status = .unavailable; return }
    halt()
    session.beginConfiguration()
    session.sessionPreset = .inputPriority
    session.inputs.forEach(session.removeInput)
    do {
      let input = try AVCaptureDeviceInput(device: found.device)
      guard session.canAddInput(input) else { throw CocoaError(.featureUnsupported) }
      session.addInput(input)
      if !session.outputs.contains(output) {
        output.alwaysDiscardsLateVideoFrames = true
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
        guard session.canAddOutput(output) else { throw CocoaError(.featureUnsupported) }
        session.addOutput(output)
      }
      // Center Stage and stabilising both move the picture around, which would look like the player moving.
      AVCaptureDevice.centerStageControlMode = .app
      AVCaptureDevice.isCenterStageEnabled = false
      try found.device.lockForConfiguration()
      found.device.activeFormat = found.format
      if #available(iOS 18.0, *), found.format.isAutoVideoFrameRateSupported { found.device.isAutoVideoFrameRateEnabled = false }
      let gap = CMTime(value: 1, timescale: CMTimeScale(found.fps))
      found.device.activeVideoMinFrameDuration = gap
      found.device.activeVideoMaxFrameDuration = gap
      found.device.unlockForConfiguration()
    } catch {
      session.commitConfiguration()
      status = .failed
      return
    }
    if let wire = output.connection(with: .video) {
      if wire.isVideoStabilizationSupported { wire.preferredVideoStabilizationMode = .off }
      if wire.isVideoMirroringSupported { wire.automaticallyAdjustsVideoMirroring = false; wire.isVideoMirrored = false }
      if wire.isVideoRotationAngleSupported(0) { wire.videoRotationAngle = 0 }
    }
    session.commitConfiguration()

    device = found.device
    fps = found.fps
    size = CMVideoFormatDescriptionGetDimensions(found.format.formatDescription)
    fieldOfView = Double(found.format.videoFieldOfView) * .pi / 180
    coordinator = AVCaptureDevice.RotationCoordinator(device: found.device, previewLayer: nil)
    camera.sync {
      gravity.removeAll(); nextLook = 0
      toWall = Date().timeIntervalSince1970 - CMClockGetTime(session.synchronizationClock ?? CMClockGetHostTimeClock()).seconds
      ring = films ? FilmRing(width: min(1280, size.width), height: min(1280, size.width) * size.height / size.width, fps: fps) : nil
    }
    output.setSampleBufferDelegate(self, queue: camera)
    if motion.isDeviceMotionAvailable { motion.deviceMotionUpdateInterval = 1.0 / 60; motion.startDeviceMotionUpdates() }
    listen()
    session.startRunning()
    status = session.isRunning ? .on : .failed

    let timer = DispatchSource.makeTimerSource(queue: control)
    timer.schedule(deadline: .now() + 1.5, repeating: 2)
    timer.setEventHandler { [weak self] in self?.ease() }
    timer.resume()
    checks = timer
  }

  private func halt() {
    checks?.cancel(); checks = nil
    output.setSampleBufferDelegate(nil, queue: nil)
    if session.isRunning { session.stopRunning() }
    motion.stopDeviceMotionUpdates()
    watching.forEach(NotificationCenter.default.removeObserver); watching.removeAll()
    camera.sync { ring?.stop(); ring = nil; gravity.removeAll() }
  }

  /// Fewer frames a second when it is too dark for short exposures, or when the phone gets hot.
  private func ease() {
    guard films, let device, session.isRunning else { return }
    let hot = ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue
    let dark = device.iso > device.activeFormat.maxISO * 0.9 && device.exposureTargetOffset < -0.7
    guard hot || dark, fps > (hot ? 120 : 60), (try? device.lockForConfiguration()) != nil else { return }
    fps = fps > 120 ? 120 : 60
    let gap = CMTime(value: 1, timescale: CMTimeScale(fps))
    device.activeVideoMaxFrameDuration = gap
    device.activeVideoMinFrameDuration = gap
    device.unlockForConfiguration()
  }

  private func listen() {
    func on(_ name: Notification.Name, _ act: @escaping (BodyCamera) -> Void) {
      watching.append(NotificationCenter.default.addObserver(forName: name, object: session, queue: nil) { [weak self] _ in
        guard let self else { return }
        self.control.async { act(self) }
      })
    }
    on(AVCaptureSession.wasInterruptedNotification) { me in if me.wanted { me.status = .interrupted } }
    on(AVCaptureSession.interruptionEndedNotification) { me in if me.wanted { me.status = me.session.isRunning ? .on : .starting } }
    on(AVCaptureSession.runtimeErrorNotification) { me in if me.wanted { me.run() } }
    on(AVCaptureSession.didStartRunningNotification) { me in if me.wanted { me.status = .on } }
  }

  /// The app went away: the camera, the encoder and the motion sensor all stop.
  func sleep() { control.async { if self.wanted { self.halt(); self.status = .interrupted } } }
  func wake() { control.async { if self.wanted, self.status == .interrupted { self.run() } } }

  /// Jumps need speed: 240 frames a second if the camera has it, else 120. Everything else needs the widest view at 30.
  private static func pick(front: Bool, films: Bool) -> (device: AVCaptureDevice, format: AVCaptureDevice.Format, fps: Double)? {
    let kinds: [AVCaptureDevice.DeviceType] = films && !front ? [.builtInWideAngleCamera] : [.builtInUltraWideCamera, .builtInWideAngleCamera]
    let devices = AVCaptureDevice.DiscoverySession(deviceTypes: kinds, mediaType: .video, position: front ? .front : .back).devices
    var best: (score: Double, device: AVCaptureDevice, format: AVCaptureDevice.Format, fps: Double)?
    for d in devices {
      for f in d.formats {
        let s = CMVideoFormatDescriptionGetDimensions(f.formatDescription), kind = CMFormatDescriptionGetMediaSubType(f.formatDescription)
        guard s.height >= 720, s.width <= 1920, kind == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange || kind == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange else { continue }
        let top = f.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0
        let fps = films ? ([240.0, 120, 60, 30].first { $0 <= top + 0.5 } ?? 0) : 30
        guard fps >= 30, top >= 29.5 else { continue }
        let score = (films ? fps * 10 : 0) + Double(f.videoFieldOfView) * 2 + (s.height == 720 ? 20 : 0) + (kind == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange ? 1 : 0)
        if best == nil || score > best!.score { best = (score, d, f, fps) }
      }
    }
    return best.map { ($0.device, $0.format, $0.fps) }
  }

  // MARK: every frame

  func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard let picture = sample.imageBuffer else { return }
    let time = sample.presentationTimeStamp, t = time.seconds
    ring?.add(picture, at: time)
    guard t >= nextLook, free.wait(timeout: .now()) == .success else { return }
    nextLook = t + 1.0 / 30 - 0.004

    let turn = Int((coordinator?.videoRotationAngleForHorizonLevelCapture ?? 90).rounded()) % 360
    if turn != angle { angle = turn; filmBroken = t }
    let sideways = angle % 180 != 0
    let wide = Double(size.width) / Double(size.height)
    var view = CameraView(aspect: sideways ? 1 / wide : wide, fov: sideways ? fieldOfView : 2 * atan(tan(fieldOfView / 2) / wide))
    var turning = 0.0
    if let m = motion.deviceMotion {
      view.up = Self.up(m.gravity, front: front)
      turning = max(abs(m.rotationRate.x), abs(m.rotationRate.y), abs(m.rotationRate.z))
      if let up = view.up { gravity.append((t, up)); if gravity.count > 400 { gravity.removeFirst(100) } }
    }
    let orientation: CGImagePropertyOrientation = switch angle { case 90: .right; case 180: .down; case 270: .left; default: .up }
    let wall = toWall, steady = turning < 0.6
    vision.async {
      defer { self.free.signal() }
      autoreleasepool {
        let (frame, jump) = self.live.push(self.reader.read(picture, orientation, view), t: t, steady: steady)
        self.onBody?(frame, wall)
        if let jump { self.save(jump) }
      }
    }
  }

  /// Up against gravity, in the axes of the upright picture: x right, y up, z back towards the phone.
  /// The picture is always turned to the quarter where up is closest to up, so gravity alone tells which quarter that is.
  private static func up(_ g: CMAcceleration, front: Bool) -> SIMD3<Double> {
    let s = front ? -1.0 : 1.0, x = -g.x * s, y = -g.y, z = -g.z * s
    return [SIMD3(x, y, z), SIMD3(-y, x, z), SIMD3(-x, -y, z), SIMD3(y, -x, z)].max { $0.y < $1.y }!
  }

  private func save(_ jump: JumpSpan) {
    camera.async {
      guard let ring = self.ring, self.filmBroken < jump.takeoff - 0.5 else { return }
      let gravity = self.gravity, wall = self.toWall, fps = self.fps, size = self.size, angle = self.angle
      let wide = Double(size.width) / Double(size.height)
      let fov = angle % 180 != 0 ? self.fieldOfView : 2 * atan(tan(self.fieldOfView / 2) / wide)
      Task.detached(priority: .userInitiated) {
        Self.tidy()
        let url = Self.folder.appendingPathComponent("jump-\(Int(Date().timeIntervalSince1970 * 1000)).mp4")
        do {
          let w = min(1280, size.width)
          try await ring.cut(from: jump.from, to: jump.to, into: url, turn: FilmRing.turn(angle, width: w, height: w * size.height / size.width)) { first in
            FilmNotes(startMs: (first + wall) * 1000, fov: fov, up: gravity.filter { $0.t >= first - 0.1 && $0.t <= jump.to + 0.1 }.map { [$0.t - first, $0.up.x, $0.up.y, $0.up.z] })
          }
          self.onClip?(url, fps, (jump.from + wall) * 1000, (jump.to + wall) * 1000)
        } catch {
          try? FileManager.default.removeItem(at: url)
        }
      }
    }
  }

  /// Keeps the ten newest films.
  private static func tidy() {
    let files = FileManager.default
    try? files.createDirectory(at: folder, withIntermediateDirectories: true)
    let old = ((try? files.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "mp4" }.sorted { $0.lastPathComponent > $1.lastPathComponent }
    for f in old.dropFirst(10) { try? files.removeItem(at: f) }
  }
}

/// Shows what the camera sees. The front camera is mirrored, as in a mirror.
final class CameraPicture: UIView {
  override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
  private var picture: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
  private var turner: AVCaptureDevice.RotationCoordinator?
  private var watch: [NSKeyValueObservation] = []
  private var started: NSObjectProtocol?

  func show(_ session: AVCaptureSession) {
    guard picture.session !== session else { return }
    picture.session = session
    picture.videoGravity = .resizeAspectFill
    started = NotificationCenter.default.addObserver(forName: AVCaptureSession.didStartRunningNotification, object: session, queue: .main) { [weak self] _ in self?.level() }
    level()
  }

  func fit(_ whole: Bool) { picture.videoGravity = whole ? .resizeAspect : .resizeAspectFill }

  /// Keeps the picture upright however the phone is held.
  private func level() {
    guard let device = (picture.session?.inputs.first as? AVCaptureDeviceInput)?.device else { return }
    watch.removeAll()
    let t = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: picture)
    turner = t
    watch.append(t.observe(\.videoRotationAngleForHorizonLevelPreview, options: [.initial, .new]) { [weak self] t, _ in
      let a = t.videoRotationAngleForHorizonLevelPreview
      DispatchQueue.main.async {
        guard let wire = self?.picture.connection, wire.isVideoRotationAngleSupported(a) else { return }
        wire.videoRotationAngle = a
      }
    })
  }

  func clear() {
    watch.removeAll(); turner = nil
    if let started { NotificationCenter.default.removeObserver(started) }
    started = nil
    picture.session = nil
  }
}
