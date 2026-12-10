import UIKit

/// View behind <Pager>: its <Screen> children side by side in a paging scroll view. JS owns the selected
/// page; a swipe to another is reported (`onPageSelect`), and the position follows the scroll: 1.5 is
/// halfway from the second page to the third.
final class PagerView: UIView, ScreenContainer, UIScrollViewDelegate {
    var onPageSelect: ((Int) -> Void)?
    /// Set while an Animated.event maps the position.
    var onPositionChange: ((Double) -> Void)?

    private let scrollView = UIScrollView()
    private var screens: [ScreenController] = []
    private var selectedIndex = 0
    /// Pages the user swiped to, reported, whose selection JS hasn't sent back yet.
    private var reportedIndices: [Int] = []

    override init(frame: CGRect) {
        super.init(frame: frame)

        scrollView.isPagingEnabled = true
        scrollView.showsHorizontalScrollIndicator = false
        scrollView.alwaysBounceVertical = false
        scrollView.contentInsetAdjustmentBehavior = .never
        scrollView.scrollsToTop = false
        scrollView.delegate = self
        addSubview(scrollView)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()

        screens.forEach(embedInNearestViewController)
    }

    /// Also called when JS reorders pages, so it drops the old position first.
    func insertScreen(_ screen: ScreenController, at index: Int) {
        screens.removeAll { $0 === screen }
        screen.container = self
        screens.insert(screen, at: min(index, screens.count))
        scrollView.addSubview(screen.view)
        embedInNearestViewController(screen)
        setNeedsLayout()
    }

    /// A page gone (a guard hid its tab): back on a page that's still there, without sliding.
    func removeScreen(_ screen: ScreenController) {
        screens.removeAll { $0 === screen }
        screen.willMove(toParent: nil)
        screen.view.removeFromSuperview()
        screen.removeFromParent()
        reportedIndices.removeAll()
        selectedIndex = min(selectedIndex, max(screens.count - 1, 0))
        setNeedsLayout()
    }

    /// From JS. The echo of a page the user swiped to, arriving after another swipe, doesn't move it.
    func select(index: Int) {
        if let echoIndex = reportedIndices.firstIndex(of: index) {
            reportedIndices.removeFirst(echoIndex + 1)
            return
        }

        reportedIndices.removeAll() // JS chose another page: what's left won't come back
        guard index != selectedIndex else { return }

        selectedIndex = index
        updateAccessibility()
        scrollView.setContentOffset(offset(of: index), animated: window != nil)
    }

    /// VoiceOver reads the page showing, not the ones beside it.
    private func updateAccessibility() {
        for (index, screen) in screens.enumerated() {
            screen.view.accessibilityElementsHidden = index != selectedIndex
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()

        scrollView.frame = bounds
        scrollView.contentSize = CGSize(width: bounds.width * CGFloat(screens.count), height: bounds.height)

        for (index, screen) in screens.enumerated() {
            screen.view.frame = CGRect(origin: offset(of: index), size: bounds.size)
        }

        // A rotation or a page added: back on the selected page, unless the user is moving it.
        if !scrollView.isDragging && !scrollView.isDecelerating {
            scrollView.contentOffset = offset(of: selectedIndex)
        }
        updateAccessibility()
    }

    private func offset(of index: Int) -> CGPoint {
        CGPoint(x: bounds.width * CGFloat(index), y: 0)
    }

    private var position: Double {
        bounds.width > 0 ? Double(scrollView.contentOffset.x / bounds.width) : Double(selectedIndex)
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        onPositionChange?(position)
    }

    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) {
        settle()
    }

    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
        if !decelerate { settle() }
    }

    /// Also a scroll VoiceOver makes (three fingers); after a select from JS, it's on that page already.
    func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) {
        settle()
    }

    /// Swiped to another page: JS selects it.
    private func settle() {
        let index = min(max(Int(position.rounded()), 0), max(screens.count - 1, 0))
        guard index != selectedIndex else { return }

        selectedIndex = index
        reportedIndices.append(index)
        updateAccessibility()
        onPageSelect?(index)
    }
}
