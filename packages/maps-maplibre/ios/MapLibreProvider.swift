import CoreLocation
import MapLibre
import NativueMaps
import UIKit

/// MapLibre Native: vector maps from any style. Markers are symbols in GeoJSON sources, clustered by the
/// source itself; lines, polygons and circles are a source and layers each.
final class MapLibreProvider: NSObject, MapProvider, MLNMapViewDelegate, UIGestureRecognizerDelegate {
    private static let defaultStyle = "https://tiles.openfreemap.org/styles/liberty"
    private static let clusteredSource = "nativue-markers"
    private static let freeSource = "nativue-markers-free"
    private static let clusterLayer = "nativue-clusters"
    private static let clusteredMarkerLayer = "nativue-clustered-markers"
    private static let freeMarkerLayer = "nativue-free-markers"
    private static let defaultPinColor = UIColor(red: 0.063, green: 0.702, blue: 0.608, alpha: 1)

    private let mapView: LayoutReportingMapView
    var view: UIView { mapView }
    let unsupportedProps = ["mapType"]
    var events: MapEvents!

    private var markersById: [String: MapMarker] = [:]
    private var shapesById: [String: MapItem] = [:]
    private var contentImagesByMarkerId: [String: UIImage] = [:]
    private var loadedImagesBySource: [String: UIImage] = [:]
    private var loadingImageSources = Set<String>()
    private var clusterImagesByCount: [Int: UIImage] = [:]
    private var requestedClusterCounts = Set<Int>()
    private var pendingClusterCounts = Set<Int>()
    private var clustering: MapClustering?
    private var initialCamera: MapCameraUpdate?
    private var showsUserLocation = false
    private var followsUserLocation = false
    private var hasReportedReady = false
    private var selectedMarkerId: String?
    private static let labelSize = 12.0

    override init() {
        mapView = LayoutReportingMapView(frame: .zero, styleURL: Self.styleURL(nil))
        super.init()
        mapView.delegate = self
        mapView.onLayout = { [unowned self] in moveToInitialCamera() }
        mapView.logoView.isHidden = false
        addPressRecognizers()
    }

    /// A style's URL, resource://<file> for one in the app's bundle, or maps' default from nativue.config.ts.
    private static func styleURL(_ style: String?) -> URL? {
        let style = style ?? Bundle.main.infoDictionary?["NativueMapLibreStyle"] as? String ?? defaultStyle
        let resourcePrefix = "resource://"

        if style.hasPrefix(resourcePrefix) {
            return Bundle.main.url(forResource: String(style.dropFirst(resourcePrefix.count)), withExtension: nil)
        }

        return URL(string: style)
    }

    // MARK: Props

    func setProp(_ key: String, value: Any?) {
        switch key {
        case "initialCamera":
            initialCamera = value as? MapCameraUpdate
            moveToInitialCamera()
        case "mapStyle":
            // Setting it, even to the same URL, loads the style again.
            let url = Self.styleURL(value as? String)
            if url != mapView.styleURL { mapView.styleURL = url }
        case "scrollEnabled": mapView.isScrollEnabled = value as? Bool ?? true
        case "zoomEnabled": mapView.isZoomEnabled = value as? Bool ?? true
        case "rotateEnabled": mapView.isRotateEnabled = value as? Bool ?? true
        case "pitchEnabled": mapView.isPitchEnabled = value as? Bool ?? true
        case "showsCompass": mapView.compassView.compassVisibility = value as? Bool ?? true ? .adaptive : .hidden
        case "showsUserLocation":
            showsUserLocation = value as? Bool ?? false
            updateUserLocation()
        case "followsUserLocation":
            followsUserLocation = value as? Bool ?? false
            updateUserLocation()
        case "clustering":
            clustering = value as? MapClustering
            if let style = mapView.style {
                removeDefaultClusterImages(from: style)
                installMarkerLayers(in: style)
            }
        case "attributionPosition":
            let position = ornamentPosition(value as? String)
            mapView.attributionButtonPosition = position
            mapView.logoViewPosition = position
        default:
            break
        }
    }

    private func ornamentPosition(_ name: String?) -> MLNOrnamentPosition {
        switch name {
        case "topLeft": .topLeft
        case "topRight": .topRight
        case "bottomRight": .bottomRight
        default: .bottomLeft
        }
    }

