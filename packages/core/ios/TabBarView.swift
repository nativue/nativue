import UIKit

/// View behind <TabBar>: a UITabBarController whose tabs are the <Screen> children JS renders. JS owns
/// the selected tab; a tap on the bar is reported so JS switches to it.
final class TabBarView: UIView, ScreenContainer, UITabBarControllerDelegate {
    var onTabChange: ((Int) -> Void)?

    private let tabBarController = UITabBarController()
    private var screens: [ScreenController] = []
    private var selectedIndex = 0
    private var isSyncScheduled = false

    override init(frame: CGRect) {
        super.init(frame: frame)

        tabBarController.delegate = self
        tabBarController.view.frame = bounds
        tabBarController.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(tabBarController.view)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()

        embedInNearestViewController(tabBarController)
    }

    /// Also called when JS reorders tabs, so it drops the old position first.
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

    var tabBar: UITabBar { tabBarController.tabBar }

    /// Through the appearance: the glass tab bar (iOS 26) ignores unselectedItemTintColor.
    func setInactiveTintColor(_ color: UIColor?) {
        updateAppearance { appearance in
            for itemAppearance in [
                appearance.stackedLayoutAppearance,
                appearance.inlineLayoutAppearance,
                appearance.compactInlineLayoutAppearance,
            ] {
                itemAppearance.normal.iconColor = color
                itemAppearance.normal.titleTextAttributes = color.map { [.foregroundColor: $0] } ?? [:]
            }
        }
    }

    /// A solid color instead of the system's material; nil brings the material back. Only the background
    /// changes: configureWith...Background() would also reset the item colors. The glass tab bar (iOS 26)
    /// ignores it.
    func setBarBackgroundColor(_ color: UIColor?) {
        let defaults = UITabBarAppearance()

        updateAppearance { appearance in
            appearance.backgroundEffect = color == nil ? defaults.backgroundEffect : nil
            appearance.backgroundColor = color ?? defaults.backgroundColor
        }
    }

    /// Scrolled to the bottom or not, the bar looks the same.
    private func updateAppearance(_ change: (UITabBarAppearance) -> Void) {
        let appearance = tabBar.standardAppearance.copy()
        change(appearance)
        tabBar.standardAppearance = appearance
        tabBar.scrollEdgeAppearance = appearance
    }

    /// For a bar JS draws instead: the screens then reach the bottom of this view.
    func setTabBarHidden(_ hidden: Bool) {
        if #available(iOS 18, *) {
            tabBarController.isTabBarHidden = hidden
        } else {
            tabBar.isHidden = hidden
        }
    }

    func select(index: Int) {
        selectedIndex = index
        scheduleSync()
    }

    /// One sync per batch, after the tabs and the selection of that batch are in.
    private func scheduleSync() {
        guard !isSyncScheduled else { return }

        isSyncScheduled = true
        DispatchQueue.main.async { [self] in
            isSyncScheduled = false

            if !(tabBarController.viewControllers ?? []).elementsEqual(screens, by: ===) {
                tabBarController.setViewControllers(screens, animated: false)
            }

            if screens.indices.contains(selectedIndex), tabBarController.selectedIndex != selectedIndex {
                tabBarController.selectedIndex = selectedIndex
            }
        }
    }

    func tabBarController(_ tabBarController: UITabBarController, didSelect viewController: UIViewController) {
        selectedIndex = tabBarController.selectedIndex
        onTabChange?(selectedIndex)
    }

    /// Tapping the selected tab again: UIKit already pops its stack to the first screen; on that first
    /// screen, scroll its list to the top instead (UIKit can't find our scroll views).
    func tabBarController(_ tabBarController: UITabBarController, shouldSelect viewController: UIViewController) -> Bool {
        if viewController === tabBarController.selectedViewController, askToPopToFirst(viewController) { return false }
        if viewController === tabBarController.selectedViewController, !hasScreensToPop(viewController) {
            firstScrollView(in: viewController.view)?.scrollToTop()
        }

        return true
    }

    /// The selected tab tapped again on a bar JS draws: what tapping it again on the native bar does.
    func reselect() {
        guard let selected = tabBarController.selectedViewController, !askToPopToFirst(selected) else { return }

        if hasScreensToPop(selected) {
            navigationStack(in: selected)?.popToRootViewController(animated: true)
        } else {
            firstScrollView(in: selected.view)?.scrollToTop()
        }
    }

    /// Whether the selected tab's stack has screens to go back from, or the selected tab's of a navigator
    /// nested in it: a drawer's edge swipe then goes back.
    var selectedTabHasScreensToPop: Bool {
        guard let selected = tabBarController.selectedViewController else { return false }

        return hasScreensToPop(selected) || (firstNestedTabBar(in: selected.view)?.selectedTabHasScreensToPop ?? false)
    }

    private func firstNestedTabBar(in root: UIView) -> TabBarView? {
        var queue = root.subviews

        while !queue.isEmpty {
            let view = queue.removeFirst()
            if let tabBar = view as? TabBarView { return tabBar }
            queue.append(contentsOf: view.subviews)
        }

        return nil
    }

    /// Back to the first screen would take a screen that prevents its removal (usePreventRemove): JS asks
    /// instead, leaving from the second screen.
    private func askToPopToFirst(_ viewController: UIViewController) -> Bool {
        let screens = navigationStack(in: viewController)?.viewControllers.compactMap { $0 as? ScreenController } ?? []

        guard screens.dropFirst().contains(where: \.preventsRemove) else { return false }

        screens[1].onEvent?("removeprevented", nil)

        return true
    }

    private func hasScreensToPop(_ viewController: UIViewController) -> Bool {
        (navigationStack(in: viewController)?.viewControllers.count ?? 0) > 1
    }

    private func navigationStack(in viewController: UIViewController) -> UINavigationController? {
        viewController.children.lazy.compactMap { $0 as? UINavigationController }.first
    }

    /// Breadth-first, so the list of the screen wins over one nested deeper.
    private func firstScrollView(in root: UIView) -> VueScrollView? {
        var queue = [root]

        while !queue.isEmpty {
            let view = queue.removeFirst()
            if let scrollView = view as? VueScrollView { return scrollView }
            queue.append(contentsOf: view.subviews)
        }

        return nil
    }
}

private extension UIScrollView {
    func scrollToTop() {
        setContentOffset(CGPoint(x: contentOffset.x, y: -adjustedContentInset.top), animated: true)
    }
}
