package dev.nativue.maps

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.view.View
import dev.nativue.RemoteImageView
import dev.nativue.androidColor
import kotlin.math.max

/**
 * What draws <MapView>: other packages register theirs (MapProviders.register). Called on the main
 * thread. Coordinates are WGS 84; zoom is 0 for the whole world in 512 dp, each level doubling it; sizes
 * and padding are dp.
 */
interface MapProvider {
    /** Fills <MapView>. */
    val view: View

    /** <MapView>'s props this provider can't do, e.g. "mapType" or "clustering.radius": warned about in development. */
    val unsupportedProps: List<String>

    /** Set before any other call: what the provider reports to JavaScript. */
    var events: MapEvents

    /**
     * <MapView>'s other props, set when they change:
     * - initialCamera: MapCameraUpdate, once, before the map shows
     * - mapStyle: String? (a style URL), mapType: String? ("standard", "satellite", "hybrid")
     * - scrollEnabled, zoomEnabled, rotateEnabled, pitchEnabled, showsCompass, showsUserLocation,
     *   followsUserLocation: Boolean
     * - clustering: MapClustering? (null: markers aren't clustered)
     * - attributionPosition: String? ("topLeft", "topRight", "bottomLeft", "bottomRight")
     */
    fun setProp(key: String, value: Any?)

    /** The markers, lines, polygons and circles added, changed or removed since the last call. */
    fun apply(changes: MapChanges)

    /** A marker's Vue content, drawn: shown in place of its pin, anchored by its `anchor`. May arrive before the marker. */
    fun setContentImage(image: Bitmap, markerId: String)

    /** The #cluster slot drawn for clusters of [count] markers, in place of the default circle, anchored at its center. */
    fun setClusterImage(image: Bitmap, count: Int)

    fun animateCamera(camera: MapCameraUpdate, durationMillis: Long)

    fun fit(coordinates: List<Coordinate>, padding: EdgePadding, animated: Boolean)

    val camera: MapCamera

    /** The view left the app for good, once: free what the map holds. */
    fun destroy() {}
}

object MapProviders {
    fun interface Make {
        fun make(context: Context): MapProvider
    }

    private val makersByName = mutableMapOf<String, Make>()

    /** From a provider package's plugin, under the package's name: maps({ provider: { android: name } }) picks it. */
    fun register(name: String, make: Make) {
        makersByName[name] = make
    }

    /** null: no package registered [name]. */
    fun make(name: String, context: Context): MapProvider? = makersByName[name]?.make(context)
}

/** Reports to JavaScript, from the main thread. */
class MapEvents(
    private val send: (eventName: String, payload: Map<String, Any?>) -> Unit,
    private val needsClusterImages: (counts: List<Int>) -> Unit,
) {
    /** Once, when the map has drawn its first frame. */
    fun ready() = send("mapready", emptyMap())

    fun press(coordinate: Coordinate) = send("mappress", mapOf("coordinate" to coordinate.map))

    fun longPress(coordinate: Coordinate) = send("maplongpress", mapOf("coordinate" to coordinate.map))

    fun markerPress(id: String) = send("markerpress", mapOf("id" to id))

    /** <MapView> zooms in until it splits, unless the app's onClusterPress prevents it. */
    fun clusterPress(markerIds: List<String>, coordinate: Coordinate) =
        send("clusterpress", mapOf("markerIds" to markerIds, "coordinate" to coordinate.map))

    /** While the camera moves, then once more, [isComplete], when it stops. */
    fun regionChange(region: MapRegion, isComplete: Boolean) =
        send(if (isComplete) "regionchangecomplete" else "regionchange", mapOf("region" to region.map))

    fun userLocationChange(coordinate: Coordinate, accuracy: Double, heading: Double?) =
        send("userlocationchange", mapOf("coordinate" to coordinate.map, "accuracy" to accuracy, "heading" to heading))

    /** The provider asks for images of these cluster sizes; setClusterImage gets them if the app draws clusters. */
    fun clusterImagesNeeded(counts: List<Int>) = needsClusterImages(counts)
}

