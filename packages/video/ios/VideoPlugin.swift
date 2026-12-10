import Nativue
import UIKit

/// The players JS creates (src/index.ts's VideoPlayer, by id) and <VideoView>, which shows one.
public final class VideoPlugin: NativuePlugin {
    /// On the main thread.
    private var playersById: [Int: NativueVideoPlayer] = [:]

    public init() {}

    public func register(in registry: PluginRegistry) {
        registry.addView("VideoView") { [unowned self] sendEvent in
            NativueVideoView(sendEvent: sendEvent) { [unowned self] id in playersById[id] }
        }

        addPlayerFunction("video.create", in: registry) { [unowned self] id, arguments in
            playersById[id]?.release()
            playersById[id] = NativueVideoPlayer(source: VideoSource(arguments[1])) { event, payload in
                registry.sendEvent("video.event", payload.merging(["playerId": id, "type": event]) { $1 })
            }
        }
        addPlayerFunction("video.replace", in: registry) { [unowned self] id, arguments in
            playersById[id]?.replace(with: VideoSource(arguments[1]))
        }
        addPlayerFunction("video.release", in: registry) { [unowned self] id, _ in
            playersById.removeValue(forKey: id)?.release()
        }
        registry.addFunction("video.releaseAll") { [unowned self] _ in
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    self.playersById.values.forEach { $0.release() }
                    self.playersById.removeAll()
                }
            }

            return nil
        }
        addPlayerFunction("video.play", in: registry) { [unowned self] id, _ in playersById[id]?.play() }
        addPlayerFunction("video.pause", in: registry) { [unowned self] id, _ in playersById[id]?.pause() }
        addPlayerFunction("video.seek", in: registry) { [unowned self] id, arguments in
            playersById[id]?.seek(to: (arguments[1] as? NSNumber)?.doubleValue ?? 0)
        }
        addPlayerFunction("video.set", in: registry) { [unowned self] id, arguments in
            playersById[id]?.setOption(arguments[1] as? String ?? "", to: arguments[2])
        }
    }

    /// Called from the JS thread; the player's work happens on the main thread, in order.
    private func addPlayerFunction(
        _ name: String,
        in registry: PluginRegistry,
        _ function: @escaping @MainActor (Int, [Any]) -> Void
    ) {
        registry.addFunction(name) { arguments in
            let id = (arguments[0] as? NSNumber)?.intValue ?? 0

            DispatchQueue.main.async { MainActor.assumeIsolated { function(id, arguments) } }

            return nil
        }
    }
}

/// { uri, headers } from JS; nil for none.
struct VideoSource {
    let url: URL
    let headers: [String: String]

    init?(_ value: Any) {
        guard
            let source = value as? [String: Any],
            let uri = source["uri"] as? String,
            let url = URL(string: uri)
        else { return nil }

        self.url = url
        headers = source["headers"] as? [String: String] ?? [:]
    }
}
