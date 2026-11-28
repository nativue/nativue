import MapKit
import UIKit

/// Apple Maps: MapKit, with no key. Clusters with MapKit's own clustering, which joins markers whose views
/// overlap: no radius or minPoints.
final class AppleMapProvider: NSObject, MapProvider, MKMapViewDelegate, UIGestureRecognizerDelegate {
    private static let clusteringIdentifier = "nativue"
    // MapKit's camera sees this much vertically: how its distance from the ground becomes a zoom.
    private static let verticalFieldOfView = 30.0 * .pi / 180
    private static let earthCircumference = 40_075_016.686

    private let mapView = LayoutReportingMapView()
    var view: UIView { mapView }
    let unsupportedProps = ["mapStyle", "clustering.radius", "clustering.minPoints", "attributionPosition"]
    var events: MapEvents!

    private var markersById: [String: MarkerAnnotation] = [:]
    private var overlaysById: [String: MKOverlay & MapOverlay] = [:]
    private var contentImagesByMarkerId: [String: UIImage] = [:]
    private var clusterImagesByCount: [Int: UIImage] = [:]
    private var loadedImagesBySource: [String: UIImage] = [:]
    private var clustering: MapClustering?
    private var initialCamera: MapCameraUpdate?
    private var showsUserLocation = false
    private var followsUserLocation = false
    private var hasReportedReady = false
    private var missingClusterCounts = Set<Int>()
    private weak var selectedMarkerTap: UITapGestureRecognizer?

    override init() {
        super.init()
        mapView.delegate = self
        mapView.register(MKMarkerAnnotationView.self, forAnnotationViewWithReuseIdentifier: "pin")
        mapView.register(MKAnnotationView.self, forAnnotationViewWithReuseIdentifier: "image")
        mapView.register(MKAnnotationView.self, forAnnotationViewWithReuseIdentifier: "cluster")
        mapView.onLayout = { [unowned self] in moveToInitialCamera() }
        addPressRecognizers()
    }

    // MARK: Props

    func setProp(_ key: String, value: Any?) {
        switch key {
        case "initialCamera":
            initialCamera = value as? MapCameraUpdate
            moveToInitialCamera()
        case "mapType":
            mapView.mapType = switch value as? String {
            case "satellite": .satellite
            case "hybrid": .hybrid
            default: .standard
            }
        case "scrollEnabled": mapView.isScrollEnabled = value as? Bool ?? true
        case "zoomEnabled": mapView.isZoomEnabled = value as? Bool ?? true
        case "rotateEnabled": mapView.isRotateEnabled = value as? Bool ?? true
        case "pitchEnabled": mapView.isPitchEnabled = value as? Bool ?? true
        case "showsCompass": mapView.showsCompass = value as? Bool ?? true
        case "showsUserLocation":
            showsUserLocation = value as? Bool ?? false
            updateUserLocation()
        case "followsUserLocation":
            followsUserLocation = value as? Bool ?? false
            updateUserLocation()
        case "clustering":
            let clustering = value as? MapClustering
            let changesViews = (clustering == nil) != (self.clustering == nil)

            self.clustering = clustering
            if changesViews { reAdd(Array(markersById.values)) }
        default:
            break
        }
    }

    private func updateUserLocation() {
        mapView.showsUserLocation = showsUserLocation || followsUserLocation
        mapView.setUserTrackingMode(followsUserLocation ? .follow : .none, animated: true)
    }

    /// Needs the view's size, for the zoom: as soon as it has one.
    private func moveToInitialCamera() {
        guard let initialCamera, mapView.bounds.height > 0 else { return }

        self.initialCamera = nil
        mapView.setCamera(mapKitCamera(initialCamera.applied(to: camera)), animated: false)
    }

    // MARK: Children

    func apply(_ changes: MapChanges) {
        changes.removed.forEach { id in
            remove(id)
            contentImagesByMarkerId[id] = nil
        }
        (changes.added + changes.updated).forEach(add)
    }

    private func add(_ item: MapItem) {
        switch item {
        case .marker(let marker):
            if let annotation = markersById[marker.id], annotation.canMove(to: marker) {
                annotation.marker = marker
                annotation.coordinate = marker.coordinate
                return
            }

            remove(marker.id)
            let annotation = MarkerAnnotation(marker: marker)
            markersById[marker.id] = annotation
            mapView.addAnnotation(annotation)
            if let image = marker.image { load(image) }
        case .polyline(let polyline):
            let overlay = Polyline(coordinates: polyline.coordinates, count: polyline.coordinates.count)
            overlay.item = polyline
            add(overlay, id: polyline.id, zIndex: polyline.zIndex)
        case .polygon(let polygon):
            let overlay = Polygon(coordinates: polygon.coordinates, count: polygon.coordinates.count)
            overlay.item = polygon
            add(overlay, id: polygon.id, zIndex: polygon.zIndex)
        case .circle(let circle):
            let overlay = Circle(center: circle.center, radius: circle.radius)
            overlay.item = circle
            add(overlay, id: circle.id, zIndex: circle.zIndex)
        }
    }

