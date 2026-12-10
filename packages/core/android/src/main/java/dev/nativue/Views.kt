package dev.nativue

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Rect
import android.media.ExifInterface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.text.Spanned
import android.text.method.NumberKeyListener
import android.util.Base64
import android.util.DisplayMetrics
import android.util.LruCache
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.Switch
import androidx.core.view.OneShotPreDrawListener
import java.io.File
import java.io.IOException
import java.lang.ref.WeakReference
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * A view whose children Yoga places (NativeNode.applyFrames): Android's own layout passes keep them
 * where they are. Children may draw outside it, like on iOS, until `overflow: 'hidden'`.
 */
open class ContainerView(context: Context) : ViewGroup(context) {
    init {
        clipChildren = false
    }

    /** Set while it reports @pan, @pinch or @rotate. */
    var gestureReporter: GestureReporter? = null

    /** A descendant took this touch (a scroll view scrolling, an inner gesture): its own gesture stands down. */
    private var isTouchClaimedByChild = false

    override fun requestDisallowInterceptTouchEvent(disallowIntercept: Boolean) {
        isTouchClaimedByChild = disallowIntercept
        super.requestDisallowInterceptTouchEvent(disallowIntercept)
    }

    /**
     * Children get each touch first, then the gesture sees it too, like iOS's gesture recognizers. Once
     * the gesture is recognized, onInterceptTouchEvent takes the touch: the child gets a cancel (a
     * <Pressable> doesn't fire @press).
     */
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        val reporter = gestureReporter ?: return super.dispatchTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_DOWN) isTouchClaimedByChild = false

        super.dispatchTouchEvent(event)
        if (!isTouchClaimedByChild || reporter.isRecognizing) reporter.handle(event)

        return true
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean =
        gestureReporter?.isRecognizing == true || super.onInterceptTouchEvent(event)

    /** Before Android 13 only a rounded rectangle outline clips: corners with their own radius clip here. */
    override fun dispatchDraw(canvas: Canvas) {
        val box = background as? BoxDrawable
        if (!clipToOutline || box?.hasCornerRadii != true || Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return super.dispatchDraw(canvas)
        }

        canvas.save()
        canvas.clipPath(box.outlinePath())
        super.dispatchDraw(canvas)
        canvas.restore()
    }

    /** Without an exact size (inside a scroll view), the size set in its layout params. */
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        setMeasuredDimension(
            sizeOf(widthMeasureSpec, layoutParams?.width ?: 0),
            sizeOf(heightMeasureSpec, layoutParams?.height ?: 0),
        )

        for (index in 0 until childCount) {
            val child = getChildAt(index)
            child.measure(exactly(child.width), exactly(child.height))
        }
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        for (index in 0 until childCount) {
            val child = getChildAt(index)
            child.layout(child.left, child.top, child.right, child.bottom)
        }
    }

    private fun sizeOf(measureSpec: Int, requestedSize: Int): Int =
        if (MeasureSpec.getMode(measureSpec) == MeasureSpec.EXACTLY) MeasureSpec.getSize(measureSpec)
        else requestedSize.coerceAtLeast(0)
}

fun exactly(size: Int): Int = View.MeasureSpec.makeMeasureSpec(size, View.MeasureSpec.EXACTLY)

/** The app's root: each layout pass lays the node tree out first. */
class RootView(context: Context) : ContainerView(context) {
    var onLayoutPass: () -> Unit = {}

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        onLayoutPass()
        super.onLayout(changed, left, top, right, bottom)
    }
}

class SafeAreaView(context: Context) : ContainerView(context) {
    /** Left, top, right, bottom: whether it pads that edge. */
    var paddedEdges = listOf(true, true, true, true)
}

class KeyboardAvoidingView(context: Context) : ContainerView(context)

/** Reports pressin, pressout, press and (when asked) longpress; a scroll that takes over cancels it. */
class PressableView(context: Context) : ContainerView(context) {
    var onEvent: (eventName: String) -> Unit = {}
    var reportsLongPress = false

    private val longPressHandler = Handler(Looper.getMainLooper())
    private var didLongPress = false

    init {
        isClickable = true // so TalkBack can activate it
    }

    /** TalkBack's double tap. Touches don't come through here: onTouchEvent reports them. */
    override fun performClick(): Boolean {
        super.performClick()
        if (!isEnabled) return false

        onEvent("pressin")
        onEvent("pressout")
        onEvent("press")

        return true
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        // Consumed but ignored, as disabled Android buttons do: the touch doesn't reach a parent.
        if (!isEnabled) return true

        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> pressIn()
            MotionEvent.ACTION_UP -> pressOut(pressed = isInside(event))
            MotionEvent.ACTION_CANCEL -> pressOut(pressed = false)
        }

        return true
    }

    private fun pressIn() {
        didLongPress = false
        onEvent("pressin")

        if (reportsLongPress) {
            longPressHandler.postDelayed(::longPress, ViewConfiguration.getLongPressTimeout().toLong())
        }
    }

    private fun longPress() {
        didLongPress = true
        onEvent("longpress")
    }

    private fun pressOut(pressed: Boolean) {
        longPressHandler.removeCallbacksAndMessages(null)
        onEvent("pressout")

        if (pressed && !didLongPress) onEvent("press")
    }

    override fun setEnabled(enabled: Boolean) {
        super.setEnabled(enabled)
        if (!enabled) longPressHandler.removeCallbacksAndMessages(null)
    }

    private fun isInside(event: MotionEvent) = event.x in 0f..width.toFloat() && event.y in 0f..height.toFloat()
}

