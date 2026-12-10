import AVKit
import Nativue
import UIKit

/// <VideoView>: an AVPlayerViewController showing a player, with the system's controls, fullscreen and
/// picture in picture.
final class NativueVideoView: UIView, PluginView, AVPlayerViewControllerDelegate {
    private let sendEvent: PluginRegistry.SendEvent
    private let playerWithId: (Int) -> NativueVideoPlayer?
    private let playerViewController = AVPlayerViewController()

    init(sendEvent: @escaping PluginRegistry.SendEvent, playerWithId: @escaping (Int) -> NativueVideoPlayer?) {
        self.sendEvent = sendEvent
        self.playerWithId = playerWithId
        super.init(frame: .zero)

        clipsToBounds = true
        playerViewController.delegate = self
        playerViewController.view.backgroundColor = .clear
        playerViewController.view.frame = bounds
        playerViewController.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(playerViewController.view)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func setProp(_ key: String, value: Any?) {
        switch key {
        case "playerId": playerViewController.player = (value as? Int).flatMap(playerWithId)?.player
        case "nativeControls": playerViewController.showsPlaybackControls = value as? Bool ?? true
        case "contentFit": playerViewController.videoGravity = Self.videoGravity(value as? String)
        case "allowsPictureInPicture":
            let allows = value as? Bool ?? false

            playerViewController.allowsPictureInPicturePlayback = allows
            // Also on its own when the user leaves the app while it plays, as on Android.
            playerViewController.canStartPictureInPictureAutomaticallyFromInline = allows
        default: break
        }
    }

    private static func videoGravity(_ contentFit: String?) -> AVLayerVideoGravity {
        switch contentFit {
        case "cover": .resizeAspectFill
        case "fill": .resize
        default: .resizeAspect
        }
    }

    // The controller joins the screen's view controller, for its fullscreen and its controls' layout.
    override func didMoveToWindow() {
        super.didMoveToWindow()

        guard window != nil else {
            playerViewController.willMove(toParent: nil)
            playerViewController.removeFromParent()

            return
        }

        let parent = sequence(first: next, next: { $0?.next }).lazy.compactMap { $0 as? UIViewController }.first
        guard let parent, playerViewController.parent !== parent else { return }

        parent.addChild(playerViewController)
        playerViewController.didMove(toParent: parent)
    }

    func playerViewController(
        _ playerViewController: AVPlayerViewController,
        willBeginFullScreenPresentationWithAnimationCoordinator coordinator: UIViewControllerTransitionCoordinator
    ) {
        sendEvent("fullscreenenter", nil)
    }

    func playerViewController(
        _ playerViewController: AVPlayerViewController,
        willEndFullScreenPresentationWithAnimationCoordinator coordinator: UIViewControllerTransitionCoordinator
    ) {
        coordinator.animate(alongsideTransition: nil) { [weak self] context in
            if !context.isCancelled { self?.sendEvent("fullscreenexit", nil) }
        }
    }
}
