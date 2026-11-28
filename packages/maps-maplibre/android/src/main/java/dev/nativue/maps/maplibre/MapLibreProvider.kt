package dev.nativue.maps.maplibre

import android.Manifest
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.PointF
import android.location.Location
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import androidx.activity.ComponentActivity
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import com.google.gson.JsonArray
import dev.nativue.maps.Coordinate
import dev.nativue.maps.EdgePadding
import dev.nativue.maps.MapCamera
import dev.nativue.maps.MapCameraUpdate
import dev.nativue.maps.MapChanges
import dev.nativue.maps.MapClustering
import dev.nativue.maps.MapEvents
import dev.nativue.maps.MapImages
import dev.nativue.maps.MapItem
import dev.nativue.maps.MapProvider
import dev.nativue.maps.MapRegion
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.camera.CameraUpdate
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.location.LocationComponentActivationOptions
import org.maplibre.android.location.engine.LocationEngineDefault
import org.maplibre.android.location.modes.CameraMode
import org.maplibre.android.location.modes.RenderMode
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.FillLayer
import org.maplibre.android.style.layers.Layer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonOptions
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point
import org.maplibre.geojson.Polygon

/**
 * MapLibre Native. Markers are symbols in GeoJSON sources, clustered by MapLibre; shapes are a source
 * and layers each, under the markers. Everything is added again after each style loads.
 */
class MapLibreProvider(context: Context) : MapProvider, DefaultLifecycleObserver {
    private val activity = context as ComponentActivity
    private val density = context.resources.displayMetrics.density
    private val mainThread = Handler(Looper.getMainLooper())
    private val mapView: MapView
    override val view: View get() = mapView
    override val unsupportedProps = listOf("mapType")
    override lateinit var events: MapEvents

    private var map: MapLibreMap? = null
    /** null while a style loads. */
    private var style: Style? = null
    private var loadedStyleUrl: String? = null
    private val defaultStyleUrl = string("nativue_maplibre_style") ?: DEFAULT_STYLE
    private var styleUrl = defaultStyleUrl
    /** Props set before the map is ready, applied once it is, in order. */
    private val pendingProps = linkedMapOf<String, Any?>()

    private val markersById = linkedMapOf<String, MapItem.Marker>()
    private val shapesById = linkedMapOf<String, MapItem>()
    /** Every image the markers and clusters use, by its name in the style: the style asks again after it reloads. */
    private val imagesByName = mutableMapOf<String, Bitmap>()
    private val loadingImageSources = mutableSetOf<String>()
    private var clustering: MapClustering? = null
    private val requestedClusterCounts = mutableSetOf<Int>()

    private var showsUserLocation = false
    private var followsUserLocation = false
    private var hasReportedReady = false
    private var isDestroyed = false
    private var selectedMarkerId: String? = null

    private val lowMemoryCallbacks = object : ComponentCallbacks2 {
        override fun onConfigurationChanged(configuration: Configuration) {}

        @Deprecated("Deprecated in Java")
        override fun onLowMemory() = mapView.onLowMemory()

        override fun onTrimMemory(level: Int) {}
    }

    init {
        MapLibre.getInstance(context)
        mapView = MapView(context)
        mapView.addOnStyleImageMissingListener(::addMissingImage)
        mapView.addOnDidFinishRenderingMapListener { reportReady() }
        activity.lifecycle.addObserver(this)
        activity.registerComponentCallbacks(lowMemoryCallbacks)
        mapView.getMapAsync(::mapReady)
    }

    private fun string(name: String): String? {
        val resourceId = activity.resources.getIdentifier(name, "string", activity.packageName)

        return if (resourceId == 0) null else activity.getString(resourceId)
    }

    // Lifecycle

    override fun onCreate(owner: LifecycleOwner) = mapView.onCreate(null)

    override fun onStart(owner: LifecycleOwner) = mapView.onStart()

    override fun onResume(owner: LifecycleOwner) = mapView.onResume()

    override fun onPause(owner: LifecycleOwner) = mapView.onPause()

    override fun onStop(owner: LifecycleOwner) = mapView.onStop()

    override fun onDestroy(owner: LifecycleOwner) = destroy()

    override fun destroy() {
        if (isDestroyed) return

        isDestroyed = true
        activity.lifecycle.removeObserver(this)
        activity.unregisterComponentCallbacks(lowMemoryCallbacks)

        // The activity stays, so MapView hasn't been paused or stopped yet.
        val state = activity.lifecycle.currentState
        if (state.isAtLeast(Lifecycle.State.RESUMED)) mapView.onPause()
        if (state.isAtLeast(Lifecycle.State.STARTED)) mapView.onStop()
        mapView.onDestroy()
    }

