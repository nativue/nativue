package dev.nativue

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Rect
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * View behind <Pager>: its <Screen> children side by side, dragged and flung from one to the next. JS owns
 * the selected page; a swipe to another is reported (`onPageSelect`), and the position follows the drag:
 * 1.5 is halfway from the second page to the third. The screens fill it, translated to their place.
 */
class PagerView(context: Context) : ContainerView(context) {
    var onPageSelect: (index: Int) -> Unit = {}

    /** Set while an Animated.event maps the position. */
    var onPositionChange: ((position: Double) -> Unit)? = null

    /** From JS. The echo of a page the user swiped to, arriving after another swipe, doesn't move it. */
    var selectedIndex: Int
        get() = selected
        set(value) {
            val echoIndex = reportedIndices.indexOf(value)

            if (echoIndex != -1) return repeat(echoIndex + 1) { reportedIndices.removeFirst() }

            reportedIndices.clear() // JS chose another page: what's left won't come back
            if (value == selected) return

            selected = value
            if (!isDragging) settle(on = value)
        }

    private var selected = 0

    /** Pages the user swiped to, reported, whose selection JS hasn't sent back yet. */
    private val reportedIndices = ArrayDeque<Int>()

    private val pages: List<ScreenView>
        get() = screenChildren()

    /** Pixels scrolled from the first page. */
    private var offset = 0f
    private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
    private var startX = 0f
    private var startY = 0f
    private var startOffset = 0f
    private var isDragging = false
    private var velocityTracker: VelocityTracker? = null
    private var settling: ValueAnimator? = null

    init {
        clipChildren = true
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        if (!isDragging && settling == null) offset = selected * width.toFloat()
        applyOffset()
    }

    override fun onViewAdded(child: View) {
        super.onViewAdded(child)
        applyOffset()
    }

    // A page gone (a guard hid its tab): back on a page that's still there, without sliding.
    override fun onViewRemoved(child: View) {
        super.onViewRemoved(child)
        cancelSettling()
        reportedIndices.clear()
        selected = selected.coerceAtMost((pages.size - 1).coerceAtLeast(0))
        offset = selected * width.toFloat()
        applyOffset()
    }

    // Pages off screen hide: back and TalkBack only reach the one showing.
    private fun applyOffset() {
        pages.forEachIndexed { index, page ->
            page.translationX = index * width - offset
            page.visibility = if (abs(page.translationX) < width) View.VISIBLE else View.INVISIBLE
        }
        if (width > 0) onPositionChange?.invoke((offset / width).toDouble())
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                startX = event.x
                startY = event.y
                isDragging = false
                velocityTracker?.recycle()
                velocityTracker = VelocityTracker.obtain().also { it.addMovement(event) }
            }

            // A child (a press, a vertical list) took the whole touch.
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> endTouch()

            MotionEvent.ACTION_MOVE -> {
                velocityTracker?.addMovement(event)
                val distanceX = event.x - startX
                val isHorizontal = abs(distanceX) > touchSlop && abs(distanceX) > abs(event.y - startY)

                // A list that scrolls sideways under the finger goes first, as on iOS.
                if (isHorizontal && !canChildScroll(event.x, event.y, direction = if (distanceX < 0) 1 else -1)) {
                    startDrag(event)
                }
            }
        }

        return isDragging
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked != MotionEvent.ACTION_DOWN) velocityTracker?.addMovement(event)

        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> {
                if (!isDragging && abs(event.x - startX) > touchSlop) startDrag(event)
                if (!isDragging) return true

                val lastOffset = (pages.size - 1).coerceAtLeast(0) * width.toFloat()

                offset = (startOffset - (event.x - startX)).coerceIn(0f, lastOffset)
                applyOffset()
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> if (isDragging) release() else endTouch()
        }

        return true
    }

    private fun startDrag(event: MotionEvent) {
        cancelSettling()
        isDragging = true
        startX = event.x
        startOffset = offset
        parent?.requestDisallowInterceptTouchEvent(true)
    }

    private fun endTouch() {
        velocityTracker?.recycle()
        velocityTracker = null
    }

    /** A fling goes to the next page; otherwise the nearest one. */
    private fun release() {
        val tracker = velocityTracker
        tracker?.computeCurrentVelocity(1000)
        val velocity = tracker?.xVelocity ?: 0f

        endTouch()
        isDragging = false
        if (width == 0) return

        val position = offset / width
        val index = when {
            velocity < -dp(400f) -> position.toInt() + 1
            velocity > dp(400f) -> position.toInt().let { if (position % 1f == 0f) it - 1 else it }
            else -> position.roundToInt()
        }.coerceIn(0, (pages.size - 1).coerceAtLeast(0))

        settle(on = index)
        if (index == selected) return

        selected = index
        reportedIndices.addLast(index)
        onPageSelect(index)
    }

    private fun settle(on: Int) {
        cancelSettling()
        if (!isLaidOut) return

        val start = offset
        val end = on * width.toFloat()

        settling = ValueAnimator.ofFloat(start, end).apply {
            duration = TRANSITION_DURATION_MS
            interpolator = emphasizedInterpolator
            addUpdateListener { animator ->
                offset = animator.animatedValue as Float
                applyOffset()
            }
            doOnEnd { if (settling === this) settling = null }
            start()
        }
    }

    private fun cancelSettling() {
        val animator = settling

        settling = null
        animator?.cancel()
    }

    /** Whether a view under (x, y) scrolls sideways that way: it keeps the drag. */
    private fun canChildScroll(x: Float, y: Float, direction: Int): Boolean {
        val pagePosition = IntArray(2).also(::getLocationOnScreen)
        val point = intArrayOf(pagePosition[0] + x.toInt(), pagePosition[1] + y.toInt())
        val bounds = Rect()
        val queue = ArrayDeque<View>(pages)

        while (queue.isNotEmpty()) {
            val view = queue.removeFirst()
            val location = IntArray(2).also(view::getLocationOnScreen)

            bounds.set(location[0], location[1], location[0] + view.width, location[1] + view.height)
            if (!view.isShown || !bounds.contains(point[0], point[1])) continue
            if (view.canScrollHorizontally(direction)) return true
            if (view is ViewGroup) for (index in 0 until view.childCount) queue.add(view.getChildAt(index))
        }

        return false
    }
}