    /// Only with the permission the app asked for: MapLibre would ask for it itself, or throw without the
    /// Info.plist texts.
    private func updateUserLocation() {
        let status = CLLocationManager().authorizationStatus
        let isAllowed = status == .authorizedWhenInUse || status == .authorizedAlways

        mapView.showsUserLocation = isAllowed && (showsUserLocation || followsUserLocation)
        mapView.userTrackingMode = isAllowed && followsUserLocation ? .follow : .none
    }

    // MARK: Children

    func apply(_ changes: MapChanges) {
        changes.removed.forEach { id in
            markersById[id] = nil
            shapesById[id] = nil
            contentImagesByMarkerId[id] = nil
        }

        var hasShapeChanges = !changes.removed.isEmpty
        for item in changes.added + changes.updated {
            switch item {
            case .marker(let marker):
                markersById[marker.id] = marker
                if let image = marker.image { load(image) }
            default:
                shapesById[item.id] = item
                hasShapeChanges = true
            }
        }

        guard let style = mapView.style else { return }

        updateMarkers(in: style)
        if hasShapeChanges { installShapes(in: style) }
    }

    func setContentImage(_ image: UIImage, forMarker id: String) {
        contentImagesByMarkerId[id] = image
        guard let style = mapView.style, let marker = markersById[id] else { return }

        style.setImage(anchored(image, at: marker.anchor), forName: imageName(for: marker))
        updateMarkers(in: style)
    }

    func setClusterImage(_ image: UIImage, forCount count: Int) {
        clusterImagesByCount[count] = image
        mapView.style?.setImage(image, forName: "nativue-cluster-\(count)")
    }

    private func load(_ source: String) {
        guard loadedImagesBySource[source] == nil, loadingImageSources.insert(source).inserted else { return }

        Task { @MainActor in
            let image = await MapImages.load(source)

            loadingImageSources.remove(source)
            guard let image else { return }

            loadedImagesBySource[source] = image
            if let style = mapView.style { updateMarkers(in: style) }
        }
    }

    // MARK: Style

    /// A new style drops what nativue added: everything is added again.
    func mapView(_ mapView: MLNMapView, didFinishLoading style: MLNStyle) {
        installShapes(in: style)
        installMarkerLayers(in: style)
        moveToInitialCamera()
    }

    private func installMarkerLayers(in style: MLNStyle) {
        [Self.clusterLayer, Self.clusteredMarkerLayer, Self.freeMarkerLayer].compactMap(style.layer(withIdentifier:)).forEach(style.removeLayer)
        [Self.clusteredSource, Self.freeSource].compactMap(style.source(withIdentifier:)).forEach(style.removeSource)

        var options: [MLNShapeSourceOption: Any] = [:]
        if let clustering {
            options[.clustered] = true
            options[.clusterRadius] = clustering.radius
            options[.clusterMinPoints] = clustering.minPoints
        }

        let clusteredSource = MLNShapeSource(identifier: Self.clusteredSource, shape: nil, options: options)
        let freeSource = MLNShapeSource(identifier: Self.freeSource, shape: nil, options: nil)
        [clusteredSource, freeSource].forEach(style.addSource)

        let clusterLayer = MLNSymbolStyleLayer(identifier: Self.clusterLayer, source: clusteredSource)
        clusterLayer.predicate = NSPredicate(mglJSONObject: ["has", "point_count"])
        clusterLayer.iconImageName = NSExpression(mglJSONObject: ["concat", "nativue-cluster-", ["to-string", ["get", "point_count"]]])
        allowOverlap(clusterLayer)

        let clusteredMarkers = markerLayer(Self.clusteredMarkerLayer, source: clusteredSource)
        clusteredMarkers.predicate = NSPredicate(mglJSONObject: ["!", ["has", "point_count"]])

        // Markers kept out of clusters draw over them.
        [clusteredMarkers, clusterLayer, markerLayer(Self.freeMarkerLayer, source: freeSource)].forEach(style.addLayer)
        updateMarkers(in: style)
    }

