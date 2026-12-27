import AVFoundation
import Foundation
import VideoToolbox

/// Keeps the last seconds of film, already compressed, so a jump can be cut out after it happened.
final class FilmRing {
  private var session: VTCompressionSession?
  private var frames: [CMSampleBuffer] = []
  private let lock = NSLock()
  private let keep = 9.0

  init?(width: Int32, height: Int32, fps: Double) {
    var s: VTCompressionSession?
    guard VTCompressionSessionCreate(allocator: nil, width: width, height: height, codecType: kCMVideoCodecType_H264, encoderSpecification: nil,
      imageBufferAttributes: nil, compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &s) == noErr, let s else { return nil }
    session = s
    let settings: [CFString: Any] = [
      kVTCompressionPropertyKey_RealTime: true,
      kVTCompressionPropertyKey_AllowFrameReordering: false,
      kVTCompressionPropertyKey_ProfileLevel: kVTProfileLevel_H264_High_AutoLevel,
      kVTCompressionPropertyKey_ExpectedFrameRate: fps,
      kVTCompressionPropertyKey_AverageBitRate: 9_000_000,
      // A key frame every quarter second: a cut can only start on one.
      kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration: 0.25,
    ]
    for (k, v) in settings { VTSessionSetProperty(s, key: k, value: v as CFTypeRef) }
    VTCompressionSessionPrepareToEncodeFrames(s)
  }

  func add(_ picture: CVImageBuffer, at t: CMTime) {
    guard let session else { return }
    VTCompressionSessionEncodeFrame(session, imageBuffer: picture, presentationTimeStamp: t, duration: .invalid, frameProperties: nil, infoFlagsOut: nil) { [weak self] status, _, out in
      guard status == noErr, let out, let self else { return }
      self.lock.withLock {
        self.frames.append(out)
        let old = out.presentationTimeStamp.seconds - self.keep
        if let first = self.frames.first, first.presentationTimeStamp.seconds < old - 1 {
          self.frames.removeAll { $0.presentationTimeStamp.seconds < old }
        }
      }
    }
  }

  func stop() {
    if let session { VTCompressionSessionInvalidate(session) }
    session = nil
    lock.withLock { frames.removeAll() }
  }

  /// Writes the film from the last key frame before `from` until `to`. `notes` gets the time of the first picture, in seconds on the camera's clock.
  func cut(from: Double, to: Double, into url: URL, turn: CGAffineTransform, notes: (Double) -> FilmNotes) async throws {
    let part: [CMSampleBuffer] = lock.withLock {
      let start = frames.lastIndex { Self.isKey($0) && $0.presentationTimeStamp.seconds <= from } ?? frames.firstIndex(where: Self.isKey) ?? frames.count
      return frames[start...].filter { $0.presentationTimeStamp.seconds <= to }
    }
    guard let first = part.first, part.count > 10, let format = first.formatDescription else { throw CocoaError(.fileWriteUnknown) }
    try? FileManager.default.removeItem(at: url)
    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: nil, sourceFormatHint: format)
    input.expectsMediaDataInRealTime = false
    input.transform = turn
    let item = AVMutableMetadataItem()
    item.identifier = .commonIdentifierDescription
    item.dataType = kCMMetadataBaseDataType_UTF8 as String
    item.value = String(decoding: try JSONEncoder().encode(notes(first.presentationTimeStamp.seconds)), as: UTF8.self) as NSString
    writer.metadata = [item]
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? CocoaError(.fileWriteUnknown) }
    writer.startSession(atSourceTime: first.presentationTimeStamp)
    for f in part {
      var waited = 0
      while !input.isReadyForMoreMediaData, waited < 400 { try await Task.sleep(for: .milliseconds(5)); waited += 1 }
      guard input.append(f) else { throw writer.error ?? CocoaError(.fileWriteUnknown) }
    }
    input.markAsFinished()
    await writer.finishWriting()
    if writer.status != .completed { throw writer.error ?? CocoaError(.fileWriteUnknown) }
  }

  private static func isKey(_ b: CMSampleBuffer) -> Bool {
    let list = CMSampleBufferGetSampleAttachmentsArray(b, createIfNecessary: false) as? [[CFString: Any]]
    return !((list?.first?[kCMSampleAttachmentKey_NotSync] as? Bool) ?? false)
  }

  /// The turn a player has to give the stored picture so that it stands upright.
  static func turn(_ angle: Int, width: Int32, height: Int32) -> CGAffineTransform {
    let w = CGFloat(width), h = CGFloat(height)
    return switch angle {
    case 90: CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: h, ty: 0)
    case 180: CGAffineTransform(a: -1, b: 0, c: 0, d: -1, tx: w, ty: h)
    case 270: CGAffineTransform(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: w)
    default: .identity
    }
  }
}
