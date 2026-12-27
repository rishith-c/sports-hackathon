import ExpoModulesCore

struct StartOptions: Record {
  @Field var front = false
  @Field var films = true
  @Field var heightCm: Double?
}

/// Thin wrapper. The real work is in BodyCamera.swift, LiveBody.swift and ClipReader.swift.
public final class BodyPoseModule: Module {
  private lazy var camera: BodyCamera = {
    let c = BodyCamera()
    c.onBody = { [weak self] f, wall in self?.sendEvent("body", Self.event(f, start: wall * 1000)) }
    c.onStatus = { [weak self] s in self?.sendEvent("status", ["status": s.rawValue]) }
    c.onClip = { [weak self] url, fps, from, to in self?.sendEvent("clip", ["uri": url.absoluteString, "fps": fps, "from": from, "to": to]) }
    return c
  }()

  public func definition() -> ModuleDefinition {
    Name("BodyPose")
    Events("body", "status", "clip")

    AsyncFunction("requestPermission") { () async -> Bool in await BodyCamera.allowed() }
    AsyncFunction("start") { (o: StartOptions) async -> String in
      await self.camera.start(front: o.front, films: o.films, height: o.heightCm.map { $0 / 100 }).rawValue
    }
    Function("stop") { self.camera.stop() }
    Function("getStatus") { self.camera.status.rawValue }
    AsyncFunction("analyzeClip") { (uri: String, heightCm: Double, jump: Bool) async throws -> [String: Any?] in
      let url = uri.contains("://") ? URL(string: uri) : URL(fileURLWithPath: uri)
      guard let url else { throw ClipMissing() }
      return Self.film(try await ClipReader.read(url, height: heightCm / 100, jump: jump), uri)
    }

    View(CameraPictureView.self) {
      Prop("whole") { (view: CameraPictureView, whole: Bool) in view.picture.fit(whole) }
      OnViewDidUpdateProps { view in view.picture.show(self.camera.session) }
    }

    OnAppEntersBackground { self.camera.sleep() }
    OnAppEntersForeground { self.camera.wake() }
    OnDestroy { self.camera.stop() }
  }

  private static func event(_ f: Tracked, start: Double) -> [String: Any] {
    ["frame": ["t": start + f.t * 1000, "joints": f.joints, "footHeight": f.foot] as [String: Any], "confidence": f.confidence, "seen": f.seen]
  }

  private static func film(_ f: Film, _ uri: String) -> [String: Any?] {
    [
      "events": f.events.map { event($0, start: f.startMs) },
      "fps": f.fps,
      "contact": f.contact.map { ["takeoff": f.startMs + $0.takeoff * 1000, "land": f.startMs + $0.land * 1000, "offMs": $0.off * 1000] },
      "video": uri,
      "startMs": f.startMs,
      "side": f.near,
      "facing": f.facing,
      "hipRiseCm": f.hipRise.map { $0 * 100 },
      "problem": f.problem,
    ]
  }
}

final class ClipMissing: Exception, @unchecked Sendable {
  override var reason: String { "The film could not be opened." }
}

final class CameraPictureView: ExpoView {
  let picture = CameraPicture()
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    addSubview(picture)
  }
  override func layoutSubviews() {
    super.layoutSubviews()
    picture.frame = bounds
  }
}