/**
 * Android scrolls one way per view, so this holds a ScrollView or a HorizontalScrollView, swapped on
 * `horizontal`. Children go into [content], sized by NativeNode to how far they reach.
 */
class ScrollContainerView(context: Context) : ContainerView(context) {
    val content = ContainerView(context)

    /** For JS (`@scroll`) and for Animated (`Animated.event`), in pixels. */
    var onScroll: ((x: Int, y: Int) -> Unit)? = null
    var onOffsetChange: ((x: Int, y: Int) -> Unit)? = null

    /** scroll-event-throttle, in milliseconds: 0 reports every scroll step. */
    var scrollEventThrottle = 0L

    private var lastReportTime = 0L
    private var hasPendingReport = false

    var pagingEnabled = false
        set(value) {
            field = value
            (scroller as PagingScroller).pagingEnabled = value
        }

    var showsHorizontalScrollIndicator = true
        set(value) {
            field = value
            scroller.isHorizontalScrollBarEnabled = value
        }

    var showsVerticalScrollIndicator = true
        set(value) {
            field = value
            scroller.isVerticalScrollBarEnabled = value
        }

    /** "on-drag" closes the keyboard when a drag scrolls. */
    var keyboardDismissMode = "none"

    /** keyboardShouldPersistTaps="never" (the default): a tap outside a text input closes the keyboard. */
    var dismissesKeyboardOnTap = true

    /** Set when JS listens to @refresh: pulling down from the top shows a spinner. JS owns `refreshing`. */
    var onRefresh: (() -> Unit)? = null

    private var scroller: FrameLayout = makeScroller(horizontal = false)
    private val refreshIndicator = RefreshIndicator(context)
    private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
    private var touchStartY = 0f
    private var touchStartX = 0f
    private var isTouching = false
    private var isPullingToRefresh = false

    init {
        clipChildren = true // like a UIScrollView: scrolled content stays inside the list
        addView(scroller)
        addView(refreshIndicator)
    }

    /**
     * To an offset in pixels, kept within the content and its insets (the keyboard's, the bars'); null
     * leaves that axis where it is. After this batch's layout: content it added counts.
     */
    fun scrollTo(x: Float?, y: Float?, animated: Boolean) = afterLayout {
        val content = scroller.getChildAt(0) ?: return@afterLayout
        val maxX = content.width + scroller.paddingLeft + scroller.paddingRight - scroller.width
        val maxY = content.height + scroller.paddingTop + scroller.paddingBottom - scroller.height
        val targetX = (x?.toInt() ?: scroller.scrollX).coerceIn(0, maxX.coerceAtLeast(0))
        val targetY = (y?.toInt() ?: scroller.scrollY).coerceIn(0, maxY.coerceAtLeast(0))

        when {
            !animated -> scroller.scrollTo(targetX, targetY)
            scroller is ScrollView -> (scroller as ScrollView).smoothScrollTo(targetX, targetY)
            else -> (scroller as HorizontalScrollView).smoothScrollTo(targetX, targetY)
        }
    }

