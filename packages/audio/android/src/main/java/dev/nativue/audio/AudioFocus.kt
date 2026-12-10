package dev.nativue.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build

/**
 * The app's audio focus, held while any of its players plays or a recording is open, as iOS's shared
 * session: other apps' sound stops, then comes back once it's given up. Losing it to a call or another
 * app calls onLoss.
 */
class AudioFocus(context: Context, private val onLoss: () -> Unit) {
    private val audioManager = context.getSystemService(AudioManager::class.java)
    private var hasFocus = false

    private val listener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) onLoss()
        if (change == AudioManager.AUDIOFOCUS_LOSS) hasFocus = false
    }

    private val request = if (Build.VERSION.SDK_INT >= 26) {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build(),
            )
            .setOnAudioFocusChangeListener(listener)
            .build()
    } else {
        null
    }

    fun take() {
        if (hasFocus) return

        val result = if (Build.VERSION.SDK_INT >= 26) {
            audioManager.requestAudioFocus(request!!)
        } else {
            @Suppress("DEPRECATION")
            audioManager.requestAudioFocus(listener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
        }

        hasFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    fun giveUp() {
        if (!hasFocus) return

        hasFocus = false
        if (Build.VERSION.SDK_INT >= 26) {
            audioManager.abandonAudioFocusRequest(request!!)
        } else {
            @Suppress("DEPRECATION")
            audioManager.abandonAudioFocus(listener)
        }
    }
}
