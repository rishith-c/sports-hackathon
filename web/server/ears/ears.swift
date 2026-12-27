import AVFoundation
import Foundation
import Speech

// Speech in, text out, with Apple's own models on this Mac. Nothing is sent anywhere, and nothing is ever downloaded or recorded.
//
// In:  16 kHz mono PCM, 16-bit, little endian, on stdin. A single sample of -32768 means "the player stopped talking".
// Out: one JSON object a line.
//      {"ready":true}                   the model is loaded
//      {"missing":"why"}                this Mac cannot do it, and the program ends
//      {"text":"how was","final":false} the words so far of what is being said, always all of them
//      {"text":"How was that?","final":true}  what was said, once for every end mark that has sound before it. Empty when there were no words

let END: Int16 = -32768
let RATE = 16_000.0
let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: RATE, channels: 1, interleaved: true)!

func say(_ line: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: line) else { return }
    data.append(10)
    FileHandle.standardOutput.write(data)
}

func missing(_ why: String) -> Never {
    say(["missing": why])
    exit(2)
}

/// Reads stdin on its own thread and hands out one stream of sound for each thing that is said.
func utterances() -> AsyncStream<AsyncStream<AnalyzerInput>> {
    AsyncStream { all in
        Thread.detachNewThread {
            var current: AsyncStream<AnalyzerInput>.Continuation?
            func give(_ samples: ArraySlice<Int16>) {
                guard !samples.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)) else { return }
                buffer.frameLength = AVAudioFrameCount(samples.count)
                samples.withUnsafeBufferPointer { buffer.int16ChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
                if current == nil { all.yield(AsyncStream { current = $0 }) }
                current?.yield(AnalyzerInput(buffer: buffer))
            }
            var bytes = [UInt8](repeating: 0, count: 65_536), kept = 0
            while true {
                let got = bytes.withUnsafeMutableBytes { read(0, $0.baseAddress! + kept, $0.count - kept) }
                if got <= 0 { break }
                let whole = (kept + got) / 2
                let samples = bytes.withUnsafeBytes { raw in (0..<whole).map { Int16(littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self)) } }
                // A pipe can cut a sample in two.
                if (kept + got) % 2 == 1 { bytes[0] = bytes[whole * 2]; kept = 1 } else { kept = 0 }
                var from = 0
                for (i, s) in samples.enumerated() where s == END {
                    give(samples[from..<i])
                    from = i + 1
                    // A little silence, so the model does not wait for more of the last word.
                    if current != nil { give(ArraySlice(repeating: 0, count: Int(RATE * 0.2))) }
                    current?.finish()
                    current = nil
                }
                give(samples[from...])
            }
            // The page went away.
            exit(0)
        }
    }
}

/// A recogniser for one thing that is said. A second thing in the same one spoils the words: "Stop." comes back as ".".
struct Listener {
    let analyzer: SpeechAnalyzer
    /// Gives back everything that was heard, once the analyzer is done.
    let heard: Task<String, Error>

    init(_ locale: Locale) async throws {
        let words = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: [])
        analyzer = SpeechAnalyzer(modules: [words], options: .init(priority: .userInitiated, modelRetention: .processLifetime))
        heard = Task {
            // The words come in pieces: some are settled, the last one can still change.
            var settled = ""
            for try await piece in words.results {
                let text = settled + String(piece.text.characters)
                if piece.isFinal { settled = text } else { say(["text": text.trimmingCharacters(in: .whitespacesAndNewlines), "final": false]) }
            }
            return settled.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        try await analyzer.prepareToAnalyze(in: format)
    }

    func hear(_ sound: AsyncStream<AnalyzerInput>) async throws -> String {
        if let last = try await analyzer.analyzeSequence(sound) { try await analyzer.finalizeAndFinish(through: last) } else { await analyzer.cancelAndFinishNow() }
        return try await heard.value
    }
}

@main struct Ears {
    static func main() async {
        guard SpeechTranscriber.isAvailable else { missing("This Mac has no on-device speech model.") }
        // Only ever uses a model that is already here. Asking for one with AssetInventory could start a download.
        guard let locale = await SpeechTranscriber.installedLocales.first(where: { $0.identifier(.bcp47) == "en-US" }) else {
            missing("The English speech model is not on this Mac.")
        }
        do {
            // The next one is always made early, so nobody waits for it.
            var next = Task { try await Listener(locale) }
            _ = try await next.value
            say(["ready": true])
            for await sound in utterances() {
                let listener = try await next.value
                next = Task { try await Listener(locale) }
                say(["text": try await listener.hear(sound), "final": true])
            }
        } catch { missing("The speech model stopped: \(error.localizedDescription)") }
    }
}
