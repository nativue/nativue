import UIKit

/// Children of the native tree that are laid out as their own Yoga root, inside a view controller.
protocol ContentRoot: AnyObject {
    func layoutContent()
}

/// Native views whose <Screen> children are view controllers (<ScreenStack>, <TabBar>), not subviews.
protocol ScreenContainer: AnyObject {
    func insertScreen(_ screen: ScreenController, at index: Int)
    func removeScreen(_ screen: ScreenController)
}

extension UIView {
    /// View controller containment, so an embedded controller gets appearance and trait updates.
    /// Call from didMoveToWindow.
    func embedInNearestViewController(_ controller: UIViewController) {
        guard window != nil else {
            controller.willMove(toParent: nil)
            controller.removeFromParent()
            return
        }

        let nearestViewController = sequence(first: next, next: { $0?.next })
            .lazy
            .compactMap { $0 as? UIViewController }
            .first
        guard controller.parent == nil, let parent = nearestViewController else { return }

        parent.addChild(controller)
        controller.didMove(toParent: parent)
    }
}

/// View behind <ScreenStack>: a UINavigationController whose view controllers mirror the <Screen> children
/// JS renders. JS owns the stack; a pop started natively (back button, edge swipe, sheet swiped down) is
/// reported back so JS drops the screen too.
///
/// A modal screen (`stackPresentation`) starts a group: it and the screens pushed after it live in their own
/// navigation controller, presented over the previous group's.
final class ScreenStackView: UIView, ScreenContainer, UINavigationControllerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    static let modalPresentationStyles: [String: UIModalPresentationStyle] = [
        "modal": .automatic,
        "formSheet": .formSheet,
        "fullScreenModal": .fullScreen,
    ]

    private let navigationController = ScreenNavigationController()
    private var modalNavigationControllers: [UINavigationController] = []
    private var screens: [ScreenController] = []
    private var isSyncScheduled = false
    /// Presenting or dismissing: UIKit refuses another until it completes, which syncs again.
    private var isPresentationChanging = false

    private var navigationControllers: [UINavigationController] { [navigationController] + modalNavigationControllers }

    var canGoBack: Bool { (navigationControllers.last?.viewControllers.count ?? 0) > 1 }

    override init(frame: CGRect) {
        super.init(frame: frame)

        configure(navigationController)
        navigationController.view.frame = bounds
        navigationController.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(navigationController.view)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()

        embedInNearestViewController(navigationController)
        if window != nil { scheduleSync() }
    }

    private func configure(_ navigationController: UINavigationController) {
        navigationController.delegate = self
        navigationController.navigationBar.prefersLargeTitles = true // screens opt in per navigationItem
        SwipeBackDelegate.install(on: navigationController)
    }

    /// Also called when JS moves a screen, so it drops the old position first.
    func insertScreen(_ screen: ScreenController, at index: Int) {
        screens.removeAll { $0 === screen }
        screen.container = self
        screens.insert(screen, at: min(index, screens.count))
        scheduleSync()
    }

    func removeScreen(_ screen: ScreenController) {
        screens.removeAll { $0 === screen }
        scheduleSync()
    }

    /// Read through the stack, since a screen being swiped away has already left its navigation controller.
    func navigationBarBottom(for screen: ScreenController) -> CGFloat {
        let groupIndex = screenGroups().firstIndex { group in group.contains { $0 === screen } } ?? 0
        let navigationController = navigationControllers.indices.contains(groupIndex)
            ? navigationControllers[groupIndex]
            : navigationController

        return navigationController.navigationBar.frame.maxY
    }

    func screenDidChangeHeaderVisibility(_ screen: ScreenController) {
        guard let navigationController = screen.navigationController,
              navigationController.topViewController === screen else { return }

        navigationController.setNavigationBarHidden(!screen.headerShown, animated: true)
    }

    /// One sync per batch: a push and a pop in the same update become a single animated transition.
    func scheduleSync() {
        guard !isSyncScheduled else { return }

        isSyncScheduled = true
        DispatchQueue.main.async { [self] in
            isSyncScheduled = false
            syncViewControllers()
        }
    }

    private func screenGroups() -> [[ScreenController]] {
        var groups: [[ScreenController]] = [[]]

        for screen in screens {
            if screen.isModal && !groups[groups.count - 1].isEmpty { groups.append([]) }
            groups[groups.count - 1].append(screen)
        }

        return groups
    }

    private func syncViewControllers() {
        updateBackButtonTitles()

        let groups = screenGroups()
        setScreens(groups[0], in: navigationController)

        guard !isPresentationChanging else { return }

        syncModals(Array(groups.dropFirst()))
    }

    private func setScreens(_ group: [ScreenController], in navigationController: UINavigationController) {
        guard !navigationController.viewControllers.elementsEqual(group, by: ===) else { return }

        // The screen coming in, or the top one going out.
        let oldTop = navigationController.viewControllers.last
        let movingScreen = (group.last.map { screen in !navigationController.viewControllers.contains(screen) } ?? false)
            ? group.last
            : oldTop as? ScreenController
        let animated = !navigationController.viewControllers.isEmpty && window != nil && movingScreen?.animation != "none"

        navigationController.setViewControllers(group, animated: animated)
    }

    /// Modals whose first screen is gone are dismissed (with everything above them); then the remaining
    /// groups are updated and new ones presented, one at a time.
    private func syncModals(_ groups: [[ScreenController]]) {
        let keptCount = zip(modalNavigationControllers, groups)
            .prefix { navigationController, group in navigationController.viewControllers.first === group.first }
            .count

        if keptCount < modalNavigationControllers.count {
            return dismissModals(from: keptCount)
        }

        for (navigationController, group) in zip(modalNavigationControllers, groups) {
            setScreens(group, in: navigationController)
        }

        if groups.count > modalNavigationControllers.count {
            presentModal(groups[modalNavigationControllers.count])
        }
    }

    /// The stack left the tree: the screens it presented close with it.
    func dismissPresentedScreens() {
        guard !modalNavigationControllers.isEmpty else { return }

        dismissModals(from: 0)
    }

    private func dismissModals(from index: Int) {
        let presenter = modalNavigationControllers[index].presentingViewController
        // UIKit animates the top one.
        let animated = (modalNavigationControllers.last?.viewControllers.first as? ScreenController)?.animation != "none"
        modalNavigationControllers.removeSubrange(index...)

        changePresentation { completion in presenter?.dismiss(animated: animated, completion: completion) }
    }

    private func presentModal(_ group: [ScreenController]) {
        let presenter = modalNavigationControllers.last ?? navigationController

        // Out of the window under a full-screen modal: UIKit would refuse without calling back. didMoveToWindow
        // syncs again once it's back.
        guard presenter.view.window != nil else { return }

        let modalNavigationController = ScreenNavigationController()

        configure(modalNavigationController)
        modalNavigationController.setViewControllers(group, animated: false)
        modalNavigationController.isModalInPresentation = Self.isModalLocked(group)
        modalNavigationController.modalPresentationStyle =
            Self.modalPresentationStyles[group[0].stackPresentation] ?? .automatic
        modalNavigationController.modalTransitionStyle = group[0].animation == "fade" ? .crossDissolve : .coverVertical
        modalNavigationController.presentationController?.delegate = self
        group[0].applySheetDetents()
        modalNavigationControllers.append(modalNavigationController)

        changePresentation { completion in
            presenter.present(modalNavigationController, animated: group[0].animation != "none", completion: completion)
        }
    }

    private func changePresentation(_ change: (@escaping () -> Void) -> Void) {
        isPresentationChanging = true
        change { [weak self] in
            self?.isPresentationChanging = false
            self?.scheduleSync()
        }
    }

    /// iOS reads the back button title from the previous screen; headerBackTitle is set on the current one.
    private func updateBackButtonTitles() {
        for (index, screen) in screens.enumerated().dropFirst() {
            screens[index - 1].navigationItem.backButtonTitle = screen.headerBackTitle
        }
    }

    private func reportDismissed(_ dismissedScreens: [ScreenController]) {
        guard !dismissedScreens.isEmpty else { return }

        screens.removeAll { screen in dismissedScreens.contains { $0 === screen } }
        dismissedScreens.forEach { $0.onEvent?("dismissed", nil) }
    }

    /// A modal's swipe down follows its top screen's gestureEnabled, and stops for any of its screens that
    /// prevents its removal: the swipe would take them all.
    private static func isModalLocked(_ group: [ScreenController]) -> Bool {
        !(group.last?.gestureEnabled ?? true) || group.contains(where: \.preventsRemove)
    }

    func updateModalLocks() {
        for controller in navigationControllers {
            controller.isModalInPresentation = Self.isModalLocked(controller.viewControllers.compactMap { $0 as? ScreenController })
        }
    }

    // MARK: - UIAdaptivePresentationControllerDelegate

    /// A swipe down on a modal locked by a screen that prevents its removal. One locked by gestureEnabled
    /// stays, nothing asked.
    func presentationControllerDidAttemptToDismiss(_ presentationController: UIPresentationController) {
        guard let group = presentationController.presentedViewController as? UINavigationController,
              group.viewControllers.contains(where: { ($0 as? ScreenController)?.preventsRemove == true })
        else { return }

        // The swipe would take the whole group: JS leaves from its first screen, asking the guarded one.
        let firstScreen = group.viewControllers.first as? ScreenController

        firstScreen?.onEvent?("removeprevented", nil)
    }

    /// A sheet swiped down took its group, and any modal above it, with it.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        guard let index = modalNavigationControllers.firstIndex(where: {
            $0 === presentationController.presentedViewController
        }) else { return }

        let dismissedScreens = modalNavigationControllers[index...].flatMap(\.viewControllers)
        modalNavigationControllers.removeSubrange(index...)
        reportDismissed(dismissedScreens.compactMap { $0 as? ScreenController })
    }

    // MARK: - UINavigationControllerDelegate

    func navigationController(
        _ navigationController: UINavigationController,
        willShow viewController: UIViewController,
        animated: Bool
    ) {
        let screen = viewController as? ScreenController
        let hidesHeader = !(screen?.headerShown ?? true)

        navigationController.isModalInPresentation = Self.isModalLocked(
            navigationController.viewControllers.compactMap { $0 as? ScreenController }
        )

        // Touching the bar during an interactive pop (edge swipe) commits its transition at once, so the
        // previous screen's large title would jump in as soon as the swipe starts: only change what changes.
        if navigationController.isNavigationBarHidden != hidesHeader {
            if let coordinator = navigationController.transitionCoordinator, coordinator.isInteractive {
                if hidesHeader {
                    hideHeaderWhenSwipeCompletes(in: navigationController, coordinator: coordinator)
                } else {
                    showHeaderAlongsideSwipe(in: navigationController, coordinator: coordinator)
                }
            } else {
                navigationController.setNavigationBarHidden(hidesHeader, animated: animated)
            }
        }

        let navigationBar = navigationController.navigationBar
        guard navigationBar.tintColor != screen?.headerTintColor else { return }

        // Alongside the transition, so a cancelled swipe restores the color too.
        let previousTintColor = navigationBar.tintColor
        guard let transitionCoordinator = navigationController.transitionCoordinator else {
            navigationBar.tintColor = screen?.headerTintColor
            return
        }

        transitionCoordinator.animate(alongsideTransition: { _ in
            navigationBar.tintColor = screen?.headerTintColor
        }, completion: { context in
            if context.isCancelled { navigationBar.tintColor = previousTintColor }
        })
    }

    /// Hiding the bar during an edge swipe makes UIKit re-layout its buttons, and a cancelled swipe then
    /// jumps them back. Instead the bar fades out with the swipe and is hidden only once it completes (the
    /// revealed screen ignores the bar anyway, see ScreenController.ignoreHeaderInSafeArea).
    private func hideHeaderWhenSwipeCompletes(
        in navigationController: UINavigationController,
        coordinator: UIViewControllerTransitionCoordinator
    ) {
        let navigationBar = navigationController.navigationBar

        coordinator.animate(alongsideTransition: { _ in
            navigationBar.alpha = 0
        }, completion: { context in
            navigationBar.alpha = 1
            if !context.isCancelled { navigationController.setNavigationBarHidden(true, animated: false) }
        })
    }

    /// Swiping back from a screen without a header to one with it: the bar fades in with the swipe, and goes
    /// away again if it's cancelled.
    private func showHeaderAlongsideSwipe(
        in navigationController: UINavigationController,
        coordinator: UIViewControllerTransitionCoordinator
    ) {
        let navigationBar = navigationController.navigationBar

        navigationBar.alpha = 0
        navigationController.setNavigationBarHidden(false, animated: false)
        coordinator.animate(alongsideTransition: { _ in
            navigationBar.alpha = 1
        }, completion: { context in
            navigationBar.alpha = 1
            if context.isCancelled { navigationController.setNavigationBarHidden(true, animated: false) }
        })
    }

    func navigationController(
        _ navigationController: UINavigationController,
        animationControllerFor operation: UINavigationController.Operation,
        from fromViewController: UIViewController,
        to toViewController: UIViewController
    ) -> UIViewControllerAnimatedTransitioning? {
        let isPush = operation == .push
        guard let screen = (isPush ? toViewController : fromViewController) as? ScreenController,
              screen.hasCustomTransition
        else { return nil }

        return ScreenTransition(animation: screen.animation, isPush: isPush)
    }

    /// Screens of this navigation controller's group that left it without JS asking were popped natively.
    func navigationController(
        _ navigationController: UINavigationController,
        didShow viewController: UIViewController,
        animated: Bool
    ) {
        guard let groupIndex = navigationControllers.firstIndex(where: { $0 === navigationController }) else { return }

        let groups = screenGroups()
        guard groups.indices.contains(groupIndex) else { return }

        let shownScreens = navigationController.viewControllers
        reportDismissed(groups[groupIndex].filter { screen in !shownScreens.contains { $0 === screen } })
    }
}

