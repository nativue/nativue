import UIKit
import yoga

/// View controller behind <Screen>: its view is the root of the screen's content (a Yoga root), and its
/// navigationItem is the native header.
final class ScreenController: UIViewController, ContentRoot {
    let contentNode = NativeNode(view: UIView(), measuresContent: false)
    /// The <ScreenStack> or <TabBar> showing this screen.
    weak var container: ScreenContainer?

    var onEvent: ((String, Any?) -> Void)?
    var headerTintColor: UIColor?
    var headerBackTitle: String?

    var headerShown = true {
        didSet {
            (container as? ScreenStackView)?.screenDidChangeHeaderVisibility(self)
            layoutContent()
        }
    }

    /// "push", or one of ScreenStackView.modalPresentationStyles.
    var stackPresentation = "push" {
        didSet { (container as? ScreenStackView)?.scheduleSync() }
    }

    var isModal: Bool { stackPresentation != "push" }

    /// "default", "none", "fade", "slideFromBottom", "slideFromRight" or "slideFromLeft": in and out.
    var animation = "default"

    /// Its own transition, which the swipe back can't follow.
    var hasCustomTransition: Bool { ["fade", "slideFromBottom", "slideFromLeft"].contains(animation) }

    var sheetDetents: [Double] = [1] {
        didSet {
            // The same options rendered again: the sheet stays where it is.
            guard sheetDetents != oldValue else { return }

            applySheetDetents()
        }
    }

    func applySheetDetents() {
        guard stackPresentation == "formSheet", navigationController?.viewControllers.first === self,
              let sheet = navigationController?.sheetPresentationController
        else { return }

        let isPresented = navigationController?.presentingViewController != nil
        let applyDetents = { [self] in
            sheet.detents = Self.detents(sheetDetents)
            sheet.prefersGrabberVisible = sheet.detents.count > 1
        }

        if isPresented { sheet.animateChanges(applyDetents) } else { applyDetents() }
    }

    private static func detents(_ fractions: [Double]) -> [UISheetPresentationController.Detent] {
        let fullHeight: [UISheetPresentationController.Detent] = fractions.contains { $0 >= 1 } ? [.large()] : []
        let partialFractions = fractions.filter { $0 < 1 }.sorted()

        // iOS 15 has only medium and large.
        guard #available(iOS 16, *) else { return (partialFractions.isEmpty ? [] : [.medium()]) + fullHeight }

        return partialFractions.map { fraction in
            .custom(identifier: .init("fraction-\(fraction)")) { context in context.maximumDetentValue * fraction }
        } + fullHeight
    }

    /// On top of a modal, it can't be swiped down without it either.
    var gestureEnabled = true {
        didSet { (container as? ScreenStackView)?.updateModalLocks() }
    }

    /// usePreventRemove: the back button, the swipe back and a modal's swipe down leave it on screen and
    /// report "removeprevented", for JS to ask.
    var preventsRemove = false {
        didSet {
            (container as? ScreenStackView)?.updateModalLocks()
            updateBackAction()
        }
    }

    /// iOS 16+: the back button runs this instead of popping, its look unchanged. Before, the navigation
    /// controller's shouldPop answers.
    private func updateBackAction() {
        guard #available(iOS 16, *) else { return }

        navigationItem.backAction = preventsRemove
            ? UIAction { [weak self] _ in self?.onEvent?("removeprevented", nil) }
            : nil
    }

    private var reportedSafeAreaInsets: UIEdgeInsets?

