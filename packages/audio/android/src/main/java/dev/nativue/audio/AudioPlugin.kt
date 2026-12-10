package dev.nativue.audio

import android.Manifest
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import dev.nativue.ActivityListener
import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry

/** The players and recorders JS creates (src/index.ts's AudioPlayer and AudioRecorder, by id). */
class AudioPlugin : NativuePlugin, ActivityListener {
    private val mainThread = Handler(Looper.getMainLooper())

    /** On the main thread. */
    private val playersById = mutableMapOf<Int, NativueAudioPlayer>()
    private val recordersById = mutableMapOf<Int, NativueAudioRecorder>()
    private var mixesWithOthers = false
    private var audioFocus: AudioFocus? = null

    override fun register(registry: PluginRegistry) {
        audioFocus = audioFocus ?: AudioFocus(registry.applicationContext) {
            playersById.values.forEach { it.pause() }
            recordersById.values.forEach { it.pause() }
        }

        addMainFunction("audio.createPlayer", registry) { arguments ->
            val id = id(arguments)

            playersById.remove(id)?.release()
            playersById[id] = NativueAudioPlayer(
                registry.applicationContext,
                AudioSource.from(arguments[1]),
                sendEvent = { event, payload ->
                    registry.sendEvent("audio.playerEvent", payload + mapOf("playerId" to id, "type" to event))
                },
                onActivityChange = ::updateAudioFocus,
            )
        }
        addMainFunction("audio.replace", registry) { arguments ->
            playersById[id(arguments)]?.replace(AudioSource.from(arguments[1]))
        }
        addMainFunction("audio.releasePlayer", registry) { arguments ->
            playersById.remove(id(arguments))?.release()
            updateAudioFocus()
        }
        addMainFunction("audio.play", registry) { arguments -> playersById[id(arguments)]?.play() }
        addMainFunction("audio.pause", registry) { arguments -> playersById[id(arguments)]?.pause() }
        addMainFunction("audio.seek", registry) { arguments ->
            playersById[id(arguments)]?.seek((arguments[1] as? Number)?.toDouble() ?: 0.0)
        }
        addMainFunction("audio.set", registry) { arguments ->
            playersById[id(arguments)]?.setOption(arguments[1] as? String ?: "", arguments[2])
        }
        // Android has no silent switch: playsInSilentMode is iOS's.
        addMainFunction("audio.setMode", registry) { arguments ->
            mixesWithOthers = arguments[1] == true
            updateAudioFocus()
        }
        addMainFunction("audio.releaseAll", registry) { releaseAll() }

        registry.addAsyncFunction("audio.record") { arguments, promise ->
            val id = id(arguments)

            mainThread.post {
                try {
                    recordersById.getOrPut(id) { recorder(id, registry) }.record()
                    updateAudioFocus()
                    promise.resolve()
                } catch (error: Exception) {
                    promise.reject("ERR_RECORDING", error.message ?: "The recording couldn't start")
                }
            }
        }
        addMainFunction("audio.pauseRecording", registry) { arguments -> recordersById[id(arguments)]?.pause() }
        registry.addAsyncFunction("audio.stopRecording") { arguments, promise ->
            mainThread.post {
                promise.resolve(recordersById[id(arguments)]?.stop())
                updateAudioFocus()
            }
        }
        addMainFunction("audio.releaseRecorder", registry) { arguments ->
            recordersById.remove(id(arguments))?.release()
            updateAudioFocus()
        }

        registry.addAsyncFunction("audio.getRecordingPermission") { _, promise ->
            promise.resolve(registry.permissions.status(RECORD_AUDIO))
        }
        registry.addAsyncFunction("audio.requestRecordingPermission") { _, promise ->
            registry.permissions.request(RECORD_AUDIO) { promise.resolve(it) }
        }
    }

    // The JS that made them goes with the activity, so they'd play on with no app.
    override fun onActivityDestroyed(activity: ComponentActivity) = releaseAll()

    private fun releaseAll() {
        playersById.values.forEach { it.release() }
        recordersById.values.forEach { it.release() }
        playersById.clear()
        recordersById.clear()
        updateAudioFocus()
    }

    private fun updateAudioFocus() {
        val isInUse = playersById.values.any { it.isActive } || recordersById.values.any { it.isOpen }

        if (isInUse && !mixesWithOthers) audioFocus?.take() else audioFocus?.giveUp()
    }

    private fun recorder(id: Int, registry: PluginRegistry) = NativueAudioRecorder(registry.applicationContext) { state ->
        registry.sendEvent("audio.recorderEvent", state + mapOf("recorderId" to id))
    }

    /** Called from the JS thread; the work happens on the main thread, in order. */
    private fun addMainFunction(name: String, registry: PluginRegistry, function: (List<Any?>) -> Unit) {
        registry.addFunction(name) { arguments ->
            mainThread.post { function(arguments) }
            null
        }
    }

    private fun id(arguments: List<Any?>) = (arguments[0] as Number).toInt()

    private companion object {
        val RECORD_AUDIO = listOf(Manifest.permission.RECORD_AUDIO)
    }
}

/** { uri, headers } from JS; null for none. */
data class AudioSource(val uri: String, val headers: Map<String, String>) {
    companion object {
        fun from(value: Any?): AudioSource? {
            val source = value as? Map<*, *> ?: return null
            val uri = source["uri"] as? String ?: return null
            val headers = (source["headers"] as? Map<*, *>)?.entries?.associate { (name, value) -> "$name" to "$value" }

            return AudioSource(uri, headers ?: emptyMap())
        }
    }
}