    private fun mapReady(map: MapLibreMap) {
        if (isDestroyed) return

        this.map = map
        map.uiSettings.isLogoEnabled = true
        map.uiSettings.isAttributionEnabled = true
        map.addOnMapClickListener(::pressed)
        map.addOnMapLongClickListener(::longPressed)
        map.addOnCameraMoveListener { events.regionChange(region(map), isComplete = false) }
        map.addOnCameraIdleListener { events.regionChange(region(map), isComplete = true) }

        pendingProps.forEach { (key, value) -> applyProp(key, value) }
        pendingProps.clear()
        if (loadedStyleUrl == null) loadStyle()
    }

    private fun reportReady() {
        if (hasReportedReady) return

        hasReportedReady = true
        events.ready()
    }

    // Props

    override fun setProp(key: String, value: Any?) {
        if (map == null) {
            pendingProps.remove(key)
            pendingProps[key] = value
            return
        }

        applyProp(key, value)
    }

    private fun applyProp(key: String, value: Any?) {
        val map = map ?: return
        val uiSettings = map.uiSettings

        when (key) {
            "initialCamera" -> (value as? MapCameraUpdate)?.let { map.moveCamera(cameraUpdate(it)) }
            "mapStyle" -> {
                styleUrl = (value as? String)?.let(::styleUrl) ?: defaultStyleUrl
                loadStyle()
            }
            "scrollEnabled" -> uiSettings.isScrollGesturesEnabled = value != false
            "zoomEnabled" -> uiSettings.isZoomGesturesEnabled = value != false
            "rotateEnabled" -> uiSettings.isRotateGesturesEnabled = value != false
            "pitchEnabled" -> uiSettings.isTiltGesturesEnabled = value != false
            "showsCompass" -> uiSettings.isCompassEnabled = value != false
            "showsUserLocation" -> {
                showsUserLocation = value == true
                updateUserLocation()
            }
            "followsUserLocation" -> {
                followsUserLocation = value == true
                updateUserLocation()
            }
            "clustering" -> {
                clustering = value as? MapClustering
                style?.let { style ->
                    removeDefaultClusterImages(style)
                    addClusteredMarkers(style)
                }
            }
            "attributionPosition" -> placeAttribution(value as? String)
        }
    }

    /** A style JSON in the app's resources is in its assets on Android. */
    private fun styleUrl(value: String) =
        if (value.startsWith(RESOURCE_SCHEME)) "asset://" + value.removePrefix(RESOURCE_SCHEME) else value

    private fun loadStyle() {
        val map = map ?: return
        if (styleUrl == loadedStyleUrl) return

        loadedStyleUrl = styleUrl
        style = null
        map.setStyle(Style.Builder().fromUri(styleUrl)) { loaded ->
            if (isDestroyed) return@setStyle

            style = loaded
            addMarkerLayers(loaded)
            addShapes(loaded)
            updateUserLocation()
        }
    }

    private fun placeAttribution(position: String?) {
        val uiSettings = map?.uiSettings ?: return
        val margin = (MARGIN_DP * density).toInt()

        uiSettings.attributionGravity = when (position) {
            "topLeft" -> Gravity.TOP or Gravity.START
            "topRight" -> Gravity.TOP or Gravity.END
            "bottomRight" -> Gravity.BOTTOM or Gravity.END
            else -> Gravity.BOTTOM or Gravity.START
        }
        // Bottom left, the default, is beside MapLibre's logo.
        val leftMargin = if (position == null || position == "bottomLeft") (LOGO_SPACE_DP * density).toInt() else margin
        uiSettings.setAttributionMargins(leftMargin, margin, margin, margin)
    }

    // Markers

    override fun apply(changes: MapChanges) {
        changes.removed.forEach { id ->
            markersById.remove(id)
            shapesById.remove(id)
            imagesByName.remove(contentImageName(id))
            style?.removeImage(contentImageName(id))
        }
        (changes.added + changes.updated).forEach { item ->
            when (item) {
                is MapItem.Marker -> {
                    shapesById.remove(item.id)
                    markersById[item.id] = item
                    item.image?.let(::loadImage)
                }
                else -> {
                    markersById.remove(item.id)
                    shapesById[item.id] = item
                }
            }
        }

        val style = style ?: return
        updateMarkers(style)
        if (changes.removed.isNotEmpty() || (changes.added + changes.updated).any { it !is MapItem.Marker }) addShapes(style)
    }