    // Once the next layout pass is done: the scroller's own, after the bridge's.
    private fun afterLayout(action: () -> Unit) {
        viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                viewTreeObserver.removeOnPreDrawListener(this)
                action()

                return true
            }
        })
        scroller.requestLayout()
    }

    /** To the bottom, or to the right end of a horizontal one. */
    fun scrollToEnd(animated: Boolean) {
        if (scroller is ScrollView) scrollTo(null, Float.MAX_VALUE, animated) else scrollTo(Float.MAX_VALUE, null, animated)
    }

    fun setRefreshing(refreshing: Boolean) {
        refreshIndicator.setRefreshing(refreshing, restingTop = contentInsets[1])
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touchStartX = event.x
                touchStartY = event.y
                isTouching = true
            }

            MotionEvent.ACTION_UP -> {
                isTouching = false
                val isTap = abs(event.x - touchStartX) < touchSlop && abs(event.y - touchStartY) < touchSlop
                if (isTap && dismissesKeyboardOnTap) dismissKeyboardUnlessTappingInput(event)
            }

            MotionEvent.ACTION_CANCEL -> isTouching = false
        }

        return super.dispatchTouchEvent(event)
    }

    /** At the top, a pull down is the refresh gesture's, not the scroll view's. */
    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        if (onRefresh == null || scroller !is ScrollView || refreshIndicator.isRefreshing) return false

        if (event.actionMasked == MotionEvent.ACTION_MOVE) {
            isPullingToRefresh = event.y - touchStartY > touchSlop && !scroller.canScrollVertically(-1)
        }

        return isPullingToRefresh
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!isPullingToRefresh) return false

        val pull = (event.y - touchStartY - touchSlop).coerceAtLeast(0f) / 2
        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> refreshIndicator.showPull(pull, restingTop = contentInsets[1])
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                isPullingToRefresh = false
                if (refreshIndicator.isPastThreshold(pull)) {
                    refreshIndicator.setRefreshing(true, restingTop = contentInsets[1])
                    onRefresh?.invoke()
                } else {
                    refreshIndicator.setRefreshing(false, restingTop = contentInsets[1])
                }
            }
        }

        return true
    }

    private fun dismissKeyboardUnlessTappingInput(event: MotionEvent) {
        val focused = rootView.findFocus() as? android.widget.EditText ?: return
        val (inputX, inputY) = focused.offsetIn(rootView)
        val (ownX, ownY) = offsetIn(rootView)
        val tapX = event.x + ownX
        val tapY = event.y + ownY
        val tappedInput = tapX >= inputX && tapX <= inputX + focused.width && tapY >= inputY && tapY <= inputY + focused.height
        if (!tappedInput) hideKeyboard(focused)
    }

    fun setHorizontal(horizontal: Boolean) {
        if (horizontal == scroller is HorizontalScrollView) return

        scroller.removeAllViews()
        removeView(scroller)
        scroller = makeScroller(horizontal)
        addView(scroller)
        applyContentInsets()
    }

    /** Pads the scrollable area by the system bars it overlaps (contentInsetAdjustmentBehavior). */
    fun setContentInsets(left: Int, top: Int, right: Int, bottom: Int) {
        contentInsets = listOf(left, top, right, bottom)
        applyContentInsets()
    }

    fun scrollToTop() {
        (scroller as? ScrollView)?.smoothScrollTo(0, 0)
        (scroller as? HorizontalScrollView)?.smoothScrollTo(0, 0)
    }

    private var contentInsets = listOf(0, 0, 0, 0)

    private fun applyContentInsets() {
        val (left, top, right, bottom) = contentInsets
        if (scroller.paddingLeft == left && scroller.paddingTop == top && scroller.paddingRight == right && scroller.paddingBottom == bottom) return

        val bottomGrew = bottom > scroller.paddingBottom
        scroller.clipToPadding = false
        scroller.setPadding(left, top, right, bottom)
        if (bottomGrew) revealFocusedInput()
    }

    /** When the keyboard pads the bottom, scrolls up just enough for the focused input to sit above it. */
    private fun revealFocusedInput() {
        val focusedView = scroller.findFocus() ?: return
        val inputRect = Rect()
        focusedView.getDrawingRect(inputRect)
        scroller.offsetDescendantRectToMyCoords(focusedView, inputRect)

        val visibleBottom = scroller.scrollY + scroller.height - scroller.paddingBottom
        if (inputRect.bottom > visibleBottom) scroller.scrollBy(0, inputRect.bottom - visibleBottom)
    }

    fun setContentSize(width: Int, height: Int) {
        val layoutParams = content.layoutParams
        if (layoutParams.width == width && layoutParams.height == height) return

        layoutParams.width = width
        layoutParams.height = height
        content.requestLayout()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        setMeasuredDimension(View.MeasureSpec.getSize(widthMeasureSpec), View.MeasureSpec.getSize(heightMeasureSpec))
        scroller.measure(exactly(measuredWidth), exactly(measuredHeight))
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        scroller.layout(0, 0, right - left, bottom - top)

        val size = refreshIndicator.size
        val indicatorLeft = (right - left - size) / 2
        refreshIndicator.measure(exactly(size), exactly(size))
        refreshIndicator.layout(indicatorLeft, -size, indicatorLeft + size, 0)
    }

    // The visible area changes with the size too: FlatList renders more rows when it grows.
    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        super.onSizeChanged(width, height, oldWidth, oldHeight)
        reportScrollThrottled()
    }

    // Within the throttle, the report waits for its end, so the last position always reaches JS.
    private fun reportScrollThrottled() {
        if (onScroll == null || hasPendingReport) return

        val elapsed = SystemClock.uptimeMillis() - lastReportTime
        if (elapsed >= scrollEventThrottle) return reportScroll()

        hasPendingReport = true
        postDelayed({
            hasPendingReport = false
            reportScroll()
        }, scrollEventThrottle - elapsed)
    }

    private fun reportScroll() {
        lastReportTime = SystemClock.uptimeMillis()
        onScroll?.invoke(scroller.scrollX, scroller.scrollY)
    }

    private fun makeScroller(horizontal: Boolean): FrameLayout {
        val scroller = if (horizontal) PagingHorizontalScrollView(context) else PagingVerticalScrollView(context)
        // A sheet around it takes its share of each drag first (growing, or following it down at the top).
        scroller.isNestedScrollingEnabled = !horizontal
        (scroller as PagingScroller).pagingEnabled = pagingEnabled
        scroller.isHorizontalScrollBarEnabled = showsHorizontalScrollIndicator
        scroller.isVerticalScrollBarEnabled = showsVerticalScrollIndicator
        scroller.clipChildren = false
        scroller.addView(content, FrameLayout.LayoutParams(content.layoutParams?.width ?: 0, content.layoutParams?.height ?: 0))
        scroller.setOnScrollChangeListener { _, x, y, _, _ ->
            onOffsetChange?.invoke(x, y)
            reportScrollThrottled()
            if (isTouching && keyboardDismissMode != "none") rootView.findFocus()?.let(::hideKeyboard)
        }

        return scroller
    }
}

fun hideKeyboard(focused: View) {
    focused.context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(focused.windowToken, 0)
    focused.clearFocus()
}

/** Material's pull-to-refresh spinner: a circle that follows the pull, then spins while refreshing. */
private class RefreshIndicator(context: Context) : FrameLayout(context) {
    val size = dp(40f)
    var isRefreshing = false
        private set

    private val spinner = ProgressBar(context)

    init {
        background = android.graphics.drawable.GradientDrawable().apply {
            shape = android.graphics.drawable.GradientDrawable.OVAL
            setColor(ThemeColors.surface)
        }
        elevation = dp(6f).toFloat()
        val spinnerSize = dp(24f)
        addView(spinner, LayoutParams(spinnerSize, spinnerSize, android.view.Gravity.CENTER))
        visibility = View.INVISIBLE
    }

    fun isPastThreshold(pull: Float) = pull > dp(64f)