    private func add(_ overlay: MKOverlay & MapOverlay, id: String, zIndex: Double) {
        remove(id)
        overlaysById[id] = overlay

        let index = mapView.overlays.filter { (($0 as? MapOverlay)?.zIndex ?? 0) <= zIndex }.count
        mapView.insertOverlay(overlay, at: index)
    }

    private func remove(_ id: String) {
        if let annotation = markersById.removeValue(forKey: id) { mapView.removeAnnotation(annotation) }
        if let overlay = overlaysById.removeValue(forKey: id) { mapView.removeOverlay(overlay) }
    }

    private func reAdd(_ annotations: [MarkerAnnotation]) {
        mapView.removeAnnotations(annotations)
        mapView.addAnnotations(annotations)
    }

    func setContentImage(_ image: UIImage, forMarker id: String) {
        contentImagesByMarkerId[id] = image
        guard let annotation = markersById[id], let view = mapView.view(for: annotation) else { return }

        configure(view, for: annotation.marker)
    }

    func setClusterImage(_ image: UIImage, forCount count: Int) {
        clusterImagesByCount[count] = image
        mapView.annotations
            .compactMap { $0 as? MKClusterAnnotation }
            .filter { $0.memberAnnotations.count == count }
            .compactMap { mapView.view(for: $0) }
            .forEach { configureCluster($0, count: count) }
    }

    /// Marker images from the app's resources or the network, loaded once each.
    private func load(_ source: String) {
        guard loadedImagesBySource[source] == nil else { return }

        Task { @MainActor in
            guard let image = await MapImages.load(source) else { return }

            loadedImagesBySource[source] = image
            markersById.values
                .filter { $0.marker.image == source }
                .forEach { annotation in
                    if let view = mapView.view(for: annotation) { configure(view, for: annotation.marker) }
                }
        }
    }

    // MARK: Camera

    var camera: MapCamera {
        let camera = mapView.camera

        return MapCamera(
            center: camera.centerCoordinate,
            zoom: zoom(forDistance: camera.centerCoordinateDistance, latitude: camera.centerCoordinate.latitude),
            bearing: camera.heading,
            pitch: camera.pitch
        )
    }

    func animateCamera(to camera: MapCameraUpdate, duration: TimeInterval) {
        let target = mapKitCamera(camera.applied(to: self.camera))

        UIView.animate(withDuration: duration, delay: 0, options: [.curveEaseInOut, .beginFromCurrentState]) {
            self.mapView.camera = target
        }
    }

    /// North up and flat, every coordinate inside the padding.
    func fit(_ coordinates: [CLLocationCoordinate2D], padding: UIEdgeInsets, animated: Bool) {
        let points = coordinates.map(MKMapPoint.init)
        guard let first = points.first else { return }

        let rect = points.reduce(MKMapRect(origin: first, size: MKMapSize())) { rect, point in
            rect.union(MKMapRect(origin: point, size: MKMapSize()))
        }
        let width = max(1, mapView.bounds.width - padding.left - padding.right)
        let height = max(1, mapView.bounds.height - padding.top - padding.bottom)
        // The world is MKMapSize.world wide in map points, and 512 points wide at zoom 0.
        let zoomForWidth = log2(width * MKMapSize.world.width / (max(rect.width, 1) * 512))
        let zoomForHeight = log2(height * MKMapSize.world.height / (max(rect.height, 1) * 512))
        let zoom = min(zoomForWidth, zoomForHeight, 16)
        // Uneven padding moves the center, so the rect sits in the middle of what the padding leaves.
        let pointsPerMapPoint = 512 * pow(2, zoom) / MKMapSize.world.width
        let center = MKMapPoint(
            x: rect.midX - (padding.left - padding.right) / 2 / pointsPerMapPoint,
            y: rect.midY - (padding.top - padding.bottom) / 2 / pointsPerMapPoint
        )
        let target = mapKitCamera(MapCamera(center: center.coordinate, zoom: zoom, bearing: 0, pitch: 0))

        if animated {
            UIView.animate(withDuration: 0.5) { self.mapView.camera = target }
        } else {
            mapView.camera = target
        }
    }

    private func mapKitCamera(_ camera: MapCamera) -> MKMapCamera {
        MKMapCamera(
            lookingAtCenter: camera.center,
            fromDistance: distance(forZoom: camera.zoom, latitude: camera.center.latitude),
            pitch: camera.pitch,
            heading: camera.bearing
        )
    }

