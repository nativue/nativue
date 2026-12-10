package dev.nativue.audio

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory

/**
 * An ExoPlayer driven by JS's AudioPlayer: what it does goes back as events (playingChange,
 * statusChange, timeUpdate, playToEnd). On the main thread.
 */
@OptIn(UnstableApi::class)
class NativueAudioPlayer(
    private val context: Context,
    source: AudioSource?,
    private val sendEvent: (event: String, payload: Map<String, Any?>) -> Unit,
    /** It started or stopped wanting to play: AudioPlugin takes the audio focus, or gives it up. */
    private val onActivityChange: () -> Unit,
) {
    // Pauses when headphones come out. The audio focus is AudioPlugin's, for all the app's players: one
    // playing doesn't pause another.
    private val player: ExoPlayer = ExoPlayer.Builder(context)
        .setAudioAttributes(audioAttributes, false)
        .setHandleAudioBecomingNoisy(true)
        .build()

    /** Playing, or about to (buffering). */
    val isActive: Boolean
        get() = player.playWhenReady && player.playbackState != Player.STATE_ENDED && player.playbackState != Player.STATE_IDLE

    private val mainThread = Handler(Looper.getMainLooper())
    private var volume = 1f
    private var muted = false
    private var timeUpdateEventInterval = 1.0
    private var lastStatus = "idle"

    private val sendTimeUpdate = object : Runnable {
        override fun run() {
            sendEvent("timeUpdate", mapOf("currentTime" to player.currentPosition / 1000.0))
            mainThread.postDelayed(this, (timeUpdateEventInterval * 1000).toLong())
        }
    }

    init {
        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                sendEvent("playingChange", mapOf("playing" to isPlaying))
                updateTimeUpdates()
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = onActivityChange()

            override fun onPlaybackStateChanged(state: Int) {
                onActivityChange()
                when (state) {
                    Player.STATE_BUFFERING -> sendStatus("loading")
                    Player.STATE_READY -> sendStatus("readyToPlay")
                    Player.STATE_ENDED -> if (player.mediaItemCount > 0) sendEvent("playToEnd", emptyMap())
                }
            }

            // With loop on, each time it starts over.
            override fun onPositionDiscontinuity(
                oldPosition: Player.PositionInfo,
                newPosition: Player.PositionInfo,
                reason: Int,
            ) {
                if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION) sendEvent("playToEnd", emptyMap())
            }

            override fun onPlayerError(error: PlaybackException) {
                sendStatus("error", error.message ?: "The sound can't play")
            }
        })
        replace(source)
    }

    fun replace(source: AudioSource?) {
        if (source == null) {
            player.clearMediaItems()

            return sendStatus("idle")
        }

        val httpDataSource = DefaultHttpDataSource.Factory().setDefaultRequestProperties(source.headers)
        val mediaSource = DefaultMediaSourceFactory(DefaultDataSource.Factory(context, httpDataSource))
            .createMediaSource(MediaItem.fromUri(source.uri))

        // Still true once the last one played to the end: the new one would start on its own.
        player.playWhenReady = isActive
        player.setMediaSource(mediaSource)
        player.prepare()
        sendStatus("loading")
    }

    fun play() {
        if (player.playbackState == Player.STATE_ENDED) player.seekTo(0)
        player.play()
    }

    fun pause() = player.pause()

    fun seek(seconds: Double) = player.seekTo((seconds * 1000).toLong())

    fun setOption(option: String, value: Any?) {
        when (option) {
            "loop" -> player.repeatMode = if (value == true) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
            "muted" -> {
                muted = value == true
                player.volume = if (muted) 0f else volume
            }
            "volume" -> {
                volume = (value as? Number)?.toFloat() ?: 1f
                if (!muted) player.volume = volume
            }
            "playbackRate" -> player.playbackParameters = PlaybackParameters((value as? Number)?.toFloat() ?: 1f)
            "timeUpdateEventInterval" -> {
                timeUpdateEventInterval = (value as? Number)?.toDouble() ?: 1.0
                updateTimeUpdates()
            }
        }
    }

    fun release() {
        mainThread.removeCallbacks(sendTimeUpdate)
        player.release()
    }

    /** `currentTime` for JS, every `timeUpdateEventInterval` seconds while it plays. */
    private fun updateTimeUpdates() {
        mainThread.removeCallbacks(sendTimeUpdate)
        if (player.isPlaying && timeUpdateEventInterval > 0) mainThread.post(sendTimeUpdate)
    }

    private companion object {
        val audioAttributes: AudioAttributes =
            AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build()
    }

    private fun sendStatus(status: String, error: String? = null) {
        if (status == lastStatus && error == null) return

        lastStatus = status
        val duration = player.duration.takeIf { it != C.TIME_UNSET }?.let { it / 1000.0 } ?: 0.0

        sendEvent("statusChange", mapOf("status" to status, "error" to error, "duration" to duration))
    }
}