    /** Follows the finger, turning as it goes. */
    fun showPull(pull: Float, restingTop: Int) {
        visibility = View.VISIBLE
        translationY = restingTop + minOf(pull, dp(96f).toFloat()) + size / 4f
        rotation = pull
        alpha = (pull / dp(64f)).coerceIn(0.3f, 1f)
    }

    fun setRefreshing(refreshing: Boolean, restingTop: Int) {
        isRefreshing = refreshing

        if (refreshing) {
            visibility = View.VISIBLE
            alpha = 1f
            animate().translationY(restingTop + dp(16f).toFloat() + size).setDuration(200).start()
        } else {
            animate().translationY(0f).alpha(0f).setDuration(200).withEndAction { visibility = View.INVISIBLE }.start()
        }
    }
}

/**
 * With `pagingEnabled`, a scroll ends on a whole page: the next or previous one after a fling, the
 * nearest one after a slow drag.
 */
private interface PagingScroller {
    var pagingEnabled: Boolean
}

private class PagingHorizontalScrollView(context: Context) : HorizontalScrollView(context), PagingScroller {
    override var pagingEnabled = false
    private var didFling = false

    override fun fling(velocityX: Int) {
        if (!pagingEnabled) return super.fling(velocityX)

        didFling = true
        smoothScrollTo(pageOffset(scrollX, width, velocityX), 0)
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        didFling = false
        val handled = super.onTouchEvent(event)
        if (pagingEnabled && isTouchEnd(event) && !didFling) smoothScrollTo(pageOffset(scrollX, width, 0), 0)

        return handled
    }
}

private class PagingVerticalScrollView(context: Context) : ScrollView(context), PagingScroller {
    override var pagingEnabled = false

    // Its nested scrolling is for a sheet around it: an outer list doesn't take an inner one's drag.
    override fun onStartNestedScroll(child: View, target: View, nestedScrollAxes: Int) = false
    private var didFling = false

    override fun fling(velocityY: Int) {
        if (!pagingEnabled) return super.fling(velocityY)

        didFling = true
        smoothScrollTo(0, pageOffset(scrollY, height, velocityY))
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        didFling = false
        val handled = super.onTouchEvent(event)
        if (pagingEnabled && isTouchEnd(event) && !didFling) smoothScrollTo(0, pageOffset(scrollY, height, 0))

        return handled
    }
}

private fun isTouchEnd(event: MotionEvent) =
    event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL

/** The offset of the page to end on: the one in the fling's direction, or the nearest one. */
private fun pageOffset(offset: Int, pageSize: Int, velocity: Int): Int {
    if (pageSize == 0) return offset

    val page = offset.toFloat() / pageSize
    val targetPage = when {
        velocity > 0 -> kotlin.math.floor(page) + 1
        velocity < 0 -> kotlin.math.floor(page)
        else -> kotlin.math.round(page)
    }

    return targetPage.toInt() * pageSize
}

/**
 * Image view behind <Image>. Loads `data:` URIs (bundled images) and http(s) URLs off the main thread.
 * Mirrors ios/ImageView.swift: with `cache` "disk" (the default), downloads are kept on disk and decoded
 * images in memory; "memory" keeps only the decoded images; "none" keeps nothing.
 * A picture is decoded at about the size the view shows it, so a 12-megapixel photo in a thumbnail takes the
 * thumbnail's memory, not 48 MB. It measures as the picture's own size, a pixel per dp.
 */
class RemoteImageView(context: Context) : ImageView(context) {
    /** The image changed, and with it the size the view measures. */
    var onImageChange: () -> Unit = {}

    /** "disk", "memory" or "none". Read when a download finishes, so it applies even when set after `source`. */
    var cachePolicy = "disk"

    private var source: String? = null
    private var image: DecodedImage? = null
    private var requestedTarget: DecodeTarget? = null
    private var isLoading = false

    /** Counts loads, so one that finishes after the source changed (even back to its own) is ignored. */
    private var loadRequest = 0
    private var isLoadCheckScheduled = false

    init {
        scaleType = ScaleType.CENTER_CROP
        // cover draws past the view's box: kept inside it, as iOS's clipsToBounds does, since parents let
        // children overflow.
        cropToPadding = true
    }

    /**
     * A picture in memory shows at once, so the first layout already has its size. Loading starts once laid
     * out, when the view, without the previous picture, knows the size to decode this one for.
     */
    fun load(source: String?) {
        if (source == this.source) return

        this.source = source
        requestedTarget = null
        isLoading = false
        loadRequest++
        show(source?.let { latestImage(it, cachePolicy) })
        scheduleLoadCheck()
    }

    override fun setScaleType(scaleType: ScaleType?) {
        super.setScaleType(scaleType)
        scheduleLoadCheck()
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        super.onSizeChanged(width, height, oldWidth, oldHeight)
        scheduleLoadCheck()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        scheduleLoadCheck()
    }