    private func distance(forZoom zoom: Double, latitude: Double) -> CLLocationDistance {
        metersPerPoint(zoom: zoom, latitude: latitude) * visibleHeight / (2 * tan(Self.verticalFieldOfView / 2))
    }

    private func zoom(forDistance distance: CLLocationDistance, latitude: Double) -> Double {
        let metersPerPoint = distance * 2 * tan(Self.verticalFieldOfView / 2) / visibleHeight

        return log2(Self.earthCircumference * cos(latitude * .pi / 180) / (512 * metersPerPoint))
    }

    private func metersPerPoint(zoom: Double, latitude: Double) -> Double {
        Self.earthCircumference * cos(latitude * .pi / 180) / (512 * pow(2, zoom))
    }

    private var visibleHeight: Double {
        Double(mapView.bounds.height > 0 ? mapView.bounds.height : UIScreen.main.bounds.height)
    }

    private var region: MapRegion {
        let rect = mapView.visibleMapRect
        let northEast = MKMapPoint(x: rect.maxX, y: rect.minY).coordinate
        let southWest = MKMapPoint(x: rect.minX, y: rect.maxY).coordinate

        return MapRegion(camera: camera, northEast: northEast, southWest: southWest)
    }

    // MARK: Presses

    private func addPressRecognizers() {
        let doubleTap = UITapGestureRecognizer()
        doubleTap.numberOfTapsRequired = 2
        doubleTap.cancelsTouchesInView = false
        doubleTap.delegate = self

        let longPress = UILongPressGestureRecognizer(target: self, action: #selector(longPressed))
        longPress.delegate = self

        let tap = UITapGestureRecognizer(target: self, action: #selector(pressed))
        tap.cancelsTouchesInView = false
        tap.require(toFail: doubleTap)
        tap.require(toFail: longPress)
        tap.delegate = self

        // MapKit calls didSelect only for a marker not selected yet: one showing its callout is pressed here.
        let selectedMarkerTap = UITapGestureRecognizer(target: self, action: #selector(selectedMarkerPressed))
        selectedMarkerTap.cancelsTouchesInView = false
        selectedMarkerTap.delegate = self

        [doubleTap, tap, longPress, selectedMarkerTap].forEach(mapView.addGestureRecognizer)
        self.selectedMarkerTap = selectedMarkerTap
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    // A press on a marker or the user's dot is theirs, not the map's; a selected marker's is selectedMarkerTap's.
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        let annotation = annotationView(touched: touch)?.annotation

        if gestureRecognizer === selectedMarkerTap {
            return annotation is MarkerAnnotation && mapView.selectedAnnotations.contains { $0 === annotation }
        }

        return annotation == nil
    }

    private func annotationView(touched touch: UITouch) -> MKAnnotationView? {
        sequence(first: touch.view, next: { $0?.superview }).lazy.compactMap { $0 as? MKAnnotationView }.first
    }

    @objc private func selectedMarkerPressed(_ recognizer: UITapGestureRecognizer) {
        guard let annotation = mapView.selectedAnnotations.first(where: { $0 is MarkerAnnotation }) as? MarkerAnnotation else { return }

        events.markerPress(id: annotation.marker.id)
    }

    @objc private func pressed(_ recognizer: UITapGestureRecognizer) {
        events.press(at: coordinate(of: recognizer))
    }

    @objc private func longPressed(_ recognizer: UILongPressGestureRecognizer) {
        guard recognizer.state == .began else { return }

        events.longPress(at: coordinate(of: recognizer))
    }

    private func coordinate(of recognizer: UIGestureRecognizer) -> CLLocationCoordinate2D {
        mapView.convert(recognizer.location(in: mapView), toCoordinateFrom: mapView)
    }

    // MARK: MKMapViewDelegate

    func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
        if let cluster = annotation as? MKClusterAnnotation {
            let view = mapView.dequeueReusableAnnotationView(withIdentifier: "cluster", for: cluster)
            configureCluster(view, count: cluster.memberAnnotations.count)
            return view
        }

        guard let annotation = annotation as? MarkerAnnotation else { return nil }

        let marker = annotation.marker
        let usesPin = !marker.hasContent && marker.image == nil
        let view = mapView.dequeueReusableAnnotationView(withIdentifier: usesPin ? "pin" : "image", for: annotation)
        configure(view, for: marker)

        return view
    }

    private func configure(_ view: MKAnnotationView, for marker: MapMarker) {
        view.clusteringIdentifier = clustering != nil && marker.cluster ? Self.clusteringIdentifier : nil
        view.canShowCallout = marker.title != nil
        view.displayPriority = .required
        if #available(iOS 14.0, *) { view.zPriority = MKAnnotationViewZPriority(rawValue: Float(marker.zIndex)) }

        if let pin = view as? MKMarkerAnnotationView {
            pin.markerTintColor = marker.color
            return
        }

        let image = marker.hasContent ? contentImagesByMarkerId[marker.id] : marker.image.flatMap { loadedImagesBySource[$0] }
        view.image = image
        let size = image?.size ?? .zero
        view.centerOffset = CGPoint(x: (0.5 - marker.anchor.x) * size.width, y: (0.5 - marker.anchor.y) * size.height)
    }

    private func configureCluster(_ view: MKAnnotationView, count: Int) {
        view.displayPriority = .required
        view.canShowCallout = false
        view.centerOffset = .zero

        if let image = clusterImagesByCount[count] {
            view.image = image
            return
        }

        view.image = (clustering ?? MapClustering([:])!).image(forCount: count)
        requestClusterImage(forCount: count)
    }

    /// Counts asked for together, once each.
    private func requestClusterImage(forCount count: Int) {
        guard missingClusterCounts.insert(count).inserted else { return }

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }

            let counts = missingClusterCounts.filter { self.clusterImagesByCount[$0] == nil }
            if !counts.isEmpty { events.clusterImagesNeeded(forCounts: counts.sorted()) }
        }
    }

