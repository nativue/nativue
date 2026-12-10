package dev.nativue.video

import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import dev.nativue.PluginView
import dev.nativue.SendEvent

/**
 * <VideoView>: a PlayerView showing a player, with the system's controls. Its fullscreen button moves the
 * player to a dialog that covers the screen, the system bars hidden, and back.
 */
@OptIn(UnstableApi::class)
class NativueVideoView(
    context: Context,
    private val sendEvent: SendEvent,
    private val playerWithId: (Int) -> NativueVideoPlayer?,
) : FrameLayout(context), PluginView {
    private val playerView = PlayerView(context)
    private var fullscreenDialog: Dialog? = null
    private var fullscreenView: PlayerView? = null

    init {
        playerView.setShutterBackgroundColor(Color.TRANSPARENT)
        playerView.setFullscreenButtonClickListener { isFullscreen -> if (isFullscreen) enterFullscreen() else exitFullscreen() }
        addView(playerView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    override fun setProp(key: String, value: Any?) {
        when (key) {
            "playerId" -> playerView.player = (value as? Number)?.toInt()?.let(playerWithId)?.player
            "nativeControls" -> playerView.useController = value != false
            "contentFit" -> playerView.resizeMode = when (value) {
                "cover" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                "fill" -> AspectRatioFrameLayout.RESIZE_MODE_FILL
                else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
            }
        }
    }

    override fun onDetachedFromWindow() {
        exitFullscreen()
        super.onDetachedFromWindow()
    }

    private fun enterFullscreen() {
        val player = playerView.player

        if (fullscreenDialog != null || player == null) return

        val fullscreenView = PlayerView(context).apply {
            setShutterBackgroundColor(Color.BLACK)
            resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
            setFullscreenButtonState(true)
            setFullscreenButtonClickListener { exitFullscreen() }
        }
        val dialog = Dialog(context, android.R.style.Theme_Black_NoTitleBar_Fullscreen).apply {
            setContentView(fullscreenView, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            setOnDismissListener { exitFullscreen() }
        }

        fullscreenDialog = dialog
        this.fullscreenView = fullscreenView
        PlayerView.switchTargetView(player, playerView, fullscreenView)
        dialog.show()
        dialog.window?.let { window ->
            WindowCompat.getInsetsController(window, fullscreenView).apply {
                hide(WindowInsetsCompat.Type.systemBars())
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        }
        sendEvent("fullscreenenter", null)
    }

    private fun exitFullscreen() {
        val dialog = fullscreenDialog ?: return
        val fullscreenView = fullscreenView

        fullscreenDialog = null
        this.fullscreenView = null
        fullscreenView?.player?.let { PlayerView.switchTargetView(it, fullscreenView, playerView) }
        playerView.setFullscreenButtonState(false)
        dialog.dismiss()
        sendEvent("fullscreenexit", null)
    }
}
