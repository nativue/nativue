import UIKit
import yoga

/// Pads its content by the safe area insets (status bar, notch, home indicator) of its `edges`: padding
/// set in its style is replaced by the insets.
final class SafeAreaView: UIView {
    static let allEdges: Set<String> = ["top", "right", "bottom", "left"]

    var onSafeAreaInsetsChange: (() -> Void)?
    var edges = allEdges

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        onSafeAreaInsetsChange?()
    }
}

extension NativeNode {
    /// Returns whether the padding changed, so callers only re-layout when needed
    /// (the new layout can move the view, which fires another insets change).
    func applySafeAreaPadding() -> Bool {
        let insets = view.safeAreaInsets
        let edges = (view as? SafeAreaView)?.edges ?? SafeAreaView.allEdges
        let paddingByEdge: [(String, YGEdge, CGFloat)] = [
            ("top", .top, insets.top),
            ("left", .left, insets.left),
            ("bottom", .bottom, insets.bottom),
            ("right", .right, insets.right),
        ]

        var changed = false

        for (name, edge, inset) in paddingByEdge {
            let padding = Float(edges.contains(name) ? inset : 0)
            guard YGNodeStyleGetPadding(yogaNode, edge).value != padding else { continue }

            YGNodeStyleSetPadding(yogaNode, edge, padding)
            changed = true
        }

        return changed
    }
}

extension UIEdgeInsets {
    /// As JS reads them: useSafeAreaInsets().
    var dictionary: [String: CGFloat] {
        ["top": top, "right": right, "bottom": bottom, "left": left]
    }
}