data class Coordinate(val latitude: Double, val longitude: Double) {
    val map: Map<String, Any?> get() = mapOf("latitude" to latitude, "longitude" to longitude)

    companion object {
        fun from(value: Any?): Coordinate? {
            val coordinate = value as? Map<*, *> ?: return null
            val latitude = (coordinate["latitude"] as? Number)?.toDouble() ?: return null
            val longitude = (coordinate["longitude"] as? Number)?.toDouble() ?: return null

            return Coordinate(latitude, longitude)
        }

        fun list(value: Any?): List<Coordinate> = (value as? List<*>).orEmpty().mapNotNull(::from)
    }
}

data class EdgePadding(val top: Double, val right: Double, val bottom: Double, val left: Double)

data class MapCamera(val center: Coordinate, val zoom: Double, val bearing: Double, val pitch: Double) {
    val map: Map<String, Any?>
        get() = mapOf("center" to center.map, "zoom" to zoom, "bearing" to bearing, "pitch" to pitch)
}

/** Where to move the camera: null fields keep their current value. */
data class MapCameraUpdate(val center: Coordinate?, val zoom: Double?, val bearing: Double?, val pitch: Double?) {
    /** The camera after this update, from [current]. */
    fun appliedTo(current: MapCamera) = MapCamera(
        center ?: current.center,
        zoom ?: current.zoom,
        bearing ?: current.bearing,
        pitch ?: current.pitch,
    )

    companion object {
        fun from(value: Any?): MapCameraUpdate {
            val camera = value as? Map<*, *> ?: emptyMap<String, Any?>()

            return MapCameraUpdate(
                Coordinate.from(camera["center"]),
                (camera["zoom"] as? Number)?.toDouble(),
                (camera["bearing"] as? Number)?.toDouble(),
                (camera["pitch"] as? Number)?.toDouble(),
            )
        }
    }
}

data class MapRegion(val camera: MapCamera, val northEast: Coordinate, val southWest: Coordinate) {
    val map: Map<String, Any?>
        get() = camera.map + ("bounds" to mapOf("northEast" to northEast.map, "southWest" to southWest.map))
}

/** Colors are ARGB. */
data class MapClustering(val radius: Double, val minPoints: Int, val color: Int, val textColor: Int, val size: Double) {
    /** The default cluster, a circle with the count, [density] pixels per dp. */
    fun image(count: Int, density: Float): Bitmap {
        val pixels = max(1, (size * density).toInt())
        val bitmap = Bitmap.createBitmap(pixels, pixels, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val radius = pixels / 2f
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)

        paint.color = color
        canvas.drawCircle(radius, radius, radius - density, paint)
        paint.color = textColor
        paint.textSize = pixels * 0.38f
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        paint.textAlign = Paint.Align.CENTER
        canvas.drawText(count.toString(), radius, radius - (paint.descent() + paint.ascent()) / 2, paint)

        return bitmap
    }

    companion object {
        fun from(value: Any?): MapClustering? {
            val options = value as? Map<*, *> ?: return null

            return MapClustering(
                (options["radius"] as? Number)?.toDouble() ?: 50.0,
                (options["minPoints"] as? Number)?.toInt() ?: 2,
                androidColor(options["color"]) ?: 0xFF10B39B.toInt(),
                androidColor(options["textColor"]) ?: 0xFFFFFFFF.toInt(),
                (options["size"] as? Number)?.toDouble() ?: 40.0,
            )
        }
    }
}

/** Colors are ARGB, null for the provider's default. */
sealed interface MapItem {
    val id: String
    val zIndex: Double