    // The listener goes with the window.
    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        isLoadCheckScheduled = false
    }

    /**
     * After the layout pass, before drawing: an image from memory shows in this frame, and a change to the
     * layout it makes doesn't land in the middle of the pass.
     */
    private fun scheduleLoadCheck() {
        if (source == null || isLoadCheckScheduled) return

        isLoadCheckScheduled = true
        OneShotPreDrawListener.add(this) {
            isLoadCheckScheduled = false
            loadIfNeeded()
        }
        // A frame to run it in, even when nothing else on screen changes.
        invalidate()
    }

    /**
     * Also loads an image that fits when the view's size changed past what the shown one was decoded for, once
     * the current load is done: a view resizing on every frame doesn't load the picture on every frame.
     */
    private fun loadIfNeeded() {
        val source = source ?: return
        val target = currentTarget()

        if (isLoading || target == requestedTarget || image?.fits(target) == true) return

        requestedTarget = target
        cachedImage(source, target, cachePolicy)?.let { return show(it) }

        // An image of the same picture that fits replaces the one shown when it's ready.
        val request = ++loadRequest

        isLoading = true
        loadImage(context, source, target, { cachePolicy }, onFailed = { finishLoading(request, null) }) { loaded ->
            finishLoading(request, loaded)
        }
    }

    /** The view may have changed size while it loaded. */
    private fun finishLoading(request: Int, loaded: DecodedImage?) {
        if (request != loadRequest) return

        isLoading = false
        loaded?.let(::show)
        scheduleLoadCheck()
    }

    private fun currentTarget() = DecodeTarget.forView(width, height, scaleType, resources.displayMetrics)

    private fun show(nextImage: DecodedImage?) {
        if (nextImage === image) return

        image = nextImage
        setImageBitmap(nextImage?.bitmap)
        onImageChange()
    }

    /**
     * Without a width or height, the image takes its own size, a pixel per dp; given one of them, the other
     * follows its aspect ratio, as on the web.
     */
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val density = resources.displayMetrics.density
        val naturalWidth = (image?.naturalWidth ?: 0) * density
        val naturalHeight = (image?.naturalHeight ?: 0) * density
        val widthMode = MeasureSpec.getMode(widthMeasureSpec)
        val heightMode = MeasureSpec.getMode(heightMeasureSpec)
        val width = MeasureSpec.getSize(widthMeasureSpec).toFloat()
        val height = MeasureSpec.getSize(heightMeasureSpec).toFloat()
        val maxWidth = if (widthMode == MeasureSpec.UNSPECIFIED) Float.POSITIVE_INFINITY else width
        val maxHeight = if (heightMode == MeasureSpec.UNSPECIFIED) Float.POSITIVE_INFINITY else height
        val aspectRatio = naturalWidth / naturalHeight

        val (measuredWidth, measuredHeight) = when {
            widthMode == MeasureSpec.EXACTLY && heightMode == MeasureSpec.EXACTLY -> width to height
            naturalWidth == 0f || naturalHeight == 0f ->
                (if (widthMode == MeasureSpec.EXACTLY) width else 0f) to (if (heightMode == MeasureSpec.EXACTLY) height else 0f)
            widthMode == MeasureSpec.EXACTLY -> width to min(width / aspectRatio, maxHeight)
            heightMode == MeasureSpec.EXACTLY -> min(height * aspectRatio, maxWidth) to height
            else -> {
                val scale = minOf(1f, maxWidth / naturalWidth, maxHeight / naturalHeight)
                naturalWidth * scale to naturalHeight * scale
            }
        }
        setMeasuredDimension(measuredWidth.roundToInt(), measuredHeight.roundToInt())
    }

    companion object {
        private val loader = Executors.newFixedThreadPool(4)
        private val mainThread = Handler(Looper.getMainLooper())

        /** Decoded images, an eighth of the app's memory at most: one that comes back on screen shows at once. */
        private val decodedImages = object : LruCache<String, DecodedImage>((Runtime.getRuntime().maxMemory() / 8).toInt()) {
            override fun sizeOf(key: String, value: DecodedImage) = value.bitmap.byteCount
        }

        /**
         * An image as <Image> loads it, whole, as packages size it by its pixels: from memory, the disk cache or
         * its url, then kept as [cachePolicy] says (read once it has loaded, so it applies even when set after
         * the source). [onLoaded], or [onFailed], runs on the main thread.
         */
        fun loadBitmap(
            context: Context,
            source: String,
            cachePolicy: () -> String = { "disk" },
            onFailed: () -> Unit = {},
            onLoaded: (Bitmap) -> Unit,
        ) {
            loadImage(context, source, DecodeTarget.WHOLE, cachePolicy, onFailed) { onLoaded(it.bitmap) }
        }

        /**
         * The last image decoded for each source, while something still holds it: a view whose source changes back
         * shows it at once, whatever size it was decoded for, and loads one that fits if it needs to.
         */
        private val latestImages = LruCache<String, WeakReference<DecodedImage>>(LATEST_IMAGES_COUNT)
        private const val LATEST_IMAGES_COUNT = 500

        private fun cachedImage(source: String, target: DecodeTarget, cachePolicy: String): DecodedImage? =
            if (cachePolicy == "none") null else decodedImages.get(target.cacheKey(source))

        private fun latestImage(source: String, cachePolicy: String): DecodedImage? =
            if (cachePolicy == "none") null else latestImages.get(source)?.get()

        private fun loadImage(
            context: Context,
            source: String,
            target: DecodeTarget,
            cachePolicy: () -> String,
            onFailed: () -> Unit = {},
            onLoaded: (DecodedImage) -> Unit,
        ) {
            cachedImage(source, target, cachePolicy())?.let { return onLoaded(it) }

            val diskCache = ImageDiskCache(context.cacheDir)
            val readsDisk = cachePolicy() == "disk"
            loader.execute {
                val cachedBytes = if (readsDisk) diskCache.read(source) else null
                val downloadedBytes = if (cachedBytes == null) runCatching { download(source) }.getOrNull() else null
                val bytes = cachedBytes ?: downloadedBytes
                val image = bytes?.let { decodeUpright(it, target) }
                if (image == null) {
                    mainThread.post(onFailed)
                    return@execute
                }

                mainThread.post {
                    store(image, downloadedBytes, source, target, diskCache, cachePolicy())
                    onLoaded(image)
                }
            }
        }

        /**
         * Decoded at the size [target] needs, then turned upright as its EXIF
         * orientation says, as cameras save photos sideways and leave the turn to the viewer.
         */
        private fun decodeUpright(bytes: ByteArray, target: DecodeTarget): DecodedImage? {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }

            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

            val orientation = runCatching {
                ExifInterface(bytes.inputStream()).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
            }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
            val isTurnedAQuarter = orientation in QUARTER_TURN_ORIENTATIONS
            val naturalWidth = if (isTurnedAQuarter) bounds.outHeight else bounds.outWidth
            val naturalHeight = if (isTurnedAQuarter) bounds.outWidth else bounds.outHeight
            val scaleFactor = min(1f, target.scaleFactor(naturalWidth, naturalHeight))
            val options = BitmapFactory.Options().apply { inSampleSize = sampleSize(scaleFactor) }
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
            // The decoder only skips pixels by powers of two: the rest is scaled along with the turn.
            val remainingScale = scaleFactor * options.inSampleSize

            return DecodedImage(upright(bitmap, orientation, remainingScale), naturalWidth, naturalHeight)
        }

        private val QUARTER_TURN_ORIENTATIONS = setOf(
            ExifInterface.ORIENTATION_TRANSPOSE,
            ExifInterface.ORIENTATION_ROTATE_90,
            ExifInterface.ORIENTATION_TRANSVERSE,
            ExifInterface.ORIENTATION_ROTATE_270,
        )

        /** Closer to 1, scaling saves too little memory for the time it takes. */
        private const val MIN_WORTHWHILE_SCALE = 0.9f

        /** The biggest power of two that leaves at least the pixels needed: the decoder skips the rest. */
        private fun sampleSize(scaleFactor: Float): Int {
            var sampleSize = 1
            while (sampleSize * 2 * scaleFactor <= 1f) sampleSize *= 2

            return sampleSize
        }

        private fun upright(bitmap: Bitmap, orientation: Int, scale: Float): Bitmap {
            val turn = Matrix().apply {
                when (orientation) {
                    ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)
                    ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
                    ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)
                    ExifInterface.ORIENTATION_TRANSPOSE -> postRotate(90f).also { postScale(-1f, 1f) }
                    ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)
                    ExifInterface.ORIENTATION_TRANSVERSE -> postRotate(270f).also { postScale(-1f, 1f) }
                    ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(270f)
                }
                if (scale < MIN_WORTHWHILE_SCALE) postScale(scale, scale)
            }

            if (turn.isIdentity) return bitmap

            return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, turn, true)
        }

        /**
         * A big image decoded for a view isn't kept: it would push out many small ones, like a list's. A package's
         * whole one is, as before.
         */
        private fun store(
            image: DecodedImage,
            downloadedBytes: ByteArray?,
            source: String,
            target: DecodeTarget,
            diskCache: ImageDiskCache,
            cachePolicy: String,
        ) {
            if (cachePolicy == "none") return

            latestImages.put(source, WeakReference(image))
            if (target == DecodeTarget.WHOLE || image.bitmap.byteCount <= decodedImages.maxSize() / 4) {
                decodedImages.put(target.cacheKey(source), image)
            }
            if (cachePolicy != "disk" || downloadedBytes == null || isInMemory(source)) return

            loader.execute { diskCache.write(source, downloadedBytes) }
        }

        /** data: and blob: images are already on the device: nothing to keep on disk. */
        private fun isInMemory(source: String) = source.startsWith("data:") || source.startsWith("blob:")

        private fun download(source: String): ByteArray {
            if (source.startsWith("data:")) return Base64.decode(source.substringAfter(","), Base64.DEFAULT)
            if (source.startsWith("blob:")) return BlobStore.shared.bytes(source) ?: throw IOException("The blob has been released")

            return URL(source).openStream().use { it.readBytes() }
        }

        val scaleTypes = mapOf(
            "cover" to ScaleType.CENTER_CROP,
            "contain" to ScaleType.FIT_CENTER,
            "stretch" to ScaleType.FIT_XY,
            "center" to ScaleType.CENTER_INSIDE,
        )
    }
}