    private func markerLayer(_ identifier: String, source: MLNSource) -> MLNSymbolStyleLayer {
        let layer = MLNSymbolStyleLayer(identifier: identifier, source: source)
        layer.iconImageName = NSExpression(forKeyPath: "image")
        layer.symbolSortKey = NSExpression(forKeyPath: "zIndex")
        allowOverlap(layer)

        // The title below the marker, and its subtitle once pressed, as Apple Maps shows them. Labels that
        // collide hide; markers don't.
        layer.text = NSExpression(forKeyPath: "label")
        layer.textFontNames = NSExpression(forConstantValue: labelFont(in: mapView.style))
        layer.textFontSize = NSExpression(forConstantValue: Self.labelSize)
        layer.textAnchor = NSExpression(forConstantValue: "top")
        layer.textOffset = NSExpression(forKeyPath: "labelOffset")
        layer.textColor = NSExpression(forConstantValue: UIColor(white: 0.13, alpha: 1))
        layer.textHaloColor = NSExpression(forConstantValue: UIColor.white)
        layer.textHaloWidth = NSExpression(forConstantValue: 1.5)
        layer.textOptional = NSExpression(forConstantValue: true)

        return layer
    }

    /// A font the style's glyphs have: one its own labels use, upright when it has one.
    private func labelFont(in style: MLNStyle?) -> [String] {
        let fonts = (style?.layers ?? []).compactMap { ($0 as? MLNSymbolStyleLayer)?.textFontNames?.constantValue as? [String] }

        return fonts.first { $0.contains { $0.contains("Regular") } } ?? fonts.first ?? ["Noto Sans Regular"]
    }

    private func label(for marker: MapMarker) -> String {
        let lines = marker.id == selectedMarkerId ? [marker.title, marker.subtitle] : [marker.title]

        return lines.compactMap { $0 }.joined(separator: "\n")
    }

    /// Ems below the coordinate: the label starts under the marker's image.
    private func labelOffset(for marker: MapMarker) -> [Double] {
        let image = marker.hasContent ? contentImagesByMarkerId[marker.id] : marker.image.flatMap { loadedImagesBySource[$0] }
        let imageBelowAnchor = (image?.size.height ?? 0) * (1 - marker.anchor.y)

        return [0, (imageBelowAnchor + 2) / Self.labelSize]
    }

    private func allowOverlap(_ layer: MLNSymbolStyleLayer) {
        layer.iconAllowsOverlap = NSExpression(forConstantValue: true)
        layer.iconIgnoresPlacement = NSExpression(forConstantValue: true)
    }

    /// The markers as features, each with the name of an image the style has.
    private func updateMarkers(in style: MLNStyle) {
        let clusters = clustering != nil
        var clustered: [MLNPointFeature] = []
        var free: [MLNPointFeature] = []

        for marker in markersById.values {
            guard let name = registerImage(for: marker, in: style) else { continue }

            let feature = MLNPointFeature()
            feature.coordinate = marker.coordinate
            feature.attributes = [
                "id": marker.id,
                "image": name,
                "zIndex": marker.zIndex,
                "label": label(for: marker),
                "labelOffset": labelOffset(for: marker),
            ]
            if clusters && marker.cluster { clustered.append(feature) } else { free.append(feature) }
        }

        (style.source(withIdentifier: Self.clusteredSource) as? MLNShapeSource)?.shape = MLNShapeCollectionFeature(shapes: clustered)
        (style.source(withIdentifier: Self.freeSource) as? MLNShapeSource)?.shape = MLNShapeCollectionFeature(shapes: free)
    }

    /// The marker's image in the style, nil while it has none yet (content not drawn, image loading).
    private func registerImage(for marker: MapMarker, in style: MLNStyle) -> String? {
        let name = imageName(for: marker)
        guard style.image(forName: name) == nil else { return name }

        let image: UIImage?
        if marker.hasContent {
            image = contentImagesByMarkerId[marker.id].map { anchored($0, at: marker.anchor) }
        } else if let source = marker.image {
            image = loadedImagesBySource[source].map { anchored($0, at: marker.anchor) }
        } else {
            image = anchored(pin(marker.color ?? Self.defaultPinColor), at: CGPoint(x: 0.5, y: 1))
        }

        guard let image else { return nil }

        style.setImage(image, forName: name)

        return name
    }

    private func imageName(for marker: MapMarker) -> String {
        if marker.hasContent { return "nativue-content-\(marker.id)-\(marker.anchor.x)-\(marker.anchor.y)" }
        if let source = marker.image { return "nativue-image-\(source)-\(marker.anchor.x)-\(marker.anchor.y)" }

        return "nativue-pin-\(marker.color?.description ?? "default")"
    }

