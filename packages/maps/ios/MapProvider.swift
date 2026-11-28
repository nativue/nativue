import CoreLocation
import Nativue
import UIKit

/// What draws <MapView>: Apple Maps here; other packages register theirs (MapProviders.register). Called on
/// the main thread. Coordinates are WGS 84; zoom is 0 for the whole world in 512 points, each level doubling it.
public protocol MapProvider: AnyObject {
    /// Fills <MapView>.
    var view: UIView { get }
    /// <MapView>'s props this provider can't do, e.g. "mapType" or "clustering.radius": warned about in development.
    var unsupportedProps: [String] { get }
    /// Set before any other call: what the provider reports to JavaScript.
    var events: MapEvents! { get set }

    /// <MapView>'s other props, set when they change:
    /// - initialCamera: MapCameraUpdate, once, before the map shows
    /// - mapStyle: String? (a style URL), mapType: String? ("standard", "satellite", "hybrid")
    /// - scrollEnabled, zoomEnabled, rotateEnabled, pitchEnabled, showsCompass, showsUserLocation,
    ///   followsUserLocation: Bool
    /// - clustering: MapClustering? (nil: markers aren't clustered)
    /// - attributionPosition: String? ("topLeft", "topRight", "bottomLeft", "bottomRight")
    func setProp(_ key: String, value: Any?)
    /// The markers, lines, polygons and circles added, changed or removed since the last call.
    func apply(_ changes: MapChanges)
    /// A marker's Vue content, drawn: shown in place of its pin, anchored by its `anchor`. May arrive before the marker.
    func setContentImage(_ image: UIImage, forMarker id: String)
    /// The #cluster slot drawn for clusters of `count` markers, in place of the default circle, anchored at its center.
    func setClusterImage(_ image: UIImage, forCount count: Int)
    func animateCamera(to camera: MapCameraUpdate, duration: TimeInterval)
    func fit(_ coordinates: [CLLocationCoordinate2D], padding: UIEdgeInsets, animated: Bool)
    var camera: MapCamera { get }
}

public enum MapProviders {
    public typealias Make = () -> MapProvider

    static var makersByName: [String: Make] = ["apple": AppleMapProvider.init]

    /// From a provider package's plugin, under the package's name: maps({ provider: { ios: name } }) picks it.
    public static func register(_ name: String, _ make: @escaping Make) {
        makersByName[name] = make
    }
}

/// Reports to JavaScript, from the main thread.
public final class MapEvents {
    let send: (_ eventName: String, _ payload: [String: Any]) -> Void
    /// Counts of the clusters showing that have no image from the #cluster slot.
    let needsClusterImages: (_ counts: [Int]) -> Void

    init(send: @escaping (String, [String: Any]) -> Void, needsClusterImages: @escaping ([Int]) -> Void) {
        self.send = send
        self.needsClusterImages = needsClusterImages
    }

    /// Once, when the map has drawn its first frame.
    public func ready() {
        send("mapready", [:])
    }

    public func press(at coordinate: CLLocationCoordinate2D) {
        send("mappress", ["coordinate": coordinate.dictionary])
    }

    public func longPress(at coordinate: CLLocationCoordinate2D) {
        send("maplongpress", ["coordinate": coordinate.dictionary])
    }

    public func markerPress(id: String) {
        send("markerpress", ["id": id])
    }

    /// <MapView> zooms in until it splits, unless the app's onClusterPress prevents it.
    public func clusterPress(markerIds: [String], coordinate: CLLocationCoordinate2D) {
        send("clusterpress", ["markerIds": markerIds, "coordinate": coordinate.dictionary])
    }

    /// While the camera moves, then once more, isComplete, when it stops.
    public func regionChange(_ region: MapRegion, isComplete: Bool) {
        send(isComplete ? "regionchangecomplete" : "regionchange", ["region": region.dictionary])
    }

    public func userLocationChange(_ location: CLLocation, heading: CLLocationDirection?) {
        send("userlocationchange", [
            "coordinate": location.coordinate.dictionary,
            "accuracy": location.horizontalAccuracy,
            "heading": heading.map { $0 as Any } ?? NSNull(),
        ])
    }

