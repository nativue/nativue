package dev.nativue.audio

import android.content.Context
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.io.File
import java.util.UUID

/**
 * A MediaRecorder driven by JS's AudioRecorder: its state goes back as events, every half second
 * while it records. A recording is open from the first record() to stop(). On the main thread.
 */
class NativueAudioRecorder(
    private val context: Context,
    private val sendState: (state: Map<String, Any?>) -> Unit,
) {
    private val mainThread = Handler(Looper.getMainLooper())
    private var recorder: MediaRecorder? = null
    private var file: File? = null
    private var isRecording = false
    // MediaRecorder doesn't say how long it recorded: what it had at the last pause, plus since then.
    private var recordedBeforeResume = 0L
    private var resumedAt = 0L

    private val sendTime = object : Runnable {
        override fun run() {
            sendCurrentState()
            mainThread.postDelayed(this, 500)
        }
    }

    /** From the first record() to stop(). */
    val isOpen: Boolean
        get() = recorder != null

    fun record() {
        if (isRecording) return

        val recorder = recorder

        if (recorder == null) open() else recorder.resume()
        isRecording = true
        resumedAt = SystemClock.elapsedRealtime()
        mainThread.removeCallbacks(sendTime)
        mainThread.post(sendTime)
    }

    fun pause() {
        if (!isRecording) return

        recorder?.pause()
        recordedBeforeResume = recordedMillis()
        isRecording = false
        mainThread.removeCallbacks(sendTime)
        sendCurrentState()
    }

    /** The recording's file, as a file:// URI; null when it holds nothing (stopped right away). */
    fun stop(): String? {
        val file = file ?: return null
        val currentTime = recordedMillis() / 1000.0
        val hasRecording = close()

        sendState(mapOf("isRecording" to false, "currentTime" to currentTime))
        if (!hasRecording) file.delete()

        return if (hasRecording) Uri.fromFile(file).toString() else null
    }

    fun release() {
        close()
    }

    private fun open() {
        val directory = File(context.cacheDir, "nativue-audio").apply { mkdirs() }
        val file = File(directory, "recording-${UUID.randomUUID()}.m4a")
        val recorder = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()

        try {
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC)
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            recorder.setAudioSamplingRate(44_100)
            recorder.setAudioChannels(1)
            recorder.setAudioEncodingBitRate(128_000)
            recorder.setOutputFile(file.absolutePath)
            recorder.prepare()
            recorder.start()
        } catch (error: Exception) {
            recorder.release()
            file.delete()
            throw error
        }

        this.recorder = recorder
        this.file = file
        recordedBeforeResume = 0
    }

    /** false when the recording holds nothing: MediaRecorder throws then. */
    private fun close(): Boolean {
        val recorder = recorder ?: return false
        val hasRecording = runCatching { recorder.stop() }.isSuccess

        recorder.release()
        this.recorder = null
        file = null
        isRecording = false
        mainThread.removeCallbacks(sendTime)

        return hasRecording
    }

    private fun recordedMillis(): Long =
        recordedBeforeResume + if (isRecording) SystemClock.elapsedRealtime() - resumedAt else 0

    private fun sendCurrentState() {
        sendState(mapOf("isRecording" to isRecording, "currentTime" to recordedMillis() / 1000.0))
    }
}