    /// Symbols sit on their center: padding the image puts the anchor there.
    private func anchored(_ image: UIImage, at anchor: CGPoint) -> UIImage {
        let size = image.size
        let anchorPoint = CGPoint(x: anchor.x * size.width, y: anchor.y * size.height)
        let halfWidth = max(anchorPoint.x, size.width - anchorPoint.x)
        let halfHeight = max(anchorPoint.y, size.height - anchorPoint.y)
        let canvas = CGSize(width: halfWidth * 2, height: halfHeight * 2)
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale

        return UIGraphicsImageRenderer(size: canvas, format: format).image { _ in
            image.draw(at: CGPoint(x: halfWidth - anchorPoint.x, y: halfHeight - anchorPoint.y))
        }
    }

    /// The default marker: a teardrop pin with a white dot.
    private func pin(_ color: UIColor) -> UIImage {
        let size = CGSize(width: 30, height: 40)

        return UIGraphicsImageRenderer(size: size).image { _ in
            let radius = size.width / 2 - 1
            let center = CGPoint(x: size.width / 2, y: radius + 1)
            let path = UIBezierPath()
            path.move(to: CGPoint(x: center.x, y: size.height - 1))
            path.addArc(withCenter: center, radius: radius, startAngle: .pi * 0.8, endAngle: .pi * 0.2, clockwise: true)
            path.close()
            color.setFill()
            UIColor.white.setStroke()
            path.lineWidth = 1.5
            path.fill()
            path.stroke()

            UIColor.white.setFill()
            UIBezierPath(ovalIn: CGRect(x: center.x - 5, y: center.y - 5, width: 10, height: 10)).fill()
        }
    }

    /// Shapes below the markers, in zIndex order.
    private func installShapes(in style: MLNStyle) {
        style.layers.filter { $0.identifier.hasPrefix("nativue-shape-") }.forEach(style.removeLayer)
        style.sources.filter { $0.identifier.hasPrefix("nativue-shape-") }.forEach(style.removeSource)

        let below = style.layer(withIdentifier: Self.clusteredMarkerLayer)
        let shapes = shapesById.values.sorted { zIndex($0) < zIndex($1) }

        for shape in shapes {
            layers(for: shape, in: style).forEach { layer in
                if let below { style.insertLayer(layer, below: below) } else { style.addLayer(layer) }
            }
        }
    }

    private func zIndex(_ item: MapItem) -> Double {
        switch item {
        case .marker(let marker): marker.zIndex
        case .polyline(let polyline): polyline.zIndex
        case .polygon(let polygon): polygon.zIndex
        case .circle(let circle): circle.zIndex
        }
    }

    private func layers(for item: MapItem, in style: MLNStyle) -> [MLNStyleLayer] {
        let identifier = "nativue-shape-\(item.id)"

        switch item {
        case .polyline(let polyline):
            let source = MLNShapeSource(identifier: identifier, shape: MLNPolylineFeature(coordinates: polyline.coordinates, count: UInt(polyline.coordinates.count)))
            style.addSource(source)

            return [line(identifier, source: source, color: polyline.strokeColor ?? .systemBlue, width: polyline.strokeWidth)]
        case .polygon(let polygon):
            return area(identifier, coordinates: polygon.coordinates, fill: polygon.fillColor, stroke: polygon.strokeColor, width: polygon.strokeWidth, in: style)
        case .circle(let circle):
            return area(identifier, coordinates: circlePolygon(circle.center, radius: circle.radius), fill: circle.fillColor, stroke: circle.strokeColor, width: circle.strokeWidth, in: style)
        case .marker:
            return []
        }
    }

    private func area(
        _ identifier: String, coordinates: [CLLocationCoordinate2D], fill: UIColor?, stroke: UIColor?, width: Double, in style: MLNStyle
    ) -> [MLNStyleLayer] {
        let closed = coordinates + coordinates.prefix(1)
        let source = MLNShapeSource(identifier: identifier, shape: MLNPolygonFeature(coordinates: closed, count: UInt(closed.count)))
        style.addSource(source)

        var layers: [MLNStyleLayer] = []
        if let fill {
            let fillLayer = MLNFillStyleLayer(identifier: "\(identifier)-fill", source: source)
            fillLayer.fillColor = NSExpression(forConstantValue: fill)
            layers.append(fillLayer)
        }
        if let stroke { layers.append(line("\(identifier)-line", source: source, color: stroke, width: width)) }

        return layers
    }

