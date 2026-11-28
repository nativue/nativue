package dev.nativue.maps

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry
import dev.nativue.Promise
import dev.nativue.SendEvent
import java.lang.ref.WeakReference

/**
 * <MapView> (src/index.ts): a NativueMap view that holds the provider's map, and the marker contents
 * drawn into images under it. The provider comes from maps({ provider }) in nativue.config.ts, through
 * the nativue_maps_provider string.
 */
class MapsPlugin : NativuePlugin {
    private val mainThread = Handler(Looper.getMainLooper())
    private val mapsById = mutableMapOf<Int, WeakReference<MapContainerView>>()

    override fun register(registry: PluginRegistry) {
        registry.addView("NativueMap") { sendEvent ->
            MapContainerView(registry.requireActivity(), sendEvent) { mapId, map -> mapsById[mapId] = WeakReference(map) }
        }

        registry.addView("NativueMapMarkerContent") { MarkerContentView(registry.requireActivity()) }

        addFunction(registry, "maps.animateCamera") { arguments, provider, promise ->
            provider.animateCamera(MapCameraUpdate.from(arguments[1]), (arguments[2] as? Number)?.toLong() ?: 500)
            promise.resolve()
        }

        addFunction(registry, "maps.fitToCoordinates") { arguments, provider, promise ->
            val padding = arguments[2] as? Map<*, *> ?: emptyMap<String, Any?>()
            val edge = { side: String -> (padding[side] as? Number)?.toDouble() ?: 0.0 }

            provider.fit(
                Coordinate.list(arguments[1]),
                EdgePadding(edge("top"), edge("right"), edge("bottom"), edge("left")),
                arguments[3] != false,
            )
            promise.resolve()
        }

        // The map left the screen: what <MapView> unmounting tells native, so the provider frees its map now.
        registry.addFunction("maps.release") { arguments ->
            val mapId = (arguments[0] as? Number)?.toInt()

            mainThread.post { mapsById.remove(mapId)?.get()?.destroy() }
            null
        }

        registry.addFunction("maps.releaseAll") {
            mainThread.post {
                mapsById.values.forEach { it.get()?.destroy() }
                mapsById.clear()
            }
            null
        }

        registry.addFunction("maps.hasLocationPermission") {
            val context = registry.applicationContext

            listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
                .any { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
        }

        addFunction(registry, "maps.getCamera") { _, provider, promise -> promise.resolve(provider.camera.map) }
    }

    /** Runs on the main thread, with the map whose id is the first argument. */
    private fun addFunction(
        registry: PluginRegistry,
        name: String,
        function: (arguments: List<Any?>, provider: MapProvider, promise: Promise) -> Unit,
    ) {
        registry.addAsyncFunction(name) { arguments, promise ->
            mainThread.post {
                val provider = mapsById[(arguments[0] as? Number)?.toInt()]?.get()?.provider
                    ?: return@post promise.reject("ERR_UNAVAILABLE", "The map is no longer on screen")

                function(arguments, provider, promise)
            }
        }
    }
}

class MapContainerView(
    context: Context,
    private val sendEvent: SendEvent,
    private val register: (mapId: Int, map: MapContainerView) -> Unit,
) : ViewGroup(context), dev.nativue.PluginView {
    /** The package nativue.config.ts names; null when it names none for Android. */
    private val providerName = string("nativue_maps_provider")
    /** null: that package isn't a map provider, and JavaScript says so. */
    val provider: MapProvider? = providerName?.let { MapProviders.makersByName[it]?.make(context) }
    private var hasClusterContent = false
    private var isDestroyed = false

    init {
        provider?.events = MapEvents(sendEvent) { counts ->
            if (hasClusterContent) sendEvent("clustercounts", mapOf("counts" to counts))
        }
        // Nativue adds the contents at their index among themselves: the map, last, draws on top.
        provider?.view?.let(::addView)
    }

    private fun reportMissingProvider(key: String) {
        if (key == "mapId") sendEvent("registered", mapOf("provider" to "", "unsupported" to emptyList<String>(), "missingProvider" to (providerName ?: "")))
    }

    private fun string(name: String): String? {
        val resourceId = resources.getIdentifier(name, "string", context.packageName)

        return if (resourceId == 0) null else resources.getString(resourceId)
    }

    override fun setProp(key: String, value: Any?) {
        val provider = provider ?: return reportMissingProvider(key)

        when (key) {
            "mapId" -> {
                register((value as? Number)?.toInt() ?: 0, this)
                sendEvent(
                    "registered",
                    mapOf("provider" to providerName, "unsupported" to provider.unsupportedProps, "missingProvider" to null),
                )
            }
            "changes" -> MapChanges.from(value)?.let(provider::apply)
            "clustering" -> provider.setProp(key, MapClustering.from(value))
            "initialCamera" -> provider.setProp(key, MapCameraUpdate.from(value))
            "hasClusterContent" -> hasClusterContent = value == true
            else -> provider.setProp(key, value)
        }
    }

    // Nativue places the contents; the map fills the view.
    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        val mapView = provider?.view ?: return

        mapView.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
        mapView.layout(0, 0, width, height)
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        // Off screen for good when its activity goes; a screen pushed over it comes back.
        if ((context as? android.app.Activity)?.isFinishing == true) destroy()
    }

    /** Once: when <MapView> unmounts, or its activity finishes first. */
    internal fun destroy() {
        if (isDestroyed) return

        isDestroyed = true
        provider?.destroy()
    }

    internal fun contentDrawn(content: MarkerContentView, image: Bitmap) {
        val provider = provider ?: return

        content.markerId?.let { provider.setContentImage(image, it) }
        content.clusterCount?.let { provider.setClusterImage(image, it) }
    }
}

/** A marker's or cluster's Vue content: drawn into an image once its views settle, again when they render. */
class MarkerContentView(context: Context) : dev.nativue.ContainerView(context), dev.nativue.PluginView {
    internal var markerId: String? = null
        private set
    internal var clusterCount: Int? = null
        private set
    private var isDrawScheduled = false

    init {
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    override fun setProp(key: String, value: Any?) {
        when (key) {
            "markerId" -> markerId = value as? String
            "clusterCount" -> clusterCount = (value as? Number)?.toInt()
        }
        scheduleDraw()
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        scheduleDraw()
    }

    // After the batch of changes it came with is laid out.
    private fun scheduleDraw() {
        if (isDrawScheduled) return

        isDrawScheduled = true
        post {
            isDrawScheduled = false
            drawImage()
        }
    }

    private fun drawImage() {
        val map = parent as? MapContainerView ?: return
        if (width == 0 || height == 0) return

        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        draw(Canvas(bitmap))
        map.contentDrawn(this, bitmap)
    }
}