/// Pops that would take a screen that prevents its removal keep it, and report "removeprevented" for JS
/// to ask: the back button before iOS 16 (no navigationItem.backAction), its long press menu, VoiceOver's
/// escape. JS's own changes go through setViewControllers.
private final class ScreenNavigationController: UINavigationController {
    private typealias ShouldPop = @convention(c) (AnyObject, Selector, UINavigationBar, UINavigationItem) -> Bool

    @objc(navigationBar:shouldPopItem:)
    func navigationBar(_ navigationBar: UINavigationBar, shouldPop item: UINavigationItem) -> Bool {
        if let screen = topViewController as? ScreenController, screen.navigationItem === item, screen.preventsRemove {
            screen.onEvent?("removeprevented", nil)

            return false
        }

        return popsAsUIKit(navigationBar, item)
    }

    /// UINavigationController's own answer, which also pops: this subclass only answers first.
    private func popsAsUIKit(_ navigationBar: UINavigationBar, _ item: UINavigationItem) -> Bool {
        let selector = NSSelectorFromString("navigationBar:shouldPopItem:")

        guard UINavigationController.instancesRespond(to: selector),
              let implementation = class_getMethodImplementation(UINavigationController.self, selector)
        else { return true }

        return unsafeBitCast(implementation, to: ShouldPop.self)(self, selector, navigationBar, item)
    }