    override fun setContentImage(image: Bitmap, markerId: String) {
        addImage(contentImageName(markerId), image)
        if (markersById.containsKey(markerId)) style?.let(::updateMarkers)
    }

    override fun setClusterImage(image: Bitmap, count: Int) = addImage(clusterImageName(count), image)

    private fun addImage(name: String, image: Bitmap) {
        imagesByName[name] = image
        style?.addImage(name, image)
    }

    /** Marker images from the app's resources or the network, loaded once each. */
    private fun loadImage(source: String) {
        if (imagesByName.containsKey(imageName(source)) || !loadingImageSources.add(source)) return

        MapImages.load(activity, source) { bitmap ->
            loadingImageSources.remove(source)
            if (isDestroyed) return@load

            addImage(imageName(source), bitmap)
            style?.let(::updateMarkers)
        }
    }

    /** MapLibre asks while it draws, so the image is added now: clusters' counts are only known here. */
    private fun addMissingImage(name: String) {
        val style = style ?: return
        val image = imagesByName[name] ?: defaultClusterImage(name) ?: return

        style.addImage(name, image)
    }

    private fun defaultClusterImage(name: String): Bitmap? {
        val count = name.removePrefix(CLUSTER_IMAGE_PREFIX).toIntOrNull()
        if (!name.startsWith(CLUSTER_IMAGE_PREFIX) || count == null) return null

        requestClusterImage(count)

        return (clustering ?: MapClustering.from(emptyMap<String, Any?>())!!).image(count, density)
    }

    /** Drawn with the old options: MapLibre asks for them again, and gets the new ones. */
    private fun removeDefaultClusterImages(style: Style) {
        requestedClusterCounts
            .map(::clusterImageName)
            .filter { !imagesByName.containsKey(it) }
            .forEach(style::removeImage)
    }

    /** Counts asked for together, once each. */
    private fun requestClusterImage(count: Int) {
        if (!requestedClusterCounts.add(count)) return

        mainThread.post {
            val counts = requestedClusterCounts.filter { !imagesByName.containsKey(clusterImageName(it)) }
            if (counts.isNotEmpty() && !isDestroyed) events.clusterImagesNeeded(counts.sorted())
        }
    }

    private fun addMarkerLayers(style: Style) {
        style.addSource(GeoJsonSource(MARKERS_SOURCE))
        style.addLayer(markerLayer(MARKERS_LAYER, MARKERS_SOURCE, style))
        addClusteredMarkers(style)
    }

    /** Cluster options are the source's own: a new source when they change. */
    private fun addClusteredMarkers(style: Style) {
        style.removeLayer(CLUSTERS_LAYER)
        style.removeLayer(CLUSTERED_MARKERS_LAYER)
        style.removeSource(CLUSTERED_MARKERS_SOURCE)

        val options = GeoJsonOptions()
        clustering?.let { clustering ->
            options.withCluster(true).withClusterRadius(clustering.radius.toInt()).withClusterMinPoints(clustering.minPoints)
        }
        style.addSource(GeoJsonSource(CLUSTERED_MARKERS_SOURCE, options))

        val markers = markerLayer(CLUSTERED_MARKERS_LAYER, CLUSTERED_MARKERS_SOURCE, style).withFilter(Expression.not(Expression.has(POINT_COUNT)))
        val clusters = SymbolLayer(CLUSTERS_LAYER, CLUSTERED_MARKERS_SOURCE)
            .withFilter(Expression.has(POINT_COUNT))
            .withProperties(
                PropertyFactory.iconImage(Expression.concat(Expression.literal(CLUSTER_IMAGE_PREFIX), Expression.toString(Expression.get(POINT_COUNT)))),
                PropertyFactory.iconAllowOverlap(true),
                PropertyFactory.iconIgnorePlacement(true),
            )
        style.addLayerBelow(markers, MARKERS_LAYER)
        style.addLayerBelow(clusters, MARKERS_LAYER)
        updateMarkers(style)
    }