    /// The provider asks for images of these cluster sizes; setClusterImage gets them if the app draws clusters.
    public func clusterImagesNeeded(forCounts counts: [Int]) {
        needsClusterImages(counts)
    }
}

public struct MapCamera {
    public var center: CLLocationCoordinate2D
    public var zoom: Double
    public var bearing: Double
    public var pitch: Double

    public init(center: CLLocationCoordinate2D, zoom: Double, bearing: Double, pitch: Double) {
        self.center = center
        self.zoom = zoom
        self.bearing = bearing
        self.pitch = pitch
    }

    var dictionary: [String: Any] {
        ["center": center.dictionary, "zoom": zoom, "bearing": bearing, "pitch": pitch]
    }
}

/// Where to move the camera: nil fields keep their current value.
public struct MapCameraUpdate {
    public var center: CLLocationCoordinate2D?
    public var zoom: Double?
    public var bearing: Double?
    public var pitch: Double?

    init(_ value: Any?) {
        let camera = value as? [String: Any] ?? [:]

        center = coordinate(camera["center"])
        zoom = camera["zoom"] as? Double
        bearing = camera["bearing"] as? Double
        pitch = camera["pitch"] as? Double
    }

    /// The camera after this update, from `current`.
    public func applied(to current: MapCamera) -> MapCamera {
        MapCamera(
            center: center ?? current.center,
            zoom: zoom ?? current.zoom,
            bearing: bearing ?? current.bearing,
            pitch: pitch ?? current.pitch
        )
    }
}

public struct MapRegion {
    public var camera: MapCamera
    public var northEast: CLLocationCoordinate2D
    public var southWest: CLLocationCoordinate2D

    public init(camera: MapCamera, northEast: CLLocationCoordinate2D, southWest: CLLocationCoordinate2D) {
        self.camera = camera
        self.northEast = northEast
        self.southWest = southWest
    }

    var dictionary: [String: Any] {
        camera.dictionary.merging(
            ["bounds": ["northEast": northEast.dictionary, "southWest": southWest.dictionary]]
        ) { current, _ in current }
    }
}

public struct MapClustering {
    /// Points.
    public let radius: Double
    public let minPoints: Int
    public let color: UIColor
    public let textColor: UIColor
    /// The default circle's diameter, in points.
    public let size: Double

    init?(_ value: Any?) {
        guard let options = value as? [String: Any] else { return nil }

        radius = options["radius"] as? Double ?? 50
        minPoints = options["minPoints"] as? Int ?? 2
        color = (options["color"]).flatMap { UIColor(rgba: $0) } ?? .systemTeal
        textColor = (options["textColor"]).flatMap { UIColor(rgba: $0) } ?? .white
        size = options["size"] as? Double ?? 40
    }

    /// The default cluster: a circle with the count.
    public func image(forCount count: Int) -> UIImage {
        let size = CGSize(width: size, height: size)

        return UIGraphicsImageRenderer(size: size).image { _ in
            let circle = CGRect(origin: .zero, size: size)
            color.setFill()
            UIBezierPath(ovalIn: circle.insetBy(dx: 1, dy: 1)).fill()

            let text = NSAttributedString(string: "\(count)", attributes: [
                .font: UIFont.systemFont(ofSize: size.height * 0.38, weight: .semibold),
                .foregroundColor: textColor,
            ])
            let textSize = text.size()
            text.draw(at: CGPoint(x: (size.width - textSize.width) / 2, y: (size.height - textSize.height) / 2))
        }
    }
}

public struct MapMarker {
    public let id: String
    public let coordinate: CLLocationCoordinate2D
    public let title: String?
    public let subtitle: String?
    /// The default pin's.
    public let color: UIColor?
    /// A file in the app's resources, without its extension, or an http(s) URL: MapImages.load.
    public let image: String?
    /// Its image comes from setContentImage.
    public let hasContent: Bool
    /// The point of its image on the coordinate, as fractions of its width and height.
    public let anchor: CGPoint
    /// It may go into a cluster, when clustering is on.
    public let cluster: Bool
    public let zIndex: Double
}

public struct MapPolyline {
    public let id: String
    public let coordinates: [CLLocationCoordinate2D]
    public let strokeColor: UIColor?
    public let strokeWidth: Double
    public let zIndex: Double
}

