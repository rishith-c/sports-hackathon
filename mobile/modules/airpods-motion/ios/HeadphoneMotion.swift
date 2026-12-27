import CoreMotion
import Foundation

// The same JSON as bridge/AirPodsBridge.swift, so web/src/head.ts and hand.ts read both.

private struct Quaternion: Encodable { let x, y, z, w: Double }
private struct Vector3: Encodable { let x, y, z: Double }
private struct Attitude: Encodable { let pitch, roll, yaw: Double }

private struct MotionPacket: Encodable {
  let type = "motion"
  let timestamp: Double
  let connected = true
  let sensorLocation: String
  let hz: Double
  let attitude: Attitude
  let quaternion: Quaternion
  let rotationRate: Vector3
  let userAcceleration: Vector3
  let gravity: Vector3
}

private struct StatusPacket: Encodable {
  let type = "status"
  let airpodsConnected: Bool
  let motionAvailable: Bool
  let authStatus: String
}

/// Reads AirPods motion and hands out one JSON packet at a time. Everything except start and stop runs on `queue`.
final class HeadphoneMotion: NSObject, CMHeadphoneMotionManagerDelegate, @unchecked Sendable {
  private let manager = CMHeadphoneMotionManager()
  private let encoder = JSONEncoder()
  private let send: (String) -> Void
  private let queue: OperationQueue = {
    let q = OperationQueue()
    q.name = "com.somatic.airpods"
    q.maxConcurrentOperationCount = 1
    q.qualityOfService = .userInteractive
    return q
  }()

  private var running = false
  private var connected = false
  private var count = 0
  private var countedFrom = Date()
  private var hz = 0.0
  private var heartbeat: DispatchSourceTimer?

  init(send: @escaping (String) -> Void) {
    self.send = send
    super.init()
  }

  func start() {
    queue.addOperation { [self] in
      guard !running else { return }
      running = true
      count = 0
      countedFrom = Date()
      hz = 0
      manager.delegate = self

      let timer = DispatchSource.makeTimerSource(queue: .global(qos: .utility))
      timer.schedule(deadline: .now(), repeating: 1)
      timer.setEventHandler { [weak self] in
        self?.queue.addOperation { self?.sendStatus() }
      }
      timer.resume()
      heartbeat = timer

      // False in the simulator and on phones without headphone motion. The status packets say so.
      guard manager.isDeviceMotionAvailable else { return }
      manager.startConnectionStatusUpdates()
      manager.startDeviceMotionUpdates(to: queue) { [weak self] motion, _ in
        guard let self, let motion else { return }
        self.read(motion)
      }
    }
  }

  func stop() {
    queue.addOperation { [self] in
      guard running else { return }
      running = false
      connected = false
      heartbeat?.cancel()
      heartbeat = nil
      guard manager.isDeviceMotionAvailable else { return }
      manager.stopDeviceMotionUpdates()
      manager.stopConnectionStatusUpdates()
    }
  }

  private func read(_ m: CMDeviceMotion) {
    guard running else { return }
    count += 1
    let seconds = Date().timeIntervalSince(countedFrom)
    if seconds >= 1 {
      hz = Double(count) / seconds
      count = 0
      countedFrom = Date()
    }
    if !connected {
      connected = true
      sendStatus()
    }
    let a = m.attitude, q = a.quaternion, r = m.rotationRate, u = m.userAcceleration, g = m.gravity
    emit(MotionPacket(
      timestamp: m.timestamp,
      sensorLocation: name(m.sensorLocation),
      hz: hz,
      attitude: Attitude(pitch: a.pitch, roll: a.roll, yaw: a.yaw),
      quaternion: Quaternion(x: q.x, y: q.y, z: q.z, w: q.w),
      rotationRate: Vector3(x: r.x, y: r.y, z: r.z),
      userAcceleration: Vector3(x: u.x, y: u.y, z: u.z),
      gravity: Vector3(x: g.x, y: g.y, z: g.z)
    ))
  }

  private func sendStatus() {
    guard running else { return }
    emit(StatusPacket(airpodsConnected: connected, motionAvailable: manager.isDeviceMotionAvailable, authStatus: authStatus))
  }

  private func emit(_ packet: some Encodable) {
    guard let data = try? encoder.encode(packet) else { return }
    send(String(decoding: data, as: UTF8.self))
  }

  private var authStatus: String {
    switch CMHeadphoneMotionManager.authorizationStatus() {
    case .authorized: "authorized"
    case .denied: "denied"
    case .restricted: "restricted"
    case .notDetermined: "not_determined"
    @unknown default: "unknown"
    }
  }

  private func name(_ location: CMDeviceMotion.SensorLocation) -> String {
    switch location {
    case .headphoneLeft: "left"
    case .headphoneRight: "right"
    case .default: "default"
    @unknown default: "unknown"
    }
  }

  func headphoneMotionManagerDidConnect(_ manager: CMHeadphoneMotionManager) {
    queue.addOperation { [self] in
      connected = true
      sendStatus()
    }
  }

  func headphoneMotionManagerDidDisconnect(_ manager: CMHeadphoneMotionManager) {
    queue.addOperation { [self] in
      connected = false
      hz = 0
      sendStatus()
    }
  }
}