    /**
     * The title below the marker, and its subtitle once pressed, as Apple Maps shows them. Labels that
     * collide hide; markers don't.
     */
    private fun markerLayer(id: String, sourceId: String, style: Style) = SymbolLayer(id, sourceId).withProperties(
        PropertyFactory.iconImage(Expression.get(ICON)),
        PropertyFactory.iconOffset(Expression.get(OFFSET)),
        PropertyFactory.iconAllowOverlap(true),
        PropertyFactory.iconIgnorePlacement(true),
        PropertyFactory.symbolSortKey(Expression.get(Z_INDEX)),
        PropertyFactory.textField(Expression.get(LABEL)),
        PropertyFactory.textFont(labelFont(style)),
        PropertyFactory.textSize(LABEL_SIZE),
        PropertyFactory.textAnchor(Property.TEXT_ANCHOR_TOP),
        PropertyFactory.textOffset(Expression.get(LABEL_OFFSET)),
        PropertyFactory.textColor(0xFF212121.toInt()),
        PropertyFactory.textHaloColor(0xFFFFFFFF.toInt()),
        PropertyFactory.textHaloWidth(1.5f),
        PropertyFactory.textOptional(true),
    )

    /** A font the style's glyphs have: one its own labels use, upright when it has one. */
    private fun labelFont(style: Style): Array<String> {
        val fonts = style.layers.filterIsInstance<SymbolLayer>().mapNotNull { it.textFont.value }

        return fonts.firstOrNull { font -> font.any { it.contains("Regular") } } ?: fonts.firstOrNull() ?: arrayOf("Noto Sans Regular")
    }

    private fun label(marker: MapItem.Marker): String {
        val lines = if (marker.id == selectedMarkerId) listOf(marker.title, marker.subtitle) else listOf(marker.title)

        return lines.filterNotNull().joinToString("\n")
    }

    /** Ems below the coordinate: the label starts under the marker's image. */
    private fun labelOffset(marker: MapItem.Marker, image: Bitmap?): JsonArray {
        val imageBelowAnchor = (image?.height ?: 0) / density * (1 - marker.anchorY)

        return JsonArray().apply {
            add(0)
            add((imageBelowAnchor + 2) / LABEL_SIZE)
        }
    }

    /** The pressed marker shows its subtitle too, until another press. */
    private fun select(markerId: String?) {
        if (markerId == selectedMarkerId) return

        selectedMarkerId = markerId
        style?.let(::updateMarkers)
    }

    private fun updateMarkers(style: Style) {
        val (clustered, alone) = markersById.values.partition { clustering != null && it.cluster }

        style.getSourceAs<GeoJsonSource>(MARKERS_SOURCE)?.setGeoJson(FeatureCollection.fromFeatures(alone.map(::feature)))
        style.getSourceAs<GeoJsonSource>(CLUSTERED_MARKERS_SOURCE)?.setGeoJson(FeatureCollection.fromFeatures(clustered.map(::feature)))
    }

    private fun feature(marker: MapItem.Marker): Feature {
        val name = iconName(marker)
        val image = imagesByName[name]
        // icon-offset is in dp, from the image's center.
        val offset = JsonArray().apply {
            add((0.5 - marker.anchorX) * (image?.width ?: 0) / density)
            add((0.5 - marker.anchorY) * (image?.height ?: 0) / density)
        }

        return Feature.fromGeometry(point(marker.coordinate)).apply {
            addStringProperty(ID, marker.id)
            addStringProperty(ICON, name)
            addProperty(OFFSET, offset)
            addNumberProperty(Z_INDEX, marker.zIndex)
            addStringProperty(LABEL, label(marker))
            addProperty(LABEL_OFFSET, labelOffset(marker, image))
        }
    }

    private fun iconName(marker: MapItem.Marker): String {
        if (marker.hasContent) return contentImageName(marker.id)
        if (marker.image != null) return imageName(marker.image!!)

        val color = marker.color ?: DEFAULT_PIN_COLOR
        val name = "nativue-pin-$color"
        imagesByName.getOrPut(name) { pinImage(color, density) }

        return name
    }

    private fun contentImageName(markerId: String) = "nativue-content-$markerId"

    private fun imageName(source: String) = "nativue-image-$source"

    private fun clusterImageName(count: Int) = "$CLUSTER_IMAGE_PREFIX$count"

    // Shapes

