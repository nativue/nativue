package dev.nativue.camera

import android.Manifest
import android.os.Handler
import android.os.Looper
import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry
import dev.nativue.Promise
import java.lang.ref.WeakReference

/**
 * <CameraView> (src/index.ts), the commands its methods send to the view whose component gave it that id,
 * and the camera's and microphone's permissions.
 */
class CameraPlugin : NativuePlugin {
    private val mainThread = Handler(Looper.getMainLooper())
    /** On the main thread. */
    private val camerasById = mutableMapOf<Int, WeakReference<NativueCameraView>>()

    override fun register(registry: PluginRegistry) {
        registry.addView("CameraView") { sendEvent ->
            NativueCameraView(registry.activity ?: registry.applicationContext, sendEvent) { id, camera ->
                camerasById.values.removeAll { it.get() == null }
                camerasById[id] = WeakReference(camera)
            }
        }

        registry.addAsyncFunction("camera.takePicture") { arguments, promise ->
            onCamera(arguments[0], promise) { it.takePicture(promise) }
        }

        registry.addAsyncFunction("camera.recordVideo") { arguments, promise ->
            val maxDuration = (arguments[1] as Number).toDouble()
            val mute = arguments[2] as Boolean

            onCamera(arguments[0], promise) { it.recordVideo(maxDuration, mute, promise) }
        }

        registry.addAsyncFunction("camera.stopRecording") { arguments, promise ->
            onCamera(arguments[0], promise) {
                it.stopRecording()
                promise.resolve(null)
            }
        }

        addPermission(registry, "camera.getPermission", "camera.requestPermission", Manifest.permission.CAMERA)
        addPermission(
            registry,
            "camera.getMicrophonePermission",
            "camera.requestMicrophonePermission",
            Manifest.permission.RECORD_AUDIO,
        )
    }

    private fun addPermission(registry: PluginRegistry, get: String, request: String, permission: String) {
        registry.addAsyncFunction(get) { _, promise -> promise.resolve(registry.permissions.status(listOf(permission))) }

        registry.addAsyncFunction(request) { _, promise ->
            registry.permissions.request(listOf(permission)) { promise.resolve(it) }
        }
    }

    private fun onCamera(id: Any?, promise: Promise, action: (NativueCameraView) -> Unit) {
        mainThread.post {
            val camera = camerasById[(id as Number).toInt()]?.get()

            if (camera == null) promise.reject("ERR_UNAVAILABLE", "That CameraView isn't on screen")
            else action(camera)
        }
    }
}