/** A picture decoded for a [DecodeTarget], with the size it has whole: the one layout uses. */
private class DecodedImage(val bitmap: Bitmap, val naturalWidth: Int, val naturalHeight: Int) {
    /**
     * Enough pixels for the target, and at most twice as many: a small view doesn't hold on to an image decoded
     * for a big one.
     */
    fun fits(target: DecodeTarget): Boolean {
        val neededWidth = naturalWidth * min(1f, target.scaleFactor(naturalWidth, naturalHeight))

        // A rounded layout can ask for a pixel or two more: not worth decoding again.
        return bitmap.width >= (neededWidth * 0.98f).toInt() && bitmap.width <= neededWidth * 2
    }
}

/**
 * The pixels an image needs to look sharp in a view, and how the picture fills it. A view without a size yet
 * (one that takes the picture's) gets the screen's.
 */
private data class DecodeTarget(
    val pixelWidth: Int,
    val pixelHeight: Int,
    /** Covered (cover, stretch) rather than fitted (contain, and center, which shrinks a bigger picture). */
    val fills: Boolean,
) {
    /** How much to shrink a picture of the natural size: 1 or more keeps it whole. */
    fun scaleFactor(naturalWidth: Int, naturalHeight: Int): Float {
        val widthRatio = pixelWidth.toFloat() / naturalWidth
        val heightRatio = pixelHeight.toFloat() / naturalHeight

        return if (fills) max(widthRatio, heightRatio) else min(widthRatio, heightRatio)
    }

    fun cacheKey(source: String) = "$source ${pixelWidth}x$pixelHeight $fills"

    companion object {
        val WHOLE = DecodeTarget(Int.MAX_VALUE, Int.MAX_VALUE, fills = false)

        /** No bigger than the screen's longest side, whatever its shape. */
        fun screen(metrics: DisplayMetrics): DecodeTarget {
            val longestSide = max(metrics.widthPixels, metrics.heightPixels)

            return DecodeTarget(longestSide, longestSide, fills = false)
        }

        /** With one side only (a column stretches an image that takes the picture's size), fitted to it. */
        fun forView(width: Int, height: Int, scaleType: ImageView.ScaleType?, metrics: DisplayMetrics): DecodeTarget {
            if (width == 0 && height == 0) return screen(metrics)
            if (width == 0 || height == 0) {
                val side = { length: Int -> if (length > 0) length else Int.MAX_VALUE }

                return DecodeTarget(side(width), side(height), fills = false)
            }

            val fits = scaleType == ImageView.ScaleType.FIT_CENTER || scaleType == ImageView.ScaleType.CENTER_INSIDE

            return DecodeTarget(width, height, fills = !fits)
        }
    }
}