    /** All again, in zIndex order, under the markers. */
    private fun addShapes(style: Style) {
        style.layers.filter { it.id.startsWith(SHAPE_PREFIX) }.forEach(style::removeLayer)
        style.sources.filter { it.id.startsWith(SHAPE_PREFIX) }.forEach(style::removeSource)

        shapesById.values.sortedBy { it.zIndex }.forEach { shape ->
            val sourceId = SHAPE_PREFIX + shape.id

            when (shape) {
                is MapItem.Polyline -> {
                    style.addSource(GeoJsonSource(sourceId, LineString.fromLngLats(shape.coordinates.map(::point))))
                    addLine(style, sourceId, shape.strokeColor ?: DEFAULT_LINE_COLOR, shape.strokeWidth)
                }
                is MapItem.Polygon -> addArea(style, sourceId, shape.coordinates, shape.fillColor, shape.strokeColor, shape.strokeWidth)
                is MapItem.Circle -> addArea(style, sourceId, circle(shape.center, shape.radius), shape.fillColor, shape.strokeColor, shape.strokeWidth)
                is MapItem.Marker -> {}
            }
        }
    }

    private fun addArea(style: Style, sourceId: String, coordinates: List<Coordinate>, fillColor: Int?, strokeColor: Int?, strokeWidth: Double) {
        val ring = (coordinates + coordinates.take(1)).map(::point)

        style.addSource(GeoJsonSource(sourceId, Polygon.fromLngLats(listOf(ring))))
        fillColor?.let { addBelowMarkers(style, FillLayer("$sourceId-fill", sourceId).withProperties(PropertyFactory.fillColor(it))) }
        strokeColor?.let { addLine(style, sourceId, it, strokeWidth) }
    }

    private fun addLine(style: Style, sourceId: String, color: Int, width: Double) {
        val layer = LineLayer("$sourceId-line", sourceId).withProperties(
            PropertyFactory.lineColor(color),
            PropertyFactory.lineWidth(width.toFloat()),
            PropertyFactory.lineJoin("round"),
            PropertyFactory.lineCap("round"),
        )

        addBelowMarkers(style, layer)
    }

    private fun addBelowMarkers(style: Style, layer: Layer) = style.addLayerBelow(layer, CLUSTERED_MARKERS_LAYER)

    // Presses

    private fun pressed(coordinate: LatLng): Boolean {
        val map = map ?: return false
        val point = map.projection.toScreenLocation(coordinate)
        val feature = map.queryRenderedFeatures(point, MARKERS_LAYER, CLUSTERED_MARKERS_LAYER, CLUSTERS_LAYER).firstOrNull()

        when {
            feature == null -> {
                select(null)
                events.press(coordinate(coordinate))
            }
            feature.hasProperty(POINT_COUNT) -> pressedCluster(feature)
            else -> feature.getStringProperty(ID)?.let { id ->
                select(id)
                events.markerPress(id)
            }
        }

        return true
    }

    private fun pressedCluster(cluster: Feature) {
        val source = style?.getSourceAs<GeoJsonSource>(CLUSTERED_MARKERS_SOURCE) ?: return
        val markerIds = source.getClusterLeaves(cluster, Long.MAX_VALUE, 0).features().orEmpty().mapNotNull { it.getStringProperty(ID) }
        val center = cluster.geometry() as? Point ?: return

        events.clusterPress(markerIds, Coordinate(center.latitude(), center.longitude()))
    }

    private fun longPressed(coordinate: LatLng): Boolean {
        val map = map ?: return false
        val point: PointF = map.projection.toScreenLocation(coordinate)
        val isOnMarker = map.queryRenderedFeatures(point, MARKERS_LAYER, CLUSTERED_MARKERS_LAYER, CLUSTERS_LAYER).isNotEmpty()

        if (!isOnMarker) events.longPress(coordinate(coordinate))

        return true
    }

    // Camera

    override val camera: MapCamera
        get() {
            val position = map?.cameraPosition ?: return MapCamera(Coordinate(0.0, 0.0), 0.0, 0.0, 0.0)
            val target = position.target ?: LatLng(0.0, 0.0)

            return MapCamera(coordinate(target), position.zoom, position.bearing, position.tilt)
        }

    override fun animateCamera(camera: MapCameraUpdate, durationMillis: Long) {
        val map = map ?: return
        val update = cameraUpdate(camera)

        // easeCamera refuses a duration of 0.
        if (durationMillis > 0) map.easeCamera(update, durationMillis.toInt()) else map.moveCamera(update)
    }

