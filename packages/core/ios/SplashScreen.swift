import UIKit

/// The launch screen, kept in a window of its own over the app until JS's first render, or until
/// SplashScreen.hide() after SplashScreen.preventAutoHide(). iOS takes its own down on the app's first
/// frame, before JS has rendered anything.
final class SplashScreen {
    private var window: UIWindow?
    private var isKept = false

    func show() {
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene else { return }

        let window = UIWindow(windowScene: scene)
        window.windowLevel = .normal + 1
        window.rootViewController = Self.launchScreen()
        window.isHidden = false
        self.window = window
    }

    func setKept(_ isKept: Bool, hasRendered: Bool) {
        self.isKept = isKept
        hideIfDone(hasRendered: hasRendered)
    }

    func hideIfDone(hasRendered: Bool) {
        guard hasRendered, !isKept else { return }

        hide()
    }

    /// Also for an error before the first render: dismissing its overlay would leave the splash screen.
    func hide() {
        guard let window else { return }

        self.window = nil
        UIView.animate(withDuration: 0.2, animations: { window.alpha = 0 }) { _ in window.isHidden = true }
    }

    /// Info.plist's: a storyboard, or UILaunchScreen's color and image (centered at its size, as iOS does).
    private static func launchScreen() -> UIViewController {
        let info = Bundle.main.infoDictionary ?? [:]

        if let storyboardName = info["UILaunchStoryboardName"] as? String,
           let controller = UIStoryboard(name: storyboardName, bundle: nil).instantiateInitialViewController() {
            return controller
        }

        let launchScreen = info["UILaunchScreen"] as? [String: Any] ?? [:]
        let controller = UIViewController()
        controller.view.backgroundColor = (launchScreen["UIColorName"] as? String).flatMap { UIColor(named: $0) } ?? .systemBackground

        if let image = (launchScreen["UIImageName"] as? String).flatMap({ UIImage(named: $0) }) {
            let imageView = UIImageView(image: image)
            imageView.autoresizingMask = [.flexibleTopMargin, .flexibleBottomMargin, .flexibleLeftMargin, .flexibleRightMargin]
            imageView.center = CGPoint(x: controller.view.bounds.midX, y: controller.view.bounds.midY)
            controller.view.addSubview(imageView)
        }

        return controller
    }
}
