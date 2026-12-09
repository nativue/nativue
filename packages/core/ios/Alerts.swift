import ObjectiveC
import UIKit

/// Alert.alert: the system alert, its buttons in their order, reporting the index of the one pressed, or -1
/// when it goes away without one (the modal under it was dismissed, or it was never shown).
enum Alerts {
    private static var trackerKey: UInt8 = 0

    @MainActor
    static func controller(
        title: String?, message: String?, buttons: [[String: Any]], onClose: @escaping (Int) -> Void
    ) -> UIAlertController {
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        let tracker = CloseTracker(onClose: onClose)
        let shownButtons = buttons.isEmpty ? [["text": "OK"]] : buttons
        var hasCancelButton = false

        // Released with the alert: UIAlertController isn't meant to be subclassed to watch it close.
        objc_setAssociatedObject(alert, &trackerKey, tracker, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        for (index, button) in shownButtons.enumerated() {
            var style = actionStyle(button["style"] as? String)

            // UIKit takes one cancel button: the others are plain.
            if style == .cancel, hasCancelButton { style = .default }
            if style == .cancel { hasCancelButton = true }

            let text = button["text"] as? String ?? "OK"
            alert.addAction(UIAlertAction(title: text, style: style) { _ in tracker.close(with: index) })
        }

        return alert
    }

    /// Over the view controller on top, once a presentation or dismissal in progress ends: UIKit drops one
    /// started meanwhile (two alerts in a row, an alert as a modal closes).
    @MainActor
    static func present(
        _ alert: UIViewController,
        over topViewController: @escaping () -> UIViewController?,
        onUnavailable: @escaping (Error) -> Void
    ) {
        guard let top = topViewController() else {
            return onUnavailable(PluginError(code: "ERR_UNAVAILABLE", message: "There's no screen to show the alert on"))
        }

        let presentAgain = { present(alert, over: topViewController, onUnavailable: onUnavailable) }

        if let transition = top.transitionCoordinator {
            // Too late to join the transition: it's ending, try again right after.
            if !transition.animate(alongsideTransition: nil, completion: { _ in presentAgain() }) {
                DispatchQueue.main.async(execute: presentAgain)
            }
            return
        }

        top.present(alert, animated: true)
    }

    private static func actionStyle(_ style: String?) -> UIAlertAction.Style {
        switch style {
        case "cancel": .cancel
        case "destructive": .destructive
        default: .default
        }
    }
}

/// Reports how an alert closed, once: a button's index, or -1 when the alert is released without one.
/// Covered by another screen it stays alive, and reports nothing.
private final class CloseTracker {
    private let onClose: (Int) -> Void
    private var hasClosed = false

    init(onClose: @escaping (Int) -> Void) {
        self.onClose = onClose
    }

    func close(with index: Int) {
        guard !hasClosed else { return }

        hasClosed = true
        onClose(index)
    }

    deinit {
        close(with: -1)
    }
}