    override func popViewController(animated: Bool) -> UIViewController? {
        guard let screen = topViewController as? ScreenController, screen.preventsRemove else {
            return super.popViewController(animated: animated)
        }

        screen.onEvent?("removeprevented", nil)

        return nil
    }

    /// To a screen further back: one on the way that prevents its removal keeps them all, and JS asks,
    /// leaving from the first.
    override func popToViewController(_ viewController: UIViewController, animated: Bool) -> [UIViewController]? {
        let leavingScreens = viewControllers.drop { $0 !== viewController }.dropFirst().compactMap { $0 as? ScreenController }

        guard leavingScreens.contains(where: \.preventsRemove) else {
            return super.popToViewController(viewController, animated: animated)
        }

        leavingScreens.first?.onEvent?("removeprevented", nil)

        return nil
    }
}

/// The swipes back: from the left edge, and on iOS 26+ from anywhere on the content. UIKit's own delegate
/// refuses both once the bar is hidden (headerShown: false), so this one replaces it: they go back whenever
/// there's a screen to go back to, unless the top one turned them off (gestureEnabled) or a nested stack can
/// go back first. The edge swipe goes before scrolling; the content swipe waits for a horizontal scroll.
private final class SwipeBackDelegate: NSObject, UIGestureRecognizerDelegate {
    private static var key = 0

