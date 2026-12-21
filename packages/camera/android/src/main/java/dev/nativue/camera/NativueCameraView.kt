package dev.nativue.camera

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.ExifInterface
import android.net.Uri
import android.widget.FrameLayout
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.MirrorMode
import androidx.camera.mlkit.vision.MlKitAnalyzer
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Recording
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.CameraController
import androidx.camera.view.LifecycleCameraController
import androidx.camera.view.PreviewView
import androidx.camera.view.video.AudioConfig
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import dev.nativue.PluginView
import dev.nativue.Promise
import dev.nativue.SendEvent
import java.io.File
import java.util.UUID

/**
 * <CameraView>: CameraX's controller, previewed by a PreviewView. It's bound to the activity's lifecycle while the
 * view is on screen and active, so it stops with the app, and when a screen is pushed over it.
 */
@SuppressLint("ViewConstructor")
class NativueCameraView(
    context: Context,
    private val sendEvent: SendEvent,
    private val register: (Int, NativueCameraView) -> Unit,
) : FrameLayout(context), PluginView {
    private val previewView = PreviewView(context)
    private val controller = LifecycleCameraController(context)
    private val mainExecutor = ContextCompat.getMainExecutor(context)
    // A camera that opens again (flipped, or back from the background) starts with no torch and no zoom.
    private val streamStateObserver = Observer<PreviewView.StreamState> { state ->
        if (state != PreviewView.StreamState.STREAMING) return@Observer

        controller.enableTorch(isTorchOn)
        controller.setLinearZoom(zoom)
        sendEvent("ready", null)
    }
    private var facing = CameraSelector.DEFAULT_BACK_CAMERA
    private var isVideoMode = false
    private var isActive = true
    private var isTorchOn = false
    private var zoom = 0f
    private var barcodeFormats = emptyList<Int>()
    private var barcodeScanner: BarcodeScanner? = null
    private var enabledUseCases = 0
    private var isBound = false
    private var recording: Recording? = null
    private var hasPendingChanges = false

    init {
        setBackgroundColor(Color.BLACK)
        // A TextureView: it clips to rounded corners and moves with the screen, as a SurfaceView doesn't.
        previewView.implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        previewView.controller = controller
        controller.videoCaptureMirrorMode = MirrorMode.MIRROR_MODE_ON_FRONT_ONLY
        addView(previewView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    override fun setProp(key: String, value: Any?) {
        when (key) {
            "cameraId" -> {
                val id = (value as? Number)?.toInt() ?: return

                register(id, this)
                return sendEvent("registered", null)
            }
            "facing" -> facing = if (value == "front") CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
            "flash" -> controller.imageCaptureFlashMode = FLASH_MODES[value] ?: ImageCapture.FLASH_MODE_OFF
            "torch" -> {
                isTorchOn = value == true
                controller.enableTorch(isTorchOn)
            }
            "zoom" -> {
                zoom = (value as? Number)?.toFloat() ?: 0f
                controller.setLinearZoom(zoom)
            }
            "mode" -> isVideoMode = value == "video"
            "active" -> isActive = value != false
            "barcodeTypes" -> {
                val formats = (value as? List<*>).orEmpty().mapNotNull { BARCODE_FORMATS[it] }

                // A template's inline array is a new one on every render: the same formats change nothing.
                if (formats == barcodeFormats) return
                setBarcodeTypes(formats)
            }
            else -> return
        }

        scheduleChanges()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        previewView.previewStreamState.observeForever(streamStateObserver)
        if (barcodeFormats.isNotEmpty() && barcodeScanner == null) setBarcodeTypes(barcodeFormats)
        scheduleChanges()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        previewView.previewStreamState.removeObserver(streamStateObserver)
        recording?.stop()
        unbind()
        barcodeScanner?.close()
        barcodeScanner = null
        controller.clearImageAnalysisAnalyzer()
    }

    private fun scheduleChanges() {
        if (hasPendingChanges) return

        hasPendingChanges = true
        post {
            hasPendingChanges = false
            applyChanges()
        }
    }

    private fun applyChanges() {
        val owner = context as? LifecycleOwner

        if (!isActive || !isAttachedToWindow || owner == null) return unbind()
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            return fail("The camera permission isn't granted")
        }

        val useCases = (if (isVideoMode) CameraController.VIDEO_CAPTURE else CameraController.IMAGE_CAPTURE) or
            (if (barcodeScanner != null) CameraController.IMAGE_ANALYSIS else 0)

        // Changing them stops a recording: they change once it ends.
        if (useCases != enabledUseCases && recording == null) {
            controller.setEnabledUseCases(useCases)
            enabledUseCases = useCases
        }
        // Binding again for another prop would restart the camera.
        if (isBound && controller.cameraSelector == facing) return

        controller.initializationFuture.addListener({
            if (!isActive || !isAttachedToWindow) return@addListener
            if (!controller.hasCamera(facing)) return@addListener fail("This device has no camera")

            controller.cameraSelector = facing
            controller.bindToLifecycle(owner)
            isBound = true
        }, mainExecutor)
    }

    private fun unbind() {
        controller.unbind()
        isBound = false
    }

    private fun fail(message: String) {
        unbind()
        sendEvent("mounterror", mapOf("message" to message))
    }

    private fun setBarcodeTypes(formats: List<Int>) {
        barcodeFormats = formats
        barcodeScanner?.close()
        barcodeScanner = null
        controller.clearImageAnalysisAnalyzer()
        if (formats.isEmpty()) return

        val options = BarcodeScannerOptions.Builder()
            .setBarcodeFormats(formats.first(), *formats.drop(1).toIntArray())
            .build()
        val scanner = BarcodeScanning.getClient(options)

        barcodeScanner = scanner
        // Its positions are the preview's: what the user sees, in pixels.
        val analyzer = MlKitAnalyzer(listOf(scanner), ImageAnalysis.COORDINATE_SYSTEM_VIEW_REFERENCED, mainExecutor) { result ->
            result.getValue(scanner)?.forEach(::sendBarcode)
        }

        controller.setImageAnalysisAnalyzer(mainExecutor, analyzer)
    }

    private fun sendBarcode(barcode: Barcode) {
        val type = BARCODE_FORMATS.entries.firstOrNull { it.value == barcode.format }?.key ?: return
        val data = barcode.rawValue ?: return
        val bounds = barcode.boundingBox ?: return
        val density = resources.displayMetrics.density

        sendEvent(
            "barcodescanned",
            mapOf(
                "type" to type,
                "data" to data,
                "bounds" to mapOf(
                    "x" to bounds.left / density,
                    "y" to bounds.top / density,
                    "width" to bounds.width() / density,
                    "height" to bounds.height() / density,
                ),
                "cornerPoints" to barcode.cornerPoints.orEmpty().map { mapOf("x" to it.x / density, "y" to it.y / density) },
            ),
        )
    }

    // The controller mirrors front camera photos, as the preview is.
    fun takePicture(promise: Promise) {
        if (isVideoMode) return promise.reject("ERR_UNAVAILABLE", "takePicture needs mode 'picture'")

        val file = newFile("jpg")
        val options = ImageCapture.OutputFileOptions.Builder(file).build()

        try {
            controller.takePicture(options, mainExecutor, object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(output: ImageCapture.OutputFileResults) = promise.resolve(describePhoto(file))

                override fun onError(exception: ImageCaptureException) =
                    promise.reject("ERR_UNAVAILABLE", exception.message ?: "The photo wasn't taken")
            })
        } catch (error: IllegalStateException) {
            promise.reject("ERR_UNAVAILABLE", error.message ?: "The camera isn't running")
        }
    }

    @SuppressLint("MissingPermission")
    fun recordVideo(maxDuration: Double, mute: Boolean, promise: Promise) {
        if (!isVideoMode) return promise.reject("ERR_UNAVAILABLE", "recordVideo needs mode 'video'")
        if (recording != null) return promise.reject("ERR_UNAVAILABLE", "This CameraView is already recording")

        val file = newFile("mp4")
        val options = FileOutputOptions.Builder(file).setDurationLimitMillis((maxDuration * 1000).toLong()).build()
        val withAudio = !mute &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

        try {
            recording = controller.startRecording(options, AudioConfig.create(withAudio), mainExecutor) { event ->
                if (event !is VideoRecordEvent.Finalize) return@startRecording

                recording = null
                scheduleChanges()
                // Reaching the limit, or the camera stopping, still saves what was recorded.
                if (!event.hasError() || event.error in SAVING_ERRORS) promise.resolve(mapOf("uri" to Uri.fromFile(file).toString()))
                else promise.reject("ERR_UNAVAILABLE", event.cause?.message ?: "The video wasn't recorded")
            }
        } catch (error: IllegalStateException) {
            promise.reject("ERR_UNAVAILABLE", error.message ?: "The camera isn't running")
        }
    }

    fun stopRecording() {
        recording?.stop()
    }

    private fun newFile(extension: String): File {
        val directory = File(context.cacheDir, "nativue-camera").apply { mkdirs() }

        return File(directory, "${UUID.randomUUID()}.$extension")
    }

    /** Its size as shown: CameraX writes the orientation in EXIF, where 5 to 8 turn it a quarter. */
    private fun describePhoto(file: File): Map<String, Any> {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        val orientation = ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        val isTurned = orientation in 5..8

        BitmapFactory.decodeFile(file.path, bounds)

        return mapOf(
            "uri" to Uri.fromFile(file).toString(),
            "width" to if (isTurned) bounds.outHeight else bounds.outWidth,
            "height" to if (isTurned) bounds.outWidth else bounds.outHeight,
        )
    }

    private companion object {
        val FLASH_MODES = mapOf("on" to ImageCapture.FLASH_MODE_ON, "auto" to ImageCapture.FLASH_MODE_AUTO)
        val SAVING_ERRORS = setOf(VideoRecordEvent.Finalize.ERROR_DURATION_LIMIT_REACHED, VideoRecordEvent.Finalize.ERROR_SOURCE_INACTIVE)
        val BARCODE_FORMATS = mapOf(
            "aztec" to Barcode.FORMAT_AZTEC,
            "codabar" to Barcode.FORMAT_CODABAR,
            "code39" to Barcode.FORMAT_CODE_39,
            "code93" to Barcode.FORMAT_CODE_93,
            "code128" to Barcode.FORMAT_CODE_128,
            "datamatrix" to Barcode.FORMAT_DATA_MATRIX,
            "ean8" to Barcode.FORMAT_EAN_8,
            "ean13" to Barcode.FORMAT_EAN_13,
            "itf14" to Barcode.FORMAT_ITF,
            "pdf417" to Barcode.FORMAT_PDF417,
            "qr" to Barcode.FORMAT_QR_CODE,
            "upc_a" to Barcode.FORMAT_UPC_A,
            "upc_e" to Barcode.FORMAT_UPC_E,
        )
    }
}