public struct MapPolygon {
    public let id: String
    public let coordinates: [CLLocationCoordinate2D]
    public let fillColor: UIColor?
    public let strokeColor: UIColor?
    public let strokeWidth: Double
    public let zIndex: Double
}

public struct MapCircle {
    public let id: String
    public let center: CLLocationCoordinate2D
    /// Meters.
    public let radius: Double
    public let fillColor: UIColor?
    public let strokeColor: UIColor?
    public let strokeWidth: Double
    public let zIndex: Double
}

public enum MapItem {
    case marker(MapMarker)
    case polyline(MapPolyline)
    case polygon(MapPolygon)
    case circle(MapCircle)

    public var id: String {
        switch self {
        case .marker(let marker): marker.id
        case .polyline(let polyline): polyline.id
        case .polygon(let polygon): polygon.id
        case .circle(let circle): circle.id
        }
    }

    /// From src/children.ts's MapItem.
    init?(_ value: Any) {
        guard let item = value as? [String: Any], let id = item["id"] as? String else { return nil }

        let zIndex = item["zIndex"] as? Double ?? 0
        let strokeColor = item["strokeColor"].flatMap { UIColor(rgba: $0 as Any) }
        let fillColor = item["fillColor"].flatMap { UIColor(rgba: $0 as Any) }
        let strokeWidth = item["strokeWidth"] as? Double ?? 2

        switch item["kind"] as? String {
        case "marker":
            guard let coordinate = coordinate(item["coordinate"]) else { return nil }
            let anchor = item["anchor"] as? [String: Any]

            self = .marker(MapMarker(
                id: id,
                coordinate: coordinate,
                title: item["title"] as? String,
                subtitle: item["subtitle"] as? String,
                color: item["color"].flatMap { UIColor(rgba: $0 as Any) },
                image: item["image"] as? String,
                hasContent: item["hasContent"] as? Bool ?? false,
                anchor: CGPoint(x: anchor?["x"] as? Double ?? 0.5, y: anchor?["y"] as? Double ?? 1),
                cluster: item["cluster"] as? Bool ?? true,
                zIndex: zIndex
            ))
        case "polyline":
            self = .polyline(MapPolyline(
                id: id, coordinates: coordinates(item["coordinates"]), strokeColor: strokeColor,
                strokeWidth: strokeWidth, zIndex: zIndex
            ))
        case "polygon":
            self = .polygon(MapPolygon(
                id: id, coordinates: coordinates(item["coordinates"]), fillColor: fillColor,
                strokeColor: strokeColor, strokeWidth: strokeWidth, zIndex: zIndex
            ))
        case "circle":
            guard let center = coordinate(item["center"]) else { return nil }

            self = .circle(MapCircle(
                id: id, center: center, radius: item["radius"] as? Double ?? 0, fillColor: fillColor,
                strokeColor: strokeColor, strokeWidth: strokeWidth, zIndex: zIndex
            ))
        default:
            return nil
        }
    }
}

public struct MapChanges {
    public let added: [MapItem]
    public let updated: [MapItem]
    public let removed: [String]

    init?(_ value: Any?) {
        guard let changes = value as? [String: Any] else { return nil }

        added = (changes["added"] as? [Any] ?? []).compactMap(MapItem.init)
        updated = (changes["updated"] as? [Any] ?? []).compactMap(MapItem.init)
        removed = changes["removed"] as? [String] ?? []
    }
}

public enum MapImages {
    /// A marker's `image`: an http(s) or data: URL, or a file in the app's resources, without its extension.
    public static func load(_ source: String) async -> UIImage? {
        if source.contains(":") { return await loadImage(source) }

        return UIImage(named: source)
    }
}

extension CLLocationCoordinate2D {
    var dictionary: [String: Any] {
        ["latitude": latitude, "longitude": longitude]
    }
}

func coordinate(_ value: Any?) -> CLLocationCoordinate2D? {
    guard let coordinate = value as? [String: Any],
          let latitude = coordinate["latitude"] as? Double,
          let longitude = coordinate["longitude"] as? Double else { return nil }

    return CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
}

func coordinates(_ value: Any?) -> [CLLocationCoordinate2D] {
    (value as? [Any] ?? []).compactMap(coordinate)
}