    private weak var navigationController: UINavigationController?
    /// On iOS 26 one swipe from the edge asks both recognizers: JS asks once.
    private var hasAskedThisSwipe = false

    /// Kept by the navigation controller: the recognizers' delegate is weak.
    static func install(on navigationController: UINavigationController) {
        // UIKit makes the recognizers with the navigation controller's view.
        navigationController.loadViewIfNeeded()

        let delegate = SwipeBackDelegate()

        delegate.navigationController = navigationController
        navigationController.interactivePopGestureRecognizer?.delegate = delegate
        if #available(iOS 26, *) { navigationController.interactiveContentPopGestureRecognizer?.delegate = delegate }
        objc_setAssociatedObject(navigationController, &key, delegate, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard let navigationController, navigationController.viewControllers.count > 1,
              navigationController.transitionCoordinator == nil else { return false }

        let topScreen = navigationController.topViewController as? ScreenController

        if topScreen.map(hasNestedStackThatCanGoBack) == true || topScreen?.gestureEnabled == false { return false }
        if topScreen?.hasCustomTransition == true { return false }

        // A screen that prevents its removal stays: the swipe asks, as the back button does.
        if let topScreen, topScreen.preventsRemove {
            ask(topScreen)

            return false
        }

        return true
    }

    private func ask(_ screen: ScreenController) {
        guard !hasAskedThisSwipe else { return }

        hasAskedThisSwipe = true
        screen.onEvent?("removeprevented", nil)
        DispatchQueue.main.async { self.hasAskedThisSwipe = false }
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        gestureRecognizer === navigationController?.interactivePopGestureRecognizer
            && scrollView(panning: otherGestureRecognizer) != nil
    }

    /// The content swipe waits for the screen's own drags (a row's swipe actions, a pan, a map), and for a
    /// scroll view's when it scrolls sideways: one that only scrolls down lets a sideways swipe go back.
    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRequireFailureOf otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        let edgeSwipe = navigationController?.interactivePopGestureRecognizer
        guard gestureRecognizer !== edgeSwipe, otherGestureRecognizer !== edgeSwipe else { return false }

        if let scrollView = scrollView(panning: otherGestureRecognizer) {
            return scrollView.contentSize.width > scrollView.bounds.width
        }

        return otherGestureRecognizer is UIPanGestureRecognizer
    }

