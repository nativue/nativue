import UIKit

/// View behind <Drawer>: children are [content, scrim, panel]. The panel slides in from its side over the
/// content, which the scrim dims. JS owns whether it's open; a drag, a tap on the scrim or VoiceOver's
/// escape gesture is reported so JS follows. Driven natively, so the panel follows the finger.
final class DrawerLayoutView: UIView, UIGestureRecognizerDelegate {
    var onOpenChange: ((Bool) -> Void)?
    var isSwipeEnabled = true

    var isOnRight = false {
        didSet { apply(progress) }
    }

    private(set) var isOpen = false
    /// 0 closed, 1 open.
    private var progress: CGFloat = 0
    private var progressAtStart: CGFloat = 0
    private var isAnimating = false
    /// Counts settles: UIKit can finish an older one while a newer one runs, which must not end it.
    private var settleCount = 0
    private lazy var panRecognizer = UIPanGestureRecognizer(target: self, action: #selector(handlePan))
    private lazy var scrimTapRecognizer = UITapGestureRecognizer(target: self, action: #selector(closeByUser))

    private var contentView: UIView? { subviews.count > 2 ? subviews[0] : nil }
    private var scrimView: UIView? { subviews.count > 2 ? subviews[1] : nil }
    private var panelView: UIView? { subviews.count > 2 ? subviews[2] : nil }
    private var panelWidth: CGFloat { max(panelView?.bounds.width ?? 0, 1) }
    /// +1 when dragging toward the panel's side opens it.
    private var openingDirection: CGFloat { isOnRight ? -1 : 1 }
    private static let edgeWidth: CGFloat = 24

    override init(frame: CGRect) {
        super.init(frame: frame)

        clipsToBounds = true
        for recognizer in [panRecognizer, scrimTapRecognizer] {
            recognizer.delegate = self
            addGestureRecognizer(recognizer)
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func didAddSubview(_ subview: UIView) {
        super.didAddSubview(subview)

        apply(progress)
    }

    override func layoutSubviews() {
        super.layoutSubviews()

        apply(progress)
    }

    /// From JS: animates there, unreported.
    func setOpen(_ open: Bool) {
        guard open != isOpen else { return }

        settle(open: open)
    }

    @objc private func handlePan(_ recognizer: UIPanGestureRecognizer) {
        switch recognizer.state {
        case .began:
            stopAnimationWhereItIs()
            progressAtStart = progress

        case .changed:
            let delta = recognizer.translation(in: self).x * openingDirection / panelWidth
            apply(min(max(progressAtStart + delta, 0), 1))

        case .ended, .cancelled:
            let velocity = recognizer.velocity(in: self).x * openingDirection
            let open = velocity > 500 || (progress > 0.5 && velocity > -500)

            settle(open: open)
            onOpenChange?(open)

        default:
            break
        }
    }

    /// Grabbed mid-animation, the panel stops where it shows and follows the finger from there.
    private func stopAnimationWhereItIs() {
        guard isAnimating, let shownOffset = panelView?.layer.presentation()?.affineTransform().tx else { return }

        panelView?.layer.removeAllAnimations()
        scrimView?.layer.removeAllAnimations()
        isAnimating = false
        apply(1 - abs(shownOffset) / panelWidth)
    }

    @objc private func closeByUser() {
        settle(open: false)
        onOpenChange?(false)
    }

    private func settle(open: Bool) {
        isOpen = open
        isAnimating = true
        settleCount += 1
        updateAccessibility()

        let currentSettle = settleCount

        UIView.animate(
            withDuration: 0.35, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: 0,
            options: [.allowUserInteraction, .beginFromCurrentState]
        ) { [self] in
            apply(open ? 1 : 0)
        } completion: { [self] finished in
            // Cut short by another settle, that one's still running.
            guard finished, currentSettle == settleCount else { return }

            isAnimating = false
            apply(progress)
        }
    }

    /// The panel off screen by what's left to open, the scrim as dark as it's open. Both hidden once closed,
    /// so the content takes touches again; not mid-animation, which would cut it short.
    private func apply(_ newProgress: CGFloat) {
        progress = newProgress

        let isShown = progress > 0 || isOpen || isAnimating
        let offset = (isOnRight ? 1 : -1) * panelWidth * (1 - progress)

        panelView?.transform = CGAffineTransform(translationX: offset, y: 0)
        panelView?.isHidden = !isShown
        scrimView?.alpha = progress
        scrimView?.isHidden = !isShown
    }

    /// Open, the panel is all VoiceOver reads, and it starts there.
    private func updateAccessibility() {
        contentView?.accessibilityElementsHidden = isOpen
        panelView?.accessibilityViewIsModal = isOpen
        if isOpen { UIAccessibility.post(notification: .screenChanged, argument: panelView) }
    }

    override func accessibilityPerformEscape() -> Bool {
        guard isOpen else { return false }

        closeByUser()

        return true
    }

    // MARK: - UIGestureRecognizerDelegate

    /// Open, horizontal drags anywhere close it. Closed, a drag from the panel's edge opens it, unless a
    /// stack there can go back, the drawer's own or one around it: the edge then swipes back.
    override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard gestureRecognizer === panRecognizer else { return true }
        guard isSwipeEnabled else { return false }

        let velocity = panRecognizer.velocity(in: self)
        guard abs(velocity.x) > abs(velocity.y) else { return false }
        if isOpen { return true }

        let location = panRecognizer.location(in: self)
        let isAtEdge = isOnRight ? location.x > bounds.width - Self.edgeWidth : location.x < Self.edgeWidth
        let canGoBack = (contentView as? TabBarView)?.selectedTabHasScreensToPop ?? false

        return isAtEdge && !canGoBack && !isInStackThatCanGoBack && velocity.x * openingDirection > 0
    }

    /// A stack the drawer is in can go back. Up to the modal it's in: a stack under that is another screen's.
    private var isInStackThatCanGoBack: Bool {
        var responder = next

        while let current = responder {
            if let stack = current as? UINavigationController, stack.viewControllers.count > 1 { return true }
            if let controller = current as? UIViewController, controller.parent == nil,
               controller.presentingViewController != nil {
                return false
            }
            responder = current.next
        }

        return false
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        guard gestureRecognizer === scrimTapRecognizer else { return true }
        guard isOpen, let panelView else { return false }

        return !panelView.frame.contains(touch.location(in: self))
    }
}