    init() {
        super.init(nibName: nil, bundle: nil)

        navigationItem.largeTitleDisplayMode = .never
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func loadView() {
        view = contentNode.view
        view.backgroundColor = .systemBackground
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()

        layoutContent()
    }

    /// The view extends under the header, so its background is there during transitions; the content
    /// starts below a visible header. Without one (header hidden, a tab, a nested navigator) the content
    /// fills the screen and <SafeAreaView> opts into the insets.
    func layoutContent() {
        guard isViewLoaded else { return }

        let headerBottom = updateTopPadding()
        contentNode.calculateLayout(width: view.bounds.width, height: view.bounds.height)
        reportSafeAreaInsets(below: headerBottom)
    }

    /// For useSafeAreaInsets() in the screen: below a visible header, the top has none.
    private func reportSafeAreaInsets(below headerBottom: CGFloat) {
        guard view.window != nil else { return }

        var insets = view.safeAreaInsets
        insets.top = max(0, insets.top - headerBottom)
        guard insets != reportedSafeAreaInsets else { return }

        reportedSafeAreaInsets = insets
        onEvent?("safeareainsetschange", insets.dictionary)
    }

    /// From this screen's own `headerShown`, never from the bar's current state: the bar belongs to the
    /// screen on top and is shown or hidden mid-transition, which would move the screens below it. The
    /// bar keeps its frame while hidden, so its bottom edge is stable. Read through the container, since a
    /// screen being swiped away has already left the navigation controller.
    private func updateTopPadding() -> CGFloat {
        let stack = container as? ScreenStackView
        let headerBottom = headerShown ? stack?.navigationBarBottom(for: self) ?? 0 : 0

        YGNodeStyleSetPadding(contentNode.yogaNode, .top, Float(headerBottom))

        return headerBottom
    }

    /// Only used when the screen is a tab.
    func setTabBarItem(label: String?, image: UIImage?, badge: String?) {
        tabBarItem.title = label ?? tabBarItem.title
        tabBarItem.image = image ?? tabBarItem.image
        tabBarItem.badgeValue = badge
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()

        ignoreHeaderInSafeArea()
        layoutContent()
    }

    /// A screen without a header must not move while the stack's bar is still visible over it (an edge
    /// swipe back to it): its safe area excludes whatever the bar adds over the window's.
    private func ignoreHeaderInSafeArea() {
        guard let window = view.window else { return }

        let insetWithoutAdjustment = view.safeAreaInsets.top - additionalSafeAreaInsets.top
        let headerOverlap = headerShown ? 0 : max(0, insetWithoutAdjustment - window.safeAreaInsets.top)

        if additionalSafeAreaInsets.top != -headerOverlap { additionalSafeAreaInsets.top = -headerOverlap }
    }

    /// `items` are [{ title?, systemImage?, svg? }]: an icon shows instead of the title; presses are reported with the side and index, since the
    /// handlers live in JS.
    func setHeaderItems(_ items: Any?, side: String) {
        let descriptions = items as? [[String: Any]] ?? []
        let barButtonItems = descriptions.enumerated().map { index, description in
            makeBarButtonItem(description, side: side, index: index)
        }

        if side == "right" {
            navigationItem.rightBarButtonItems = barButtonItems
        } else {
            navigationItem.leftBarButtonItems = barButtonItems
            navigationItem.leftItemsSupplementBackButton = true
        }
    }

    /// `options` is { placeholder, hideWhenScrolling }, or nil for none.
    func setSearchBar(_ options: [String: Any]?) {
        guard let options else {
            closeSearch()
            return
        }

        let searchController = navigationItem.searchController ?? makeSearchController()

        searchController.searchBar.placeholder = options["placeholder"] as? String
        navigationItem.hidesSearchBarWhenScrolling = options["hideWhenScrolling"] as? Bool ?? true
        navigationItem.searchController = searchController
    }

    private func closeSearch() {
        guard let searchController = navigationItem.searchController else { return }

        let wasSearching = searchController.isActive || !(searchController.searchBar.text ?? "").isEmpty

        searchController.isActive = false
        navigationItem.searchController = nil
        if wasSearching { onEvent?("searchcancel", nil) }
    }

    private func makeSearchController() -> UISearchController {
        let searchController = UISearchController(searchResultsController: nil)

        searchController.obscuresBackgroundDuringPresentation = false
        searchController.searchBar.delegate = self
        // A screen pushed while searching shows its own header, not this search bar.
        definesPresentationContext = true

        return searchController
    }

    private func makeBarButtonItem(_ description: [String: Any], side: String, index: Int) -> UIBarButtonItem {
        let title = description["title"] as? String ?? ""
        let barButtonItem = UIBarButtonItem()
        let image = NavigationIcons.image(description, size: 22, for: barButtonItem) { [weak barButtonItem] image in
            barButtonItem?.image = image
        }

        barButtonItem.primaryAction = UIAction(title: title, image: image) { [unowned self] _ in
            onEvent?("headeritempress", ["side": side, "index": index])
        }

        return barButtonItem
    }
}

extension ScreenController: UISearchBarDelegate {
    func searchBar(_ searchBar: UISearchBar, textDidChange searchText: String) {
        onEvent?("searchchange", ["text": searchText])
    }

    func searchBarSearchButtonClicked(_ searchBar: UISearchBar) {
        searchBar.resignFirstResponder()
        onEvent?("searchsubmit", ["text": searchBar.text ?? ""])
    }

    func searchBarCancelButtonClicked(_ searchBar: UISearchBar) {
        onEvent?("searchcancel", nil)
    }
}
