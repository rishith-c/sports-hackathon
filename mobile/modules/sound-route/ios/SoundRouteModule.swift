import AVKit
import ExpoModulesCore

/// Thin wrapper. The real work is in SoundOutput.swift.
public final class SoundRouteModule: Module {
  private let route = SoundOutput()

  public func definition() -> ModuleDefinition {
    Name("SoundRoute")
    Events("change")

    Function("now") { SoundOutput.now }
    Function("otherMusic") { SoundOutput.otherMusic }
    OnStartObserving { self.route.watch { [weak self] to in self?.sendEvent("change", ["to": to]) } }
    OnStopObserving { self.route.stop() }
    OnDestroy { self.route.stop() }

    View(OutputButtonView.self) {
      Prop("tint") { (view: OutputButtonView, color: UIColor?) in
        view.button.tintColor = color
        view.button.activeTintColor = color
      }
    }
  }
}

final class OutputButtonView: ExpoView {
  let button = makeOutputButton()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addSubview(button)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    button.frame = bounds
  }
}