    private func line(_ identifier: String, source: MLNSource, color: UIColor, width: Double) -> MLNLineStyleLayer {
        let layer = MLNLineStyleLayer(identifier: identifier, source: source)
        layer.lineColor = NSExpression(forConstantValue: color)
        layer.lineWidth = NSExpression(forConstantValue: width)
        layer.lineJoin = NSExpression(forConstantValue: "round")
        layer.lineCap = NSExpression(forConstantValue: "round")

        return layer
    }

    /// A circle on the ground: 64 points `radius` meters from the center.
    private func circlePolygon(_ center: CLLocationCoordinate2D, radius: Double) -> [CLLocationCoordinate2D] {
        let earthRadius = 6_371_008.8
        let angularDistance = radius / earthRadius
        let latitude = center.latitude * .pi / 180
        let longitude = center.longitude * .pi / 180

        return (0..<64).map { index in
            let bearing = Double(index) / 64 * 2 * .pi
            let pointLatitude = asin(sin(latitude) * cos(angularDistance) + cos(latitude) * sin(angularDistance) * cos(bearing))
            let pointLongitude = longitude + atan2(
                sin(bearing) * sin(angularDistance) * cos(latitude),
                cos(angularDistance) - sin(latitude) * sin(pointLatitude)
            )

            return CLLocationCoordinate2D(latitude: pointLatitude * 180 / .pi, longitude: pointLongitude * 180 / .pi)
        }
    }

    // MARK: Camera

    var camera: MapCamera {
        MapCamera(
            center: mapView.centerCoordinate,
            zoom: mapView.zoomLevel,
            bearing: mapView.direction,
            pitch: mapView.camera.pitch
        )
    }

    func animateCamera(to camera: MapCameraUpdate, duration: TimeInterval) {
        setCamera(camera.applied(to: self.camera), duration: duration)
    }

    private func setCamera(_ camera: MapCamera, duration: TimeInterval) {
        let size = mapView.bounds.size
        let altitude = MLNAltitudeForZoomLevel(camera.zoom, camera.pitch, camera.center.latitude, size)
        let target = MLNMapCamera(lookingAtCenter: camera.center, altitude: altitude, pitch: camera.pitch, heading: camera.bearing)

        mapView.setCamera(target, withDuration: duration, animationTimingFunction: CAMediaTimingFunction(name: .easeInEaseOut))
    }

    /// Needs the view's size and the style: as soon as it has both.
    private func moveToInitialCamera() {
        guard let initialCamera, mapView.bounds.height > 0 else { return }

        self.initialCamera = nil
        setCamera(initialCamera.applied(to: camera), duration: 0)
    }

    func fit(_ coordinates: [CLLocationCoordinate2D], padding: UIEdgeInsets, animated: Bool) {
        guard let first = coordinates.first else { return }

        let duration = animated ? 0.5 : 0
        let isOnePlace = coordinates.allSatisfy { $0.latitude == first.latitude && $0.longitude == first.longitude }
        if isOnePlace {
            return setCamera(MapCamera(center: first, zoom: 16, bearing: 0, pitch: 0), duration: duration)
        }

        var bounds = MLNCoordinateBounds(sw: first, ne: first)
        for coordinate in coordinates {
            bounds.sw = CLLocationCoordinate2D(latitude: min(bounds.sw.latitude, coordinate.latitude), longitude: min(bounds.sw.longitude, coordinate.longitude))
            bounds.ne = CLLocationCoordinate2D(latitude: max(bounds.ne.latitude, coordinate.latitude), longitude: max(bounds.ne.longitude, coordinate.longitude))
        }

        let flat = MLNMapCamera(lookingAtCenter: mapView.centerCoordinate, altitude: mapView.camera.altitude, pitch: 0, heading: 0)
        let target = mapView.camera(flat, fitting: bounds, edgePadding: padding)
        mapView.setCamera(target, withDuration: duration, animationTimingFunction: CAMediaTimingFunction(name: .easeInEaseOut))
    }

    private var region: MapRegion {
        let bounds = mapView.visibleCoordinateBounds

        return MapRegion(camera: camera, northEast: bounds.ne, southWest: bounds.sw)
    }

    func mapViewRegionIsChanging(_ mapView: MLNMapView) {
        events.regionChange(region, isComplete: false)
    }

    func mapView(_ mapView: MLNMapView, regionDidChangeAnimated animated: Bool) {
        events.regionChange(region, isComplete: true)
    }

    // MARK: Clusters

