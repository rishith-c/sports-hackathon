import AVFAudio
import AVKit
import UIKit

/// Tells where the sound is going now, and says so again each time that changes.
///
/// It only looks. Apple allows an app to force the phone's speaker only in the category that also records
/// (AVAudioSession.PortOverride.speaker "Use this override with PlayAndRecord"). This app must never ask for the
/// microphone, so the player picks the speaker with Apple's own button instead: see OutputButton.
final class SoundOutput {
  private var watcher: NSObjectProtocol?

  /// "bluetooth" for AirPods and anything else wireless, "phone" for the phone's own speaker, "other" for a cable or AirPlay.
  static var now: String {
    switch AVAudioSession.sharedInstance().currentRoute.outputs.first?.portType {
    case .bluetoothA2DP, .bluetoothLE, .bluetoothHFP: "bluetooth"
    case .builtInSpeaker, .builtInReceiver, nil: "phone"
    default: "other"
    }
  }

  /// Another app, such as Music, is playing right now.
  static var otherMusic: Bool { AVAudioSession.sharedInstance().isOtherAudioPlaying }

  func watch(_ changed: @escaping (String) -> Void) {
    stop()
    watcher = NotificationCenter.default.addObserver(
      forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
    ) { _ in changed(Self.now) }
  }

  func stop() {
    if let watcher { NotificationCenter.default.removeObserver(watcher) }
    watcher = nil
  }
}

/// Apple's own button for choosing where sound plays. A tap opens the system list: iPhone, AirPods, and so on.
func makeOutputButton() -> AVRoutePickerView {
  let button = AVRoutePickerView()
  button.prioritizesVideoDevices = false
  button.accessibilityLabel = "Choose where sound plays"
  return button
}
