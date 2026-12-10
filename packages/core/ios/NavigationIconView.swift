import UIKit

/// View behind <NavigationIcon>: an icon as the native bars take it (`systemImage`, `image` or `drawnIcon`),
/// for the bars and drawers drawn in Vue.
final class NavigationIconView: UIImageView {
    var icon: [String: Any] = [:] {
        didSet { update() }
    }

    var size: CGFloat = 24 {
        didSet { update() }
    }

    override init(frame: CGRect) {
        super.init(frame: frame)

        contentMode = .scaleAspectFit
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    private func update() {
        image = NavigationIcons.image(icon, size: size, for: self) { [weak self] image in self?.image = image }
    }
}
