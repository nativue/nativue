package dev.nativue.video

import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import dev.nativue.ActivityListener
import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry

/** The players JS creates (src/index.ts's VideoPlayer, by id) and <VideoView>, which shows one. */
class VideoPlugin : NativuePlugin, ActivityListener {
    private val mainThread = Handler(Looper.getMainLooper())

    /** On the main thread. */
    private val playersById = mutableMapOf<Int, NativueVideoPlayer>()

    override fun register(registry: PluginRegistry) {
        registry.addView("VideoView") { sendEvent ->
            NativueVideoView(registry.activity ?: registry.applicationContext, sendEvent) { id -> playersById[id] }
        }

        addPlayerFunction("video.create", registry) { id, arguments ->
            playersById.remove(id)?.release()
            playersById[id] = NativueVideoPlayer(registry.applicationContext, VideoSource.from(arguments[1])) { event, payload ->
                registry.sendEvent("video.event", payload + mapOf("playerId" to id, "type" to event))
            }
        }
        addPlayerFunction("video.replace", registry) { id, arguments ->
            playersById[id]?.replace(VideoSource.from(arguments[1]))
        }
        addPlayerFunction("video.release", registry) { id, _ -> playersById.remove(id)?.release() }
        registry.addFunction("video.releaseAll") {
            mainThread.post { releaseAll() }
            null
        }
        addPlayerFunction("video.play", registry) { id, _ -> playersById[id]?.play() }
        addPlayerFunction("video.pause", registry) { id, _ -> playersById[id]?.pause() }
        addPlayerFunction("video.seek", registry) { id, arguments ->
            playersById[id]?.seek((arguments[1] as? Number)?.toDouble() ?: 0.0)
        }
        addPlayerFunction("video.set", registry) { id, arguments ->
            playersById[id]?.setOption(arguments[1] as? String ?: "", arguments[2])
        }
    }

    // The JS that made them goes with the activity, so they'd play on with no app.
    override fun onActivityDestroyed(activity: ComponentActivity) = releaseAll()

    private fun releaseAll() {
        playersById.values.forEach { it.release() }
        playersById.clear()
    }

    /** Called from the JS thread; ExoPlayer lives on the main thread, so the work goes there, in order. */
    private fun addPlayerFunction(name: String, registry: PluginRegistry, function: (Int, List<Any?>) -> Unit) {
        registry.addFunction(name) { arguments ->
            val id = (arguments[0] as Number).toInt()

            mainThread.post { function(id, arguments) }
            null
        }
    }
}

/** { uri, headers } from JS; null for none. */
data class VideoSource(val uri: String, val headers: Map<String, String>) {
    companion object {
        fun from(value: Any?): VideoSource? {
            val source = value as? Map<*, *> ?: return null
            val uri = source["uri"] as? String ?: return null
            val headers = (source["headers"] as? Map<*, *>)?.entries?.associate { (name, value) -> "$name" to "$value" }

            return VideoSource(uri, headers ?: emptyMap())
        }
    }
}
