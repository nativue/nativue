package dev.nativue.video

import android.app.Dialog
import android.app.PictureInPictureParams
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Rational
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.ViewTreeObserver
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.activity.ComponentActivity
import androidx.annotation.OptIn
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import dev.nativue.PluginView
import dev.nativue.SendEvent
import java.lang.ref.WeakReference
import java.util.WeakHashMap

/**
 * <VideoView>: a PlayerView showing a player, with the system's controls. Its fullscreen button moves the
 * player to a dialog that covers the screen, the system bars hidden, and back. With
 * allowsPictureInPicture, leaving the app while it plays keeps it playing in a corner: Android shrinks
 * the whole activity, so the video covers it meanwhile.
 */
@OptIn(UnstableApi::class)
class NativueVideoView(
    context: Context,
    private val sendEvent: SendEvent,
    private val playerWithId: (Int) -> NativueVideoPlayer?,
) : FrameLayout(context), PluginView {
    private val playerView = PlayerView(context)
    /** The one JS gave; shown by playerView, or by the fullscreen or covering view meanwhile. */
    private var player: Player? = null
    private var fullscreenDialog: Dialog? = null
    private var fullscreenView: PlayerView? = null
    private var allowsPictureInPicture = false
    private var isListeningToActivity = false
    /** Over the activity while it's a picture in picture window, with the player's view inside. */
    private var cover: FrameLayout? = null
    private var coveringView: PlayerView? = null
    private val activity get() = context as? ComponentActivity
    /**
     * Copied as the user leaves, before the window shrinks, with when: the cover shows it until the
     * video draws. Stale when no window opened (a link on Android 8 to 11).
     */
    private var frameWhenLeaving: Pair<Bitmap, Long>? = null
    private val userLeavesApp = Runnable { enterPictureInPicture() }
    /**
     * Android 12+: the system enters picture in picture as the activity pauses, with no leave hint; the
     * shrinking window shows this view, cropped to the video, until the cover is on.
     */
    private val activityPauses = object : DefaultLifecycleObserver {
        override fun onPause(owner: LifecycleOwner) {
            if (Build.VERSION.SDK_INT < 31 || pictureInPictureOwner?.get() !== this@NativueVideoView) return

            playerView.hideController()
            copyLastFrame { frame ->
                if (frame != null && cover == null) frameWhenLeaving = frame to SystemClock.uptimeMillis()
            }
        }
    }
    private val pictureInPictureModeChanged = Consumer<PictureInPictureModeChangedInfo> { info ->
        if (!info.isInPictureInPictureMode) uncoverActivity() else if (pictureInPictureOwner?.get() === this) coverActivity()
    }
    private val playingChanged = object : Player.Listener {
        // The video that started last goes to the window.
        override fun onIsPlayingChanged(isPlaying: Boolean) = updateOwner(claims = isPlaying)
    }
    // Scrolling moves the video without a layout: where the window grows from.
    private val scrolled = ViewTreeObserver.OnScrollChangedListener { updateOwner() }
    private var firstFrameListener: Player.Listener? = null

    init {
        playerView.setShutterBackgroundColor(Color.TRANSPARENT)
        playerView.setFullscreenButtonClickListener { isFullscreen -> if (isFullscreen) enterFullscreen() else exitFullscreen() }
        // Where the video is, for the window to shrink from.
        playerView.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> updateOwner() }
        addView(playerView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    override fun setProp(key: String, value: Any?) {
        when (key) {
            "playerId" -> setPlayer((value as? Number)?.toInt()?.let(playerWithId)?.player)
            "nativeControls" -> playerView.useController = value != false
            "contentFit" -> playerView.resizeMode = when (value) {
                "cover" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                "fill" -> AspectRatioFrameLayout.RESIZE_MODE_FILL
                else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
            }
            "allowsPictureInPicture" -> {
                allowsPictureInPicture = value == true
                listenToActivity(isAttachedToWindow && allowsPictureInPicture)
            }
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        player?.addListener(playingChanged)
        listenToActivity(allowsPictureInPicture)
    }

    // A player can outlive its views (createVideoPlayer): none stays registered on it.
    override fun onDetachedFromWindow() {
        exitFullscreen()
        uncoverActivity()
        listenToActivity(false)
        player?.removeListener(playingChanged)
        super.onDetachedFromWindow()
    }

    private fun setPlayer(player: Player?) {
        this.player?.removeListener(playingChanged)
        this.player = player
        if (isAttachedToWindow) player?.addListener(playingChanged)
        (fullscreenView ?: coveringView ?: playerView).player = player
        updateOwner(claims = player?.isPlaying == true)
    }

    private fun listenToActivity(listens: Boolean) {
        val activity = activity ?: return

        if (Build.VERSION.SDK_INT < 26 || listens == isListeningToActivity) return

        isListeningToActivity = listens
        if (listens) {
            listeningViews[this] = Unit
            activity.addOnUserLeaveHintListener(userLeavesApp)
            activity.addOnPictureInPictureModeChangedListener(pictureInPictureModeChanged)
            activity.lifecycle.addObserver(activityPauses)
            viewTreeObserver.addOnScrollChangedListener(scrolled)
        } else {
            listeningViews.remove(this)
            activity.removeOnUserLeaveHintListener(userLeavesApp)
            activity.removeOnPictureInPictureModeChangedListener(pictureInPictureModeChanged)
            activity.lifecycle.removeObserver(activityPauses)
            viewTreeObserver.removeOnScrollChangedListener(scrolled)
        }
        updateOwner(claims = player?.isPlaying == true)
    }

    /** Playing, shown and allowed: what leaving the app takes to a picture in picture window. */
    private fun isPictureInPictureCandidate() =
        isListeningToActivity && isShown && player?.isPlaying == true

    /**
     * The window's video: the candidate that started playing last (claims), or, when the owner stops
     * being one, another candidate. Then, on Android 12+, the activity's params.
     */
    private fun updateOwner(claims: Boolean = false) {
        val owner = pictureInPictureOwner?.get()
        val isCandidate = isPictureInPictureCandidate()

        if (activity?.isInPictureInPictureMode == true) return
        if (isCandidate && (claims || owner == null || !owner.isPictureInPictureCandidate())) {
            pictureInPictureOwner = WeakReference(this)
        } else if (owner === this && !isCandidate) {
            pictureInPictureOwner = listeningViews.keys.firstOrNull { it.isPictureInPictureCandidate() }?.let(::WeakReference)
        }
        updateAutoEnter()
    }

    /**
     * Android 12+: the system enters picture in picture itself when the user goes home, the window
     * growing out of the video's place, and not when the app opens another (a link, the share sheet).
     */
    private fun updateAutoEnter() {
        val activity = activity ?: return
        val owner = pictureInPictureOwner?.get()

        if (Build.VERSION.SDK_INT < 31) return
        if (owner != null) owner.setPictureInPictureParams(activity, autoEnter = true)
        else setPictureInPictureParams(activity, autoEnter = false)
    }

    /**
     * Only when they change: layout passes come often, also during the transition, which a new set of
     * params interrupts. The hint is the video's own bounds, of the window's shape.
     */
    private fun setPictureInPictureParams(activity: ComponentActivity, autoEnter: Boolean) {
        if (Build.VERSION.SDK_INT < 31) return

        val videoView = playerView.videoSurfaceView ?: playerView
        val videoBounds = Rect().also { videoView.getGlobalVisibleRect(it) }
        val aspectRatio = player?.let(::aspectRatio) ?: Rational(16, 9)
        val params = Triple(autoEnter, videoBounds, aspectRatio)

        // Per activity: a recreated one has none yet.
        if (params == lastPictureInPictureParams[activity]) return

        lastPictureInPictureParams[activity] = params
        // Throws without the plugin's pictureInPicture, which lets the activity do it.
        runCatching {
            activity.setPictureInPictureParams(
                PictureInPictureParams.Builder()
                    .setAutoEnterEnabled(autoEnter)
                    .setAspectRatio(aspectRatio)
                    .setSourceRectHint(videoBounds)
                    .build(),
            )
        }
    }

    /**
     * Android 8 to 11: the user leaves the app while it plays. Covered first, so the window shrinks
     * already showing only the video.
     */
    // ponytail: these versions also tell when the app opens another (a link, the share sheet), which
    // enters it too; track the app's own startActivity calls if that bites.
    private fun enterPictureInPicture() {
        val activity = activity
        val player = player

        if (Build.VERSION.SDK_INT !in 26..30 || activity == null || player == null) return
        if (pictureInPictureOwner?.get() !== this || !isPictureInPictureCandidate() || activity.isInPictureInPictureMode) {
            return
        }

        coverActivity()

        val aspectRatio = aspectRatio(player)
        val params = PictureInPictureParams.Builder()
            .setAspectRatio(aspectRatio)
            .setSourceRectHint(fittedBounds(aspectRatio))
            .build()
        // false, or a throw without the plugin's pictureInPicture: turned off for the app.
        val entered = runCatching { activity.enterPictureInPictureMode(params) }.getOrDefault(false)

        if (!entered) uncoverActivity(pausesIfClosed = false)
    }

    /** The video's shape, within what Android allows a picture in picture window (2.39:1 either way). */
    private fun aspectRatio(player: Player): Rational {
        val videoSize = player.videoSize
        val width = (videoSize.width * videoSize.pixelWidthHeightRatio).toInt()
        val height = videoSize.height

        return when {
            width == 0 || height == 0 -> Rational(16, 9)
            width * 100 > height * 239 -> Rational(239, 100)
            height * 100 > width * 239 -> Rational(100, 239)
            else -> Rational(width, height)
        }
    }

    /** Where the video shows on the cover: fitted in the screen. */
    private fun fittedBounds(aspectRatio: Rational): Rect {
        val screen = Rect().also { rootView.getGlobalVisibleRect(it) }
        val width = minOf(screen.width(), (screen.height() * aspectRatio.toFloat()).toInt())
        val height = (width / aspectRatio.toFloat()).toInt()
        val left = screen.centerX() - width / 2
        val top = screen.centerY() - height / 2

        return Rect(left, top, left + width, top + height)
    }

    /**
     * The small window shows the whole activity: the video covers it. Its last frame shows until the
     * player draws in the new view, which takes a few frames: the one copied as the user left, or one
     * copied now, arriving a frame later.
     */
    private fun coverActivity() {
        val lastFrame = frameWhenLeaving?.takeIf { (_, copiedAt) -> SystemClock.uptimeMillis() - copiedAt < 2_000 }?.first
        val content = activity?.findViewById<ViewGroup>(android.R.id.content)
        val player = player

        frameWhenLeaving = null
        if (cover != null || content == null || player == null) return

        exitFullscreen()

        val lastFrameView = ImageView(context).apply {
            scaleType = scaleTypeFor(playerView.resizeMode)
            setImageBitmap(lastFrame)
        }
        val coveringView = PlayerView(context).apply {
            useController = false
            resizeMode = playerView.resizeMode
            setShutterBackgroundColor(Color.BLACK)
        }
        val cover = FrameLayout(context).apply {
            setBackgroundColor(Color.BLACK)
            translationZ = Float.MAX_VALUE // above the app's views, raised ones included
            addView(coveringView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
            addView(lastFrameView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        }

        if (lastFrame == null) copyLastFrame { frame -> lastFrameView.setImageBitmap(frame) }
        this.cover = cover
        this.coveringView = coveringView
        content.addView(cover, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        PlayerView.switchTargetView(player, playerView, coveringView)
        firstFrameListener = object : Player.Listener {
            // ponytail: the frame reaches the screen a little after this; 150 ms covers it on the
            // emulators, a SurfaceView frame callback would be exact.
            override fun onRenderedFirstFrame() {
                cover.postDelayed({ cover.removeView(lastFrameView) }, 150)
                player.removeListener(this)
                firstFrameListener = null
            }
        }.also(player::addListener)
    }

    /** What the video shows now, or null when it can't be copied: then, on the main thread. */
    private fun copyLastFrame(onCopied: (Bitmap?) -> Unit) {
        val surfaceView = playerView.videoSurfaceView as? SurfaceView

        if (surfaceView == null || surfaceView.width == 0 || !surfaceView.holder.surface.isValid) return onCopied(null)

        val bitmap = Bitmap.createBitmap(surfaceView.width, surfaceView.height, Bitmap.Config.ARGB_8888)

        // Throws if the surface went in the meantime.
        runCatching {
            PixelCopy.request(surfaceView, bitmap, { result ->
                onCopied(bitmap.takeIf { result == PixelCopy.SUCCESS })
            }, Handler(Looper.getMainLooper()))
        }.onFailure { onCopied(null) }
    }

    private fun scaleTypeFor(resizeMode: Int) = when (resizeMode) {
        AspectRatioFrameLayout.RESIZE_MODE_ZOOM -> ImageView.ScaleType.CENTER_CROP
        AspectRatioFrameLayout.RESIZE_MODE_FILL -> ImageView.ScaleType.FIT_XY
        else -> ImageView.ScaleType.FIT_CENTER
    }

    private fun uncoverActivity(pausesIfClosed: Boolean = true) {
        val cover = cover ?: return
        val coveringView = coveringView

        this.cover = null
        this.coveringView = null
        frameWhenLeaving = null
        firstFrameListener?.let { player?.removeListener(it) }
        firstFrameListener = null
        player?.let { if (coveringView != null) PlayerView.switchTargetView(it, coveringView, playerView) }
        (cover.parent as? ViewGroup)?.removeView(cover)
        if (pausesIfClosed) pauseIfClosed()
        updateOwner()
    }

    /**
     * Closed with its ×, the window takes the activity to the background: the video stops, as on iOS.
     * The activity may be stopped already when the window goes, or stop right after.
     */
    private fun pauseIfClosed() {
        val lifecycle = activity?.lifecycle ?: return

        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
            player?.pause()

            return
        }

        lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onResume(owner: LifecycleOwner) = owner.lifecycle.removeObserver(this)

            override fun onStop(owner: LifecycleOwner) {
                player?.pause()
                owner.lifecycle.removeObserver(this)
            }
        })
    }

    private fun enterFullscreen() {
        val player = player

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
        player?.let { if (fullscreenView != null) PlayerView.switchTargetView(it, fullscreenView, playerView) }
        playerView.setFullscreenButtonState(false)
        dialog.dismiss()
        sendEvent("fullscreenexit", null)
    }

    private companion object {
        /** The one view whose video goes to the window: several on screen may allow it. */
        var pictureInPictureOwner: WeakReference<NativueVideoView>? = null
        /** The views that allow it, on screen. */
        val listeningViews = WeakHashMap<NativueVideoView, Unit>()
        /** What each activity has: (autoEnter, source rect hint, aspect ratio). */
        val lastPictureInPictureParams = WeakHashMap<ComponentActivity, Triple<Boolean, Rect, Rational>>()
    }
}