    data class Marker(
        override val id: String,
        val coordinate: Coordinate,
        val title: String?,
        val subtitle: String?,
        /** The default pin's. */
        val color: Int?,
        /** A file in the app's resources, without its extension, or an http(s) URL: MapImages.load. */
        val image: String?,
        /** Its image comes from setContentImage. */
        val hasContent: Boolean,
        /** The point of its image on the coordinate, as fractions of its width and height. */
        val anchorX: Double,
        val anchorY: Double,
        /** It may go into a cluster, when clustering is on. */
        val cluster: Boolean,
        override val zIndex: Double,
    ) : MapItem

    data class Polyline(
        override val id: String,
        val coordinates: List<Coordinate>,
        val strokeColor: Int?,
        val strokeWidth: Double,
        override val zIndex: Double,
    ) : MapItem

    data class Polygon(
        override val id: String,
        val coordinates: List<Coordinate>,
        val fillColor: Int?,
        val strokeColor: Int?,
        val strokeWidth: Double,
        override val zIndex: Double,
    ) : MapItem

    data class Circle(
        override val id: String,
        val center: Coordinate,
        /** Meters. */
        val radius: Double,
        val fillColor: Int?,
        val strokeColor: Int?,
        val strokeWidth: Double,
        override val zIndex: Double,
    ) : MapItem

    companion object {
        /** From src/children.ts's MapItem. */
        fun from(value: Any?): MapItem? {
            val item = value as? Map<*, *> ?: return null
            val id = item["id"] as? String ?: return null
            val zIndex = (item["zIndex"] as? Number)?.toDouble() ?: 0.0
            val strokeColor = androidColor(item["strokeColor"])
            val fillColor = androidColor(item["fillColor"])
            val strokeWidth = (item["strokeWidth"] as? Number)?.toDouble() ?: 2.0

            return when (item["kind"]) {
                "marker" -> {
                    val anchor = item["anchor"] as? Map<*, *>

                    Marker(
                        id,
                        Coordinate.from(item["coordinate"]) ?: return null,
                        item["title"] as? String,
                        item["subtitle"] as? String,
                        androidColor(item["color"]),
                        item["image"] as? String,
                        item["hasContent"] == true,
                        (anchor?.get("x") as? Number)?.toDouble() ?: 0.5,
                        (anchor?.get("y") as? Number)?.toDouble() ?: 1.0,
                        item["cluster"] != false,
                        zIndex,
                    )
                }
                "polyline" -> Polyline(id, Coordinate.list(item["coordinates"]), strokeColor, strokeWidth, zIndex)
                "polygon" -> Polygon(id, Coordinate.list(item["coordinates"]), fillColor, strokeColor, strokeWidth, zIndex)
                "circle" -> Circle(
                    id,
                    Coordinate.from(item["center"]) ?: return null,
                    (item["radius"] as? Number)?.toDouble() ?: 0.0,
                    fillColor,
                    strokeColor,
                    strokeWidth,
                    zIndex,
                )
                else -> null
            }
        }
    }
}

data class MapChanges(val added: List<MapItem>, val updated: List<MapItem>, val removed: List<String>) {
    companion object {
        fun from(value: Any?): MapChanges? {
            val changes = value as? Map<*, *> ?: return null

            return MapChanges(
                (changes["added"] as? List<*>).orEmpty().mapNotNull(MapItem::from),
                (changes["updated"] as? List<*>).orEmpty().mapNotNull(MapItem::from),
                (changes["removed"] as? List<*>).orEmpty().filterIsInstance<String>(),
            )
        }
    }
}

object MapImages {
    /** A marker's `image`, on the main thread: an http(s) or data: URL, or a drawable in the app's resources. */
    fun load(context: Context, source: String, onLoaded: (Bitmap) -> Unit) {
        if (source.contains(':')) return RemoteImageView.loadBitmap(context, source, onLoaded = onLoaded)

        val resourceId = context.resources.getIdentifier(source, "drawable", context.packageName)
        if (resourceId != 0) BitmapFactory.decodeResource(context.resources, resourceId)?.let(onLoaded)
    }
}