    private func scrollView(panning gestureRecognizer: UIGestureRecognizer) -> UIScrollView? {
        guard let scrollView = gestureRecognizer.view as? UIScrollView,
              scrollView.panGestureRecognizer === gestureRecognizer else { return nil }

        return scrollView
    }

    private func hasNestedStackThatCanGoBack(_ screen: ScreenController) -> Bool {
        var views = screen.view.subviews

        while let view = views.popLast() {
            if let stack = view as? ScreenStackView, stack.canGoBack { return true }
            views.append(contentsOf: view.subviews)
        }

        return false
    }
}

/// A push in, or a pop out, of a screen with its own `animation`: fade, slideFromBottom or slideFromLeft.
private final class ScreenTransition: NSObject, UIViewControllerAnimatedTransitioning {
    private let animation: String
    private let isPush: Bool

    init(animation: String, isPush: Bool) {
        self.animation = animation
        self.isPush = isPush
    }

    func transitionDuration(using context: UIViewControllerContextTransitioning?) -> TimeInterval { 0.35 }

    func animateTransition(using context: UIViewControllerContextTransitioning) {
        guard let fromView = context.view(forKey: .from), let toView = context.view(forKey: .to),
              let toViewController = context.viewController(forKey: .to)
        else { return context.completeTransition(!context.transitionWasCancelled) }

        let container = context.containerView
        let movingView = isPush ? toView : fromView
        let offscreen = offscreenTransform(in: container.bounds)

        toView.frame = context.finalFrame(for: toViewController)
        if isPush { container.addSubview(toView) } else { container.insertSubview(toView, belowSubview: fromView) }

        if animation == "fade" { movingView.alpha = isPush ? 0 : 1 } else if isPush { movingView.transform = offscreen }

        UIView.animate(withDuration: transitionDuration(using: context), delay: 0, options: .curveEaseInOut) { [self] in
            if animation == "fade" { movingView.alpha = isPush ? 1 : 0 } else { movingView.transform = isPush ? .identity : offscreen }
        } completion: { _ in
            movingView.alpha = 1
            movingView.transform = .identity
            context.completeTransition(!context.transitionWasCancelled)
        }
    }

    private func offscreenTransform(in bounds: CGRect) -> CGAffineTransform {
        animation == "slideFromBottom"
            ? CGAffineTransform(translationX: 0, y: bounds.height)
            : CGAffineTransform(translationX: -bounds.width, y: 0)
    }
}
