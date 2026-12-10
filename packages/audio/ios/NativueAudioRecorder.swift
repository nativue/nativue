import AVFoundation
import Nativue

/// An AVAudioRecorder driven by JS's AudioRecorder: its state goes back as events, every half second
/// while it records. A recording is open from the first record() to stop().
@MainActor
final class NativueAudioRecorder {
    typealias SendState = (_ state: [String: Any]) -> Void

    private static let settings: [String: Any] = [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: 44_100,
        AVNumberOfChannelsKey: 1,
        AVEncoderBitRateKey: 128_000,
    ]

    private let sendState: SendState
    private var recorder: AVAudioRecorder?
    private var timer: Timer?

    /// From the first record() to stop().
    var isOpen: Bool { recorder != nil }

    init(sendState: @escaping SendState) {
        self.sendState = sendState
    }

    func record() throws {
        let isNew = recorder == nil
        let recorder = try recorder ?? open()

        AudioSession.activate()
        guard recorder.record() else {
            if isNew { discard() }

            throw PluginError(code: "ERR_RECORDING", message: "The recording couldn't start")
        }

        // In the common mode: it keeps firing while the user scrolls.
        let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.sendCurrentState() }
        }

        self.timer?.invalidate()
        self.timer = timer
        RunLoop.main.add(timer, forMode: .common)
        sendCurrentState()
    }

    func pause() {
        recorder?.pause()
        timer?.invalidate()
        sendCurrentState()
    }

    /// The recording's file, as a file:// URI; nil when it holds nothing (stopped right away).
    func stop() -> String? {
        guard let recorder else { return nil }

        let currentTime = recorder.currentTime

        sendState(["isRecording": false, "currentTime": currentTime])
        guard currentTime > 0 else {
            discard()

            return nil
        }

        close()

        return recorder.url.absoluteString
    }

    func release() {
        guard recorder != nil else { return }

        close()
    }

    /// Closes it and deletes its file.
    private func discard() {
        guard let file = recorder?.url else { return }

        close()
        try? FileManager.default.removeItem(at: file)
    }

    private func open() throws -> AVAudioRecorder {
        let file = audioDirectory.appendingPathComponent("recording-\(UUID().uuidString).m4a")

        try FileManager.default.createDirectory(at: audioDirectory, withIntermediateDirectories: true)
        let recorder = try AVAudioRecorder(url: file, settings: Self.settings)

        self.recorder = recorder
        AudioSession.openRecordings += 1

        return recorder
    }

    private func close() {
        recorder?.stop()
        recorder = nil
        timer?.invalidate()
        AudioSession.openRecordings -= 1
    }

    private func sendCurrentState() {
        sendState(["isRecording": recorder?.isRecording ?? false, "currentTime": recorder?.currentTime ?? 0])
    }
}