/**
 * Downloaded images by url, in the app's cache folder, which Android may empty when storage runs low. Past
 * its limit, the images used least recently go first.
 */
private class ImageDiskCache(cacheDirectory: File) {
    private val directory = File(cacheDirectory, "nativue-images")

    fun read(source: String): ByteArray? {
        val file = fileFor(source)
        if (!file.exists()) return null

        file.setLastModified(System.currentTimeMillis())

        return runCatching { file.readBytes() }.getOrNull()
    }

    fun write(source: String, bytes: ByteArray) {
        directory.mkdirs()
        val partialFile = File(directory, "${fileFor(source).name}.partial")
        partialFile.writeBytes(bytes)
        partialFile.renameTo(fileFor(source)) // whole files only: a reader never sees half an image
        trim()
    }

    private fun fileFor(source: String): File {
        val hash = MessageDigest.getInstance("SHA-256").digest(source.toByteArray())

        return File(directory, hash.joinToString("") { "%02x".format(it) })
    }

    private fun trim() {
        val files = directory.listFiles()?.sortedBy(File::lastModified) ?: return
        var totalSize = files.sumOf(File::length)

        for (file in files) {
            if (totalSize <= MAX_BYTE_COUNT) break

            totalSize -= file.length()
            file.delete()
        }
    }

    companion object {
        const val MAX_BYTE_COUNT = 100L * 1024 * 1024
    }
}

/** Single-line text field behind <TextInput>. Mirrors ios/TextInputView.swift. */
class TextInputView(context: Context) : android.widget.EditText(context), ThemeAware {
    /** Without a `color` style, the text follows the theme. */
    var styleColor: Int? = null
        set(value) {
            field = value
            applyThemeColors()
        }

    /** Without a `placeholderTextColor`, the placeholder follows the theme. */
    var placeholderColor: Int? = null
        set(value) {
            field = value
            applyThemeColors()
        }

    /** keyboardType and secureTextEntry each arrive alone, but the input type comes from both. */
    var keyboardType: String? = null
        set(value) {
            field = value
            updateInputType()
        }

    var isSecure = false
        set(value) {
            field = value
            updateInputType()
        }

    var autoCapitalize: String? = null
        set(value) {
            field = value
            updateInputType()
        }

    var autoCorrect: Boolean? = null
        set(value) {
            field = value
            updateInputType()
        }

    var autoComplete: String? = null
        set(value) {
            field = value
            updateAutofill()
        }

    var returnKeyType: String? = null
        set(value) {
            field = value
            imeOptions = returnKeyActions[value] ?: EditorInfo.IME_ACTION_DONE
            if (hasFocus()) context.getSystemService(InputMethodManager::class.java).restartInput(this)
        }

    /** How many changes this field has sent to JS. */
    var eventCount = 0
        private set
    var isSettingTextFromJavaScript = false
        private set

    // Done, as on iOS: Android would pick Next when a field follows, yet return ends editing unless it's "next".
    init {
        imeOptions = EditorInfo.IME_ACTION_DONE
        updateInputType()
    }

    override fun applyThemeColors() {
        setTextColor(styleColor ?: ThemeColors.text)
        setHintTextColor(placeholderColor ?: ThemeColors.placeholder)
    }

    private fun updateInputType() {
        val keyboardInputType = keyboardInputTypes[keyboardType] ?: InputType.TYPE_CLASS_TEXT
        val nextInputType = if (isSecure) secureInputType(keyboardInputType) else keyboardInputType or textFlags(keyboardInputType)
        val isDecimal = nextInputType and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_NUMBER &&
            nextInputType and InputType.TYPE_NUMBER_FLAG_DECIMAL != 0
        // Android sets a password type in monospace and resets the font on leaving one: keep the style's, as on iOS.
        val styleTypeface = typeface

        inputType = nextInputType
        typeface = styleTypeface
        // The listener restarts the keyboard with its own input type, the same one.
        if (isDecimal) keyListener = DecimalKeyListener(nextInputType)
    }

