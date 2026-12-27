import ExpoModulesCore

/// Thin wrapper. The real work is in HeadphoneMotion.swift.
public final class AirPodsMotionModule: Module {
  private lazy var motion = HeadphoneMotion { [weak self] json in
    self?.sendEvent("packet", ["json": json])
  }

  public func definition() -> ModuleDefinition {
    Name("AirPodsMotion")
    Events("packet")

    Function("start") { self.motion.start() }
    Function("stop") { self.motion.stop() }

    OnDestroy { self.motion.stop() }
  }
}
