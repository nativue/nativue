import Nativue
import UIKit

/// <SystemIcon> (src/index.ts) on iOS: an SF Symbol. Tab bar and header icons need nothing: systemIcon()
/// gives them the symbol's name, which nativue shows itself.
public final class SymbolsPlugin: NativuePlugin {
    public init() {}

    public func register(in registry: PluginRegistry) {
        registry.addView("SystemIcon") { sendEvent in SystemIconView(sendEvent: sendEvent) }
    }
}

final class SystemIconView: UIImageView, PluginView {
    private static let weights: [String: UIImage.SymbolWeight] = [
        "ultralight": .ultraLight, "thin": .thin, "light": .light, "regular": .regular, "medium": .medium,
        "semibold": .semibold, "bold": .bold, "heavy": .heavy, "black": .black,
    ]

    private let sendEvent: PluginRegistry.SendEvent
    private var name: String?
    private var size: CGFloat = 24
    private var weight: UIImage.SymbolWeight = .regular

    init(sendEvent: @escaping PluginRegistry.SendEvent) {
        self.sendEvent = sendEvent
        super.init(frame: .zero)
        // Some symbols are larger than their point size: scaled to fit the box, as Android draws them.
        contentMode = .scaleAspectFit
        tintColor = .label
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    func setProp(_ key: String, value: Any?) {
        switch key {
        case "name": name = value as? String
        case "size": size = (value as? NSNumber).map { CGFloat($0.doubleValue) } ?? 24
        case "weight": weight = Self.weights[value as? String ?? ""] ?? .regular
        case "color": tintColor = UIColor(rgba: value as Any) ?? .label
        default: return
        }
        updateImage()
        if key == "name", let name, image == nil { sendEvent("missingsymbol", name) }
    }

    private func updateImage() {
        let configuration = UIImage.SymbolConfiguration(pointSize: size, weight: weight)

        image = name.flatMap { UIImage(systemName: $0, withConfiguration: configuration) }
    }
}
