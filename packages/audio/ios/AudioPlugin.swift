import AVFoundation
import CryptoKit
import Nativue
import UniformTypeIdentifiers

/// The players and recorders JS creates (src/index.ts's AudioPlayer and AudioRecorder, by id).
public final class AudioPlugin: NativuePlugin {
    /// On the main thread.
    private var playersById: [Int: NativueAudioPlayer] = [:]
    private var recordersById: [Int: NativueAudioRecorder] = [:]

    public init() {}

    public func register(in registry: PluginRegistry) {
        AudioSession.isInUse = { [unowned self] in
            playersById.values.contains { $0.isActive } || recordersById.values.contains { $0.isOpen }
        }

        addMainFunction("audio.createPlayer", in: registry) { [unowned self] arguments in
            let id = Self.id(arguments)

            playersById[id]?.release()
            playersById[id] = NativueAudioPlayer(source: AudioSource(arguments[1])) { event, payload in
                registry.sendEvent("audio.playerEvent", payload.merging(["playerId": id, "type": event]) { $1 })
            }
        }
        addMainFunction("audio.replace", in: registry) { [unowned self] arguments in
            playersById[Self.id(arguments)]?.replace(with: AudioSource(arguments[1]))
        }
        addMainFunction("audio.releasePlayer", in: registry) { [unowned self] arguments in
            playersById.removeValue(forKey: Self.id(arguments))?.release()
            AudioSession.deactivateIfIdle()
        }
        addMainFunction("audio.play", in: registry) { [unowned self] arguments in playersById[Self.id(arguments)]?.play() }
        addMainFunction("audio.pause", in: registry) { [unowned self] arguments in playersById[Self.id(arguments)]?.pause() }
        addMainFunction("audio.seek", in: registry) { [unowned self] arguments in
            playersById[Self.id(arguments)]?.seek(to: (arguments[1] as? NSNumber)?.doubleValue ?? 0)
        }
        addMainFunction("audio.set", in: registry) { [unowned self] arguments in
            playersById[Self.id(arguments)]?.setOption(arguments[1] as? String ?? "", to: arguments[2])
        }
        addMainFunction("audio.setMode", in: registry) { arguments in
            AudioSession.playsInSilentMode = arguments[0] as? Bool ?? true
            AudioSession.mixesWithOthers = arguments[1] as? Bool ?? false
            if AudioSession.isInUse() { AudioSession.activate() }
        }
        addMainFunction("audio.releaseAll", in: registry) { [unowned self] _ in
            playersById.values.forEach { $0.release() }
            recordersById.values.forEach { $0.release() }
            playersById.removeAll()
            recordersById.removeAll()
            AudioSession.deactivateIfIdle()
        }

        registry.addAsyncFunction("audio.record") { [unowned self] arguments in
            try await MainActor.run { try recorder(Self.id(arguments), registry).record() }

            return nil
        }
        addMainFunction("audio.pauseRecording", in: registry) { [unowned self] arguments in
            recordersById[Self.id(arguments)]?.pause()
        }
        registry.addAsyncFunction("audio.stopRecording") { [unowned self] arguments in
            await MainActor.run {
                let uri = recordersById[Self.id(arguments)]?.stop()

                AudioSession.deactivateIfIdle()

                return uri
            }
        }
        addMainFunction("audio.releaseRecorder", in: registry) { [unowned self] arguments in
            recordersById.removeValue(forKey: Self.id(arguments))?.release()
            AudioSession.deactivateIfIdle()
        }

        registry.addAsyncFunction("audio.getRecordingPermission") { _ in Self.recordingPermission() }

        registry.addAsyncFunction("audio.requestRecordingPermission") { _ in
            await withCheckedContinuation { continuation in
                AVAudioSession.sharedInstance().requestRecordPermission { _ in continuation.resume() }
            }

            return Self.recordingPermission()
        }
    }