    override fun fit(coordinates: List<Coordinate>, padding: EdgePadding, animated: Boolean) {
        val map = map ?: return
        val distinct = coordinates.distinct()
        if (distinct.isEmpty()) return

        // North up and flat, as on every provider: bearing and tilt 0, or newLatLngBounds keeps the current ones.
        val update = if (distinct.size == 1) {
            cameraUpdate(MapCamera(distinct[0], SINGLE_COORDINATE_ZOOM, 0.0, 0.0))
        } else {
            val bounds = LatLngBounds.from(
                distinct.maxOf { it.latitude },
                distinct.maxOf { it.longitude },
                distinct.minOf { it.latitude },
                distinct.minOf { it.longitude },
            )
            val pixels = { dp: Double -> (dp * density).toInt() }

            CameraUpdateFactory.newLatLngBounds(
                bounds, 0.0, 0.0, pixels(padding.left), pixels(padding.top), pixels(padding.right), pixels(padding.bottom),
            )
        }

        if (animated) map.easeCamera(update) else map.moveCamera(update)
    }

    private fun cameraUpdate(update: MapCameraUpdate) = cameraUpdate(update.appliedTo(camera))

    private fun cameraUpdate(camera: MapCamera): CameraUpdate {
        val position = CameraPosition.Builder()
            .target(latLng(camera.center))
            .zoom(camera.zoom)
            .bearing(camera.bearing)
            .tilt(camera.pitch)
            .build()

        return CameraUpdateFactory.newCameraPosition(position)
    }

    private fun region(map: MapLibreMap): MapRegion {
        val bounds = map.projection.visibleRegion.latLngBounds

        return MapRegion(camera, coordinate(bounds.northEast), coordinate(bounds.southWest))
    }

    // User location

    /** Shown only once the app holds the permission: it's asked for by the app, never here. */
    private fun updateUserLocation() {
        val map = map ?: return
        val style = style ?: return
        val component = map.locationComponent
        val isShown = (showsUserLocation || followsUserLocation) && hasLocationPermission()

        if (isShown && !component.isLocationComponentActivated) {
            val engine = ReportingLocationEngine(LocationEngineDefault.getDefaultLocationEngine(activity), ::reportUserLocation)

            component.activateLocationComponent(LocationComponentActivationOptions.Builder(activity, style).locationEngine(engine).build())
        }
        if (!component.isLocationComponentActivated) return

        component.isLocationComponentEnabled = isShown
        if (!isShown) return

        component.renderMode = RenderMode.NORMAL
        component.cameraMode = if (followsUserLocation) CameraMode.TRACKING else CameraMode.NONE
    }

    private fun hasLocationPermission() =
        listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
            .any { activity.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    private fun reportUserLocation(location: Location) {
        if (isDestroyed) return

        events.userLocationChange(
            Coordinate(location.latitude, location.longitude),
            location.accuracy.toDouble(),
            if (location.hasBearing()) location.bearing.toDouble() else null,
        )
    }

    private companion object {
        const val DEFAULT_STYLE = "https://tiles.openfreemap.org/styles/liberty"
        const val RESOURCE_SCHEME = "resource://"
        const val MARKERS_SOURCE = "nativue-markers"
        const val MARKERS_LAYER = "nativue-markers"
        const val CLUSTERED_MARKERS_SOURCE = "nativue-clustered-markers"
        const val CLUSTERED_MARKERS_LAYER = "nativue-clustered-markers"
        const val CLUSTERS_LAYER = "nativue-clusters"
        const val SHAPE_PREFIX = "nativue-shape-"
        const val CLUSTER_IMAGE_PREFIX = "nativue-cluster-"
        const val POINT_COUNT = "point_count"
        const val ID = "id"
        const val ICON = "icon"
        const val OFFSET = "offset"
        const val LABEL = "label"
        const val LABEL_OFFSET = "labelOffset"
        const val LABEL_SIZE = 12f
        const val Z_INDEX = "zIndex"
        const val DEFAULT_PIN_COLOR = 0xFF10B39B.toInt()
        const val DEFAULT_LINE_COLOR = 0xFF007AFF.toInt()
        const val SINGLE_COORDINATE_ZOOM = 16.0
        const val MARGIN_DP = 4
        const val LOGO_SPACE_DP = 92
    }
}

private fun point(coordinate: Coordinate): Point = Point.fromLngLat(coordinate.longitude, coordinate.latitude)

private fun latLng(coordinate: Coordinate) = LatLng(coordinate.latitude, coordinate.longitude)

private fun coordinate(latLng: LatLng) = Coordinate(latLng.latitude, latLng.longitude)