    /// A cluster's count the style has no image for yet: the #cluster slot's, else the default circle, which
    /// the slot is asked to replace.
    func mapView(_ mapView: MLNMapView, didFailToLoadImage imageName: String) -> UIImage? {
        let prefix = "nativue-cluster-"
        guard imageName.hasPrefix(prefix), let count = Int(imageName.dropFirst(prefix.count)), let clustering else { return nil }

        if let image = clusterImagesByCount[count] { return image }
        if requestedClusterCounts.insert(count).inserted { requestClusterImage(forCount: count) }

        return clustering.image(forCount: count)
    }

    /// Drawn with the old options: MapLibre asks for them again, and gets the new ones.
    private func removeDefaultClusterImages(from style: MLNStyle) {
        requestedClusterCounts
            .filter { clusterImagesByCount[$0] == nil }
            .forEach { style.removeImage(forName: "nativue-cluster-\($0)") }
    }

    /// Counts asked for together.
    private func requestClusterImage(forCount count: Int) {
        pendingClusterCounts.insert(count)
        guard pendingClusterCounts.count == 1 else { return }

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }

            events.clusterImagesNeeded(forCounts: pendingClusterCounts.sorted())
            pendingClusterCounts.removeAll()
        }
    }

    // MARK: Presses

    private func addPressRecognizers() {
        let tap = UITapGestureRecognizer(target: self, action: #selector(pressed))
        mapView.gestureRecognizers?
            .compactMap { $0 as? UITapGestureRecognizer }
            .filter { $0.numberOfTapsRequired == 2 }
            .forEach(tap.require)
        tap.delegate = self

        let longPress = UILongPressGestureRecognizer(target: self, action: #selector(longPressed))
        longPress.delegate = self

        [tap, longPress].forEach(mapView.addGestureRecognizer)
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    @objc private func pressed(_ recognizer: UITapGestureRecognizer) {
        let point = recognizer.location(in: mapView)
        let hitArea = CGRect(x: point.x - 4, y: point.y - 4, width: 8, height: 8)
        // Top layer first: markers kept out of clusters, the clusters, then the markers in them.
        for layer in [Self.freeMarkerLayer, Self.clusterLayer, Self.clusteredMarkerLayer] {
            let features = mapView.visibleFeatures(in: hitArea, styleLayerIdentifiers: [layer])

            if let cluster = features.lazy.compactMap({ $0 as? MLNPointFeatureCluster }).first {
                return pressCluster(cluster)
            }
            if let id = features.lazy.compactMap({ $0.attribute(forKey: "id") as? String }).first {
                select(id)

                return events.markerPress(id: id)
            }
        }

        select(nil)
        events.press(at: mapView.convert(point, toCoordinateFrom: mapView))
    }

    private func pressCluster(_ cluster: MLNPointFeatureCluster) {
        guard let source = mapView.style?.source(withIdentifier: Self.clusteredSource) as? MLNShapeSource else { return }

        let leaves = source.leaves(of: cluster, offset: 0, limit: UInt.max)
        let ids = leaves.compactMap { $0.attribute(forKey: "id") as? String }
        events.clusterPress(markerIds: ids, coordinate: cluster.coordinate)
    }

    /// The pressed marker shows its subtitle too, until another press.
    private func select(_ markerId: String?) {
        guard markerId != selectedMarkerId else { return }

        selectedMarkerId = markerId
        if let style = mapView.style { updateMarkers(in: style) }
    }

    @objc private func longPressed(_ recognizer: UILongPressGestureRecognizer) {
        guard recognizer.state == .began else { return }

        events.longPress(at: mapView.convert(recognizer.location(in: mapView), toCoordinateFrom: mapView))
    }

    // MARK: MLNMapViewDelegate

    func mapViewDidFinishRenderingMap(_ mapView: MLNMapView, fullyRendered: Bool) {
        guard !hasReportedReady else { return }

        hasReportedReady = true
        events.ready()
    }

    func mapView(_ mapView: MLNMapView, didUpdate userLocation: MLNUserLocation?) {
        guard let location = userLocation?.location else { return }

        events.userLocationChange(location, heading: userLocation?.heading?.trueHeading)
    }

    // The bounds are known once laid out: the initial camera needs them for its zoom.
    func mapViewDidFinishLoadingMap(_ mapView: MLNMapView) {
        moveToInitialCamera()
    }
}

private final class LayoutReportingMapView: MLNMapView {
    var onLayout: () -> Void = {}

    override func layoutSubviews() {
        super.layoutSubviews()
        onLayout()
    }
}