    @MainActor
    private func recorder(_ id: Int, _ registry: PluginRegistry) -> NativueAudioRecorder {
        if let recorder = recordersById[id] { return recorder }

        let recorder = NativueAudioRecorder { state in
            registry.sendEvent("audio.recorderEvent", state.merging(["recorderId": id]) { $1 })
        }

        recordersById[id] = recorder

        return recorder
    }

    /// Called from the JS thread; the work happens on the main thread, in order.
    private func addMainFunction(
        _ name: String,
        in registry: PluginRegistry,
        _ function: @escaping @MainActor ([Any]) -> Void
    ) {
        registry.addFunction(name) { arguments in
            DispatchQueue.main.async { MainActor.assumeIsolated { function(arguments) } }

            return nil
        }
    }

    private static func id(_ arguments: [Any]) -> Int {
        (arguments[0] as? NSNumber)?.intValue ?? 0
    }

    private static func recordingPermission() -> [String: Any] {
        switch AVAudioSession.sharedInstance().recordPermission {
        case .granted: permissionResponse(.granted)
        case .undetermined: permissionResponse(.undetermined)
        default: permissionResponse(.denied)
        }
    }
}

/// The app's one audio session, shared by its players and recorders: set before each plays or records.
@MainActor
enum AudioSession {
    static var playsInSilentMode = true
    static var mixesWithOthers = false
    /// Recorders with a recording open: while there's one, a player can't take the microphone away.
    static var openRecordings = 0
    /// Whether a player plays or a recording is open; set once by AudioPlugin, as it registers.
    nonisolated(unsafe) static var isInUse: @MainActor () -> Bool = { false }

    static func activate() {
        let session = AVAudioSession.sharedInstance()
        let options: AVAudioSession.CategoryOptions = mixesWithOthers ? .mixWithOthers : []

        if openRecordings > 0 {
            try? session.setCategory(.playAndRecord, options: options.union(.defaultToSpeaker))
        } else if playsInSilentMode {
            try? session.setCategory(.playback, options: options)
        } else {
            try? session.setCategory(mixesWithOthers ? .ambient : .soloAmbient)
        }
        try? session.setActive(true)
    }

    /// Once nothing plays or records, the sound of other apps it stopped (music) comes back.
    static func deactivateIfIdle() {
        guard !mixesWithOthers, !isInUse() else { return }

        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

/// Where recordings, and the sounds imported into the app's code, are written.
let audioDirectory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("nativue-audio")

/// { uri, headers } from JS; nil for none.
struct AudioSource {
    let url: URL
    let headers: [String: String]

    @MainActor init?(_ value: Any) {
        guard
            let source = value as? [String: Any],
            let uri = source["uri"] as? String,
            let url = uri.hasPrefix("data:") ? Self.file(forDataURL: uri) : URL(string: uri)
        else { return nil }

        self.url = url
        headers = source["headers"] as? [String: String] ?? [:]
    }

    @MainActor private static var filesByDataURL: [String: URL] = [:]

    /// AVPlayer can't open a data: URL (a sound imported into the app's code): it's written to a file, once.
    /// ponytail: decoded on the main thread, fine for short sounds; off it if long ones stutter.
    @MainActor private static func file(forDataURL dataURL: String) -> URL? {
        if let file = filesByDataURL[dataURL] { return file }

        let mimeType = dataURL.dropFirst("data:".count).prefix { $0 != ";" && $0 != "," }
        let fileExtension = UTType(mimeType: String(mimeType))?.preferredFilenameExtension ?? "audio"
        let hash = SHA256.hash(data: Data(dataURL.utf8)).map { String(format: "%02x", $0) }.joined()
        let file = audioDirectory.appendingPathComponent("\(hash).\(fileExtension)")

        if FileManager.default.fileExists(atPath: file.path) {
            filesByDataURL[dataURL] = file

            return file
        }
        guard let url = URL(string: dataURL), let data = try? Data(contentsOf: url) else { return nil }

        try? FileManager.default.createDirectory(at: audioDirectory, withIntermediateDirectories: true)

        guard (try? data.write(to: file)) != nil else { return nil }

        filesByDataURL[dataURL] = file

        return file
    }
}