    /** Text only, numbers and phones aside. Emails and URLs aren't sentences: they aren't capitalized by default. */
    private fun textFlags(keyboardInputType: Int): Int {
        if (keyboardInputType and InputType.TYPE_MASK_CLASS != InputType.TYPE_CLASS_TEXT) return 0

        val isPlainText = keyboardInputType and InputType.TYPE_MASK_VARIATION == 0
        val capitalization = capitalizationFlags[autoCapitalize ?: if (isPlainText) "sentences" else "none"] ?: 0
        val correction = when (autoCorrect) {
            true -> InputType.TYPE_TEXT_FLAG_AUTO_CORRECT
            false -> InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            null -> 0
        }

        return capitalization or correction
    }

    private fun updateAutofill() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return

        importantForAutofill = if (autoComplete == "off") IMPORTANT_FOR_AUTOFILL_NO else IMPORTANT_FOR_AUTOFILL_AUTO
        setAutofillHints(*listOfNotNull(autofillHintsByAutoComplete[autoComplete]).toTypedArray())
    }

    fun nextEventCount(): Int = ++eventCount

    /**
     * JS sets a value with the number of changes it had seen. Fewer than this field sent: the user typed
     * since, and it's a late echo of older text (v-model, :value), ignored. Otherwise it's applied, a value
     * typed before included (clearing after send), once the keyboard lets go of the word it was composing,
     * which it would otherwise put back.
     */
    fun setTextFromJavaScript(newText: String, seenEventCount: Int): Boolean {
        if (seenEventCount < eventCount || newText == text.toString()) return false

        // Only then is the keyboard restarted: a value set on every keystroke (a phone mask) doesn't reset it.
        val wasComposing = BaseInputConnection.getComposingSpanStart(editableText) != -1

        isSettingTextFromJavaScript = true
        BaseInputConnection.removeComposingSpans(editableText)
        setText(newText)
        setSelection(newText.length)
        isSettingTextFromJavaScript = false
        if (wasComposing && hasFocus()) context.getSystemService(InputMethodManager::class.java).restartInput(this)

        return true
    }

    companion object {
        private val keyboardInputTypes = mapOf(
            "numeric" to InputType.TYPE_CLASS_NUMBER,
            "number-pad" to InputType.TYPE_CLASS_NUMBER,
            "decimal-pad" to (InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL),
            "phone-pad" to InputType.TYPE_CLASS_PHONE,
            "email-address" to (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS),
            "url" to (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI),
        )

        private val capitalizationFlags = mapOf(
            "sentences" to InputType.TYPE_TEXT_FLAG_CAP_SENTENCES,
            "words" to InputType.TYPE_TEXT_FLAG_CAP_WORDS,
            "characters" to InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS,
        )

        // The values of View.AUTOFILL_HINT_* and androidx's HintConstants.
        private val autofillHintsByAutoComplete = mapOf(
            "email" to "emailAddress",
            "name" to "personName",
            "given-name" to "personGivenName",
            "family-name" to "personFamilyName",
            "username" to "username",
            "current-password" to "password",
            "new-password" to "newPassword",
            "one-time-code" to "smsOTPCode",
            "tel" to "phone",
            "postal-code" to "postalCode",
        )

        private val returnKeyActions = mapOf(
            "done" to EditorInfo.IME_ACTION_DONE,
            "go" to EditorInfo.IME_ACTION_GO,
            "next" to EditorInfo.IME_ACTION_NEXT,
            "search" to EditorInfo.IME_ACTION_SEARCH,
            "send" to EditorInfo.IME_ACTION_SEND,
        )

        /**
         * A variation is one value, not a flag to add: a hidden number keeps its pad and flags (a PIN), anything
         * else becomes a text password.
         */
        private fun secureInputType(keyboardInputType: Int): Int {
            val inputClass = keyboardInputType and InputType.TYPE_MASK_CLASS

            if (inputClass != InputType.TYPE_CLASS_NUMBER && inputClass != InputType.TYPE_CLASS_PHONE) {
                return InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            }

            val numberFlags = keyboardInputType and InputType.TYPE_MASK_FLAGS

            return InputType.TYPE_CLASS_NUMBER or numberFlags or InputType.TYPE_NUMBER_VARIATION_PASSWORD
        }
    }
}

/**
 * Digits and one decimal separator, "." or ",". Android's own decimal filter takes only "." but keyboards in
 * many locales (pt-BR, de, fr...) show ",", which it would drop without a word: "180,4" would become 1804.
 */
private class DecimalKeyListener(private val keyboardInputType: Int) : NumberKeyListener() {
    override fun getAcceptedChars() = ACCEPTED_CHARS

    // The number pad, where a key listener would otherwise open the text keyboard.
    override fun getInputType() = keyboardInputType

    override fun filter(source: CharSequence, start: Int, end: Int, dest: Spanned, dstart: Int, dend: Int): CharSequence? {
        val digitsOnly = super.filter(source, start, end, dest, dstart, dend)
        val typed = digitsOnly ?: source.subSequence(start, end)
        var hasSeparator = dest.removeRange(dstart, dend).any(::isSeparator)
        val kept = typed.filter { char ->
            if (!isSeparator(char)) return@filter true
            if (hasSeparator) return@filter false

            hasSeparator = true
            true
        }

        return if (kept.length == typed.length) digitsOnly else kept
    }

    companion object {
        private val ACCEPTED_CHARS = "0123456789.,".toCharArray()

        private fun isSeparator(char: Char) = char == '.' || char == ','
    }
}

/** A Switch that tells JS's own changes (v-model) apart from the user's. */
class ToggleSwitch(context: Context) : Switch(context) {
    var isSettingFromJavaScript = false
        private set

    fun setCheckedFromJavaScript(checked: Boolean) {
        isSettingFromJavaScript = true
        isChecked = checked
        isSettingFromJavaScript = false
    }
}
