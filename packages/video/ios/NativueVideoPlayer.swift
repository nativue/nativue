import AVFoundation
import UIKit

/// An AVPlayer driven by JS's VideoPlayer: what it does goes back as events (playingChange,
/// statusChange, timeUpdate, playToEnd). On the main thread.
@MainActor
final class NativueVideoPlayer {
    typealias SendEvent = (_ event: String, _ payload: [String: Any]) -> Void

    let player = AVPlayer()

    private let sendEvent: SendEvent
    private var loop = false
    private var muted = false
    private var volume: Float = 1
    private var playbackRate: Float = 1
    private var timeUpdateEventInterval: Double = 1
    private var playingObservation: NSKeyValueObservation?
    private var itemObservation: NSKeyValueObservation?
    private var timeObserver: Any?
    private var endObserver: NSObjectProtocol?
    private var lastStatus = "idle"
    private var isPlaying = false

    init(source: VideoSource?, sendEvent: @escaping SendEvent) {
        self.sendEvent = sendEvent

        playingObservation = player.observe(\.timeControlStatus) { [weak self] player, _ in
            MainActor.assumeIsolated { self?.timeControlStatusDidChange(player.timeControlStatus) }
        }
        replace(with: source)
        updateTimeObserver()
    }

    func replace(with source: VideoSource?) {
        let wasPlaying = player.rate > 0
        let item = source.map { source in
            AVPlayerItem(asset: AVURLAsset(url: source.url, options: ["AVURLAssetHTTPHeaderFieldsKey": source.headers]))
        }

        observeEnd(of: item)
        itemObservation = item?.observe(\.status) { [weak self] item, _ in
            MainActor.assumeIsolated { self?.itemStatusDidChange(item) }
        }

        player.replaceCurrentItem(with: item)
        sendStatus(item == nil ? "idle" : "loading")
        if wasPlaying { play() }
    }

    func play() {
        updateAudioSession()
        if let item = player.currentItem, item.duration.isNumeric, item.currentTime() >= item.duration {
            player.seek(to: .zero)
        }
        player.playImmediately(atRate: playbackRate)
    }

    func pause() {
        player.pause()
    }

    func seek(to seconds: Double) {
        player.seek(to: CMTime(seconds: seconds, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
    }

    func setOption(_ option: String, to value: Any) {
        switch option {
        case "loop": loop = value as? Bool ?? false
        case "muted":
            muted = value as? Bool ?? false
            player.isMuted = muted
            if player.rate > 0 { updateAudioSession() }
        case "volume":
            volume = (value as? NSNumber)?.floatValue ?? 1
            player.volume = volume
        case "playbackRate":
            playbackRate = (value as? NSNumber)?.floatValue ?? 1
            if player.rate > 0 { player.rate = playbackRate }
        case "timeUpdateEventInterval":
            timeUpdateEventInterval = (value as? NSNumber)?.doubleValue ?? 1
            updateTimeObserver()
        default: break
        }
    }

    func release() {
        player.pause()
        player.replaceCurrentItem(with: nil)
        playingObservation = nil
        itemObservation = nil
        if let timeObserver { player.removeTimeObserver(timeObserver) }
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        timeObserver = nil
        endObserver = nil
    }

    /// Sound even with the ring/silent switch on silent, as a video player's should; a muted video
    /// leaves the user's music playing.
    private func updateAudioSession() {
        let session = AVAudioSession.sharedInstance()

        try? session.setCategory(.playback, mode: .moviePlayback, options: muted ? .mixWithOthers : [])
        try? session.setActive(true)
    }

    /// Buffering is 'loading'; playing or paused again, with the item ready, 'readyToPlay'.
    private func timeControlStatusDidChange(_ status: AVPlayer.TimeControlStatus) {
        if isPlaying != (status == .playing) {
            isPlaying = status == .playing
            sendEvent("playingChange", ["playing": isPlaying])
        }
        if status == .waitingToPlayAtSpecifiedRate { return sendStatus("loading") }
        if player.currentItem?.status == .readyToPlay { sendStatus("readyToPlay") }
    }

    private func itemStatusDidChange(_ item: AVPlayerItem) {
        switch item.status {
        case .readyToPlay: sendStatus("readyToPlay")
        case .failed: sendStatus("error", error: item.error?.localizedDescription ?? "The video can't play")
        default: break
        }
    }

    private func sendStatus(_ status: String, error: String? = nil) {
        guard status != lastStatus || error != nil else { return }

        lastStatus = status
        let duration = player.currentItem?.duration.seconds ?? 0

        sendEvent("statusChange", [
            "status": status,
            "error": error ?? NSNull(),
            "duration": duration.isFinite ? duration : 0,
        ])
    }

    private func observeEnd(of item: AVPlayerItem?) {
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = item.map { item in
            NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main) {
                [weak self] _ in
                MainActor.assumeIsolated { self?.didPlayToEnd() }
            }
        }
    }

    private func didPlayToEnd() {
        sendEvent("playToEnd", [:])
        guard loop else { return }

        player.seek(to: .zero)
        player.playImmediately(atRate: playbackRate)
    }

    /// `currentTime` for JS, every `timeUpdateEventInterval` seconds while it plays.
    private func updateTimeObserver() {
        if let timeObserver { player.removeTimeObserver(timeObserver) }
        timeObserver = nil
        guard timeUpdateEventInterval > 0 else { return }

        let interval = CMTime(seconds: timeUpdateEventInterval, preferredTimescale: 600)

        timeObserver = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] time in
            MainActor.assumeIsolated { self?.sendEvent("timeUpdate", ["currentTime": time.seconds]) }
        }
    }
}
