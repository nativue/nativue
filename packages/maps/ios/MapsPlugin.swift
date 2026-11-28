import CoreLocation
import Nativue
import UIKit

/// <MapView> (src/index.ts): a NativueMap view that holds the provider's map, and the marker contents drawn
/// into images under it. The provider comes from maps({ provider }) in nativue.config.ts, through Info.plist.
public final class MapsPlugin: NativuePlugin {
    private let mapsById = NSMapTable<NSNumber, MapContainerView>.strongToWeakObjects()

    public init() {}

    public func register(in registry: PluginRegistry) {
        registry.addView("NativueMap") { [mapsById] sendEvent in
            MapContainerView(sendEvent: sendEvent) { mapId, map in mapsById.setObject(map, forKey: NSNumber(value: mapId)) }
        }

        registry.addView("NativueMapMarkerContent") { _ in MarkerContentView() }

        registry.addAsyncFunction("maps.animateCamera") { [unowned self] arguments in
            let camera = MapCameraUpdate(arguments[1])
            let duration = (arguments[2] as? Double ?? 500) / 1000

            try await MainActor.run { try self.map(arguments[0]).provider.animateCamera(to: camera, duration: duration) }
            return nil
        }

        registry.addAsyncFunction("maps.fitToCoordinates") { [unowned self] arguments in
            let padding = arguments[2] as? [String: Double] ?? [:]
            let insets = UIEdgeInsets(
                top: padding["top"] ?? 0, left: padding["left"] ?? 0,
                bottom: padding["bottom"] ?? 0, right: padding["right"] ?? 0
            )

            let animated = arguments[3] as? Bool ?? true

            try await MainActor.run { try self.map(arguments[0]).provider.fit(coordinates(arguments[1]), padding: insets, animated: animated) }
            return nil
        }

        // The map left the screen: what <MapView> unmounting tells native, so a provider can let go of it now.
        registry.addFunction("maps.release") { [mapsById] arguments in
            DispatchQueue.main.async { mapsById.removeObject(forKey: NSNumber(value: arguments[0] as? Int ?? 0)) }
            return nil
        }

        registry.addFunction("maps.releaseAll") { [mapsById] _ in
            DispatchQueue.main.async { mapsById.removeAllObjects() }
            return nil
        }

        registry.addFunction("maps.hasLocationPermission") { _ in
            [.authorizedWhenInUse, .authorizedAlways].contains(CLLocationManager().authorizationStatus)
        }

        registry.addAsyncFunction("maps.getCamera") { [unowned self] arguments in
            try await MainActor.run { try self.map(arguments[0]).provider.camera.dictionary }
        }
    }

    @MainActor private func map(_ mapId: Any) throws -> MapContainerView {
        guard let map = mapsById.object(forKey: NSNumber(value: mapId as? Int ?? 0)) else {
            throw PluginError(code: "ERR_UNAVAILABLE", message: "The map is no longer on screen")
        }

        return map
    }
}

final class MapContainerView: UIView, PluginView {
    let provider: MapProvider
    private let providerName: String
    private let isProviderMissing: Bool
    private let register: (_ mapId: Int, _ map: MapContainerView) -> Void
    private let sendEvent: PluginRegistry.SendEvent
    private var hasClusterContent = false

    init(sendEvent: @escaping PluginRegistry.SendEvent, register: @escaping (Int, MapContainerView) -> Void) {
        providerName = Bundle.main.infoDictionary?["NativueMapsProvider"] as? String ?? "apple"
        // A package that isn't a map provider draws with Apple Maps, and JavaScript says so.
        let make = MapProviders.makersByName[providerName]

        isProviderMissing = make == nil
        provider = (make ?? AppleMapProvider.init)()
        self.register = register
        self.sendEvent = sendEvent
        super.init(frame: .zero)

        // The contents under the map are drawn, never seen.
        clipsToBounds = true
        provider.events = MapEvents(send: sendEvent) { [weak self] counts in
            guard let self, hasClusterContent else { return }

            sendEvent("clustercounts", ["counts": counts])
        }
        provider.view.frame = bounds
        provider.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(provider.view)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    func setProp(_ key: String, value: Any?) {
        switch key {
        case "mapId":
            register(value as? Int ?? 0, self)
            sendEvent("registered", [
                "provider": isProviderMissing ? "apple" : providerName,
                "unsupported": provider.unsupportedProps,
                "missingProvider": isProviderMissing ? providerName as Any : NSNull(),
            ])
        case "changes":
            if let changes = MapChanges(value) { provider.apply(changes) }
        case "clustering":
            provider.setProp(key, value: MapClustering(value))
        case "initialCamera":
            provider.setProp(key, value: MapCameraUpdate(value))
        case "hasClusterContent":
            hasClusterContent = value as? Bool ?? false
        default:
            provider.setProp(key, value: value is NSNull ? nil : value)
        }
    }

    // Nativue inserts the contents above what's there: the map stays on top.
    override func didAddSubview(_ subview: UIView) {
        super.didAddSubview(subview)
        if subview !== provider.view { bringSubviewToFront(provider.view) }
    }

    func contentDrawn(_ content: MarkerContentView, image: UIImage) {
        if let markerId = content.markerId { provider.setContentImage(image, forMarker: markerId) }
        if let count = content.clusterCount { provider.setClusterImage(image, forCount: count) }
    }
}

/// A marker's or cluster's Vue content: drawn into an image once its views settle, again when they render.
final class MarkerContentView: UIView, PluginView {
    private(set) var markerId: String?
    private(set) var clusterCount: Int?
    private var isDrawScheduled = false

    init() {
        super.init(frame: .zero)
        accessibilityElementsHidden = true
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    func setProp(_ key: String, value: Any?) {
        switch key {
        case "markerId": markerId = value as? String
        case "clusterCount": clusterCount = value as? Int
        default: break
        }
        scheduleDraw()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        scheduleDraw()
    }

    // After the batch of changes it came with is laid out.
    private func scheduleDraw() {
        guard !isDrawScheduled else { return }

        isDrawScheduled = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }

            isDrawScheduled = false
            draw()
        }
    }

    private func draw() {
        guard let map = superview as? MapContainerView, bounds.width > 0, bounds.height > 0 else { return }

        layoutIfNeeded()
        let format = UIGraphicsImageRendererFormat()
        format.opaque = false
        let image = UIGraphicsImageRenderer(bounds: bounds, format: format).image { context in
            layer.render(in: context.cgContext)
        }
        map.contentDrawn(self, image: image)
    }
}