    func mapView(_ mapView: MKMapView, didSelect view: MKAnnotationView) {
        if let cluster = view.annotation as? MKClusterAnnotation {
            mapView.deselectAnnotation(cluster, animated: false)
            let ids = cluster.memberAnnotations.compactMap { ($0 as? MarkerAnnotation)?.marker.id }
            events.clusterPress(markerIds: ids, coordinate: cluster.coordinate)
            return
        }

        guard let annotation = view.annotation as? MarkerAnnotation else { return }

        events.markerPress(id: annotation.marker.id)
        // Without a callout to show, it's let go: the next press selects it again.
        if annotation.marker.title == nil { mapView.deselectAnnotation(annotation, animated: false) }
    }

    func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
        switch overlay {
        case let polyline as Polyline:
            let renderer = MKPolylineRenderer(polyline: polyline)
            renderer.strokeColor = polyline.item.strokeColor ?? .systemBlue
            renderer.lineWidth = polyline.item.strokeWidth
            return renderer
        case let polygon as Polygon:
            let renderer = MKPolygonRenderer(polygon: polygon)
            renderer.fillColor = polygon.item.fillColor
            renderer.strokeColor = polygon.item.strokeColor
            renderer.lineWidth = polygon.item.strokeWidth
            return renderer
        case let circle as Circle:
            let renderer = MKCircleRenderer(circle: circle)
            renderer.fillColor = circle.item.fillColor
            renderer.strokeColor = circle.item.strokeColor
            renderer.lineWidth = circle.item.strokeWidth
            return renderer
        default:
            return MKOverlayRenderer(overlay: overlay)
        }
    }

    func mapViewDidFinishRenderingMap(_ mapView: MKMapView, fullyRendered: Bool) {
        guard !hasReportedReady else { return }

        hasReportedReady = true
        events.ready()
    }

    func mapViewDidChangeVisibleRegion(_ mapView: MKMapView) {
        events.regionChange(region, isComplete: false)
    }

    func mapView(_ mapView: MKMapView, regionDidChangeAnimated animated: Bool) {
        events.regionChange(region, isComplete: true)
    }

    func mapView(_ mapView: MKMapView, didUpdate userLocation: MKUserLocation) {
        guard let location = userLocation.location else { return }

        events.userLocationChange(location, heading: userLocation.heading?.trueHeading)
    }
}

private final class LayoutReportingMapView: MKMapView {
    var onLayout: () -> Void = {}

    override func layoutSubviews() {
        super.layoutSubviews()
        onLayout()
    }
}

private final class MarkerAnnotation: NSObject, MKAnnotation {
    var marker: MapMarker
    @objc dynamic var coordinate: CLLocationCoordinate2D

    init(marker: MapMarker) {
        self.marker = marker
        coordinate = marker.coordinate
    }

    var title: String? { marker.title }
    var subtitle: String? { marker.subtitle }

    /// Only its coordinate changed: it moves, with no new view.
    func canMove(to other: MapMarker) -> Bool {
        marker.title == other.title && marker.subtitle == other.subtitle && marker.color == other.color
            && marker.image == other.image && marker.hasContent == other.hasContent && marker.anchor == other.anchor
            && marker.cluster == other.cluster && marker.zIndex == other.zIndex
    }
}

private protocol MapOverlay: AnyObject {
    var zIndex: Double { get }
}

private final class Polyline: MKPolyline, MapOverlay {
    var item: MapPolyline!
    var zIndex: Double { item.zIndex }
}

private final class Polygon: MKPolygon, MapOverlay {
    var item: MapPolygon!
    var zIndex: Double { item.zIndex }
}

private final class Circle: MKCircle, MapOverlay {
    var item: MapCircle!
    var zIndex: Double { item.zIndex }
}
