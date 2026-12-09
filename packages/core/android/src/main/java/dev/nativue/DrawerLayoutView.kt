package dev.nativue

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.accessibility.AccessibilityEvent
import android.view.animation.DecelerateInterpolator
import kotlin.math.abs

/**
 * View behind <Drawer>: children are [content, scrim, panel]. The panel slides in from its side over the
 * content, which the scrim dims. JS owns whether it's open; a drag, a tap on the scrim or the system back is
 * reported so JS follows. Driven natively, so the panel follows the finger.
 */
class DrawerLayoutView(context: Context) : ContainerView(context) {
    var onOpenChange: (open: Boolean) -> Unit = {}
    var isSwipeEnabled = true
        set(value) {
            field = value
            requestLayout()
        }

    var isOnRight = false
        set(value) {
            field = value
            apply(progress)
            requestLayout()
        }

    var isOpen = false
        private set

    /** 0 closed, 1 open. */
    private var progress = 0f
    private var progressAtStart = 0f
    private var startX = 0f
    private var startY = 0f
    private var isDragCandidate = false
    private var isDownOnScrim = false
    private var isDragging = false
    private var velocityTracker: VelocityTracker? = null
    private var animator: ValueAnimator? = null
    private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
    private val edgeWidth = dp(24f)

    private val contentView: View? get() = if (childCount > 2) getChildAt(0) else null
    private val scrimView: View? get() = if (childCount > 2) getChildAt(1) else null
    private val panelView: View? get() = if (childCount > 2) getChildAt(2) else null
    private val panelWidth: Float get() = (panelView?.width ?: 0).coerceAtLeast(1).toFloat()

    /** +1 when dragging toward the panel's side opens it. */
    private val openingDirection: Float get() = if (isOnRight) -1f else 1f

    init {
        clipChildren = true
    }

    override fun onViewAdded(child: View) {
        super.onViewAdded(child)
        apply(progress)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        apply(progress)
        reserveEdgeFromSystemGestures()
    }

    /**
     * With gesture navigation, the system takes swipes from the screen's edges for back: the middle of the
     * drawer's edge is kept for it (Android lets an app keep up to 200dp of each edge), unless the item's
     * screen can go back.
     */
    private fun reserveEdgeFromSystemGestures() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return

        val edgeHeight = minOf(dp(200f), height)
        val top = (height - edgeHeight) / 2
        val left = if (isOnRight) width - edgeWidth else 0
        val isEdgeForDrawer = isSwipeEnabled && !contentCanGoBack

        systemGestureExclusionRects =
            if (isEdgeForDrawer) listOf(Rect(left, top, left + edgeWidth, top + edgeHeight)) else emptyList()
    }

    /** From JS: animates there, unreported. */
    fun setOpen(open: Boolean) {
        if (open != isOpen) settle(open)
    }

    /** The system back closes an open drawer first. */
    fun closeByUser() {
        settle(false)
        onOpenChange(false)
    }

    /** Open, horizontal drags anywhere close it and a tap on the scrim too. Closed, a drag from the edge opens it. */
    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        trackVelocity(event)

        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                startX = event.x
                startY = event.y
                progressAtStart = progress
                isDragging = false
                isDragCandidate = isSwipeEnabled && (isOpen || (isAtEdge(event.x) && !contentCanGoBack))
                isDownOnScrim = isOpen && !isOnPanel(event.x)

                return isDownOnScrim
            }

            MotionEvent.ACTION_MOVE -> {
                val deltaX = event.x - startX

                if (isDragCandidate && !isDragging && abs(deltaX) > touchSlop && abs(deltaX) > abs(event.y - startY)) {
                    startDragging(event)
                    parent?.requestDisallowInterceptTouchEvent(true)
                }
            }
        }

        return isDragging
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        trackVelocity(event)

        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> {
                if (isDragCandidate && !isDragging && abs(event.x - startX) > touchSlop) startDragging(event)

                val deltaX = event.x - startX

                if (isDragging) apply((progressAtStart + deltaX * openingDirection / panelWidth).coerceIn(0f, 1f))
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                velocityTracker?.computeCurrentVelocity(1000)
                val velocity = (velocityTracker?.xVelocity ?: 0f) / resources.displayMetrics.density * openingDirection
                velocityTracker?.recycle()
                velocityTracker = null

                if (isDragging) {
                    val open = velocity > 500 || (progress > 0.5f && velocity > -500)
                    settle(open)
                    onOpenChange(open)
                } else if (isDownOnScrim && event.actionMasked == MotionEvent.ACTION_UP) {
                    closeByUser()
                }
                isDragging = false
            }
        }

        return true
    }

    /** Grabbed mid-animation, the panel stops where it is and follows the finger from there. */
    private fun startDragging(event: MotionEvent) {
        animator?.cancel()
        isDragging = true
        startX = event.x
        progressAtStart = progress
    }

    /**
     * The selected item's screen can go back, or a stack the drawer is in (up to the modal it's in: a
     * stack under that is another screen's): its edge is for that, not the drawer.
     */
    private val contentCanGoBack: Boolean
        get() = (contentView as? TabBarView)?.selectedTabCanGoBack == true || isInStackThatCanGoBack

    private val isInStackThatCanGoBack: Boolean
        get() {
            for (ancestor in generateSequence(parent as? View) { it.parent as? View }) {
                if (ancestor is ScreenView && ancestor.stackPresentation != "push") return false
                if (ancestor is ScreenStackView && ancestor.canGoBack) return true
            }

            return false
        }

    private fun trackVelocity(event: MotionEvent) {
        val tracker = velocityTracker ?: VelocityTracker.obtain().also { velocityTracker = it }
        tracker.addMovement(event)
    }

    private fun isAtEdge(x: Float): Boolean = if (isOnRight) x > width - edgeWidth else x < edgeWidth

    private fun isOnPanel(x: Float): Boolean {
        val panel = panelView ?: return false

        return x >= panel.left + panel.translationX && x <= panel.right + panel.translationX
    }

    private fun settle(open: Boolean) {
        isOpen = open
        updateAccessibility()

        animator?.cancel()
        animator = ValueAnimator.ofFloat(progress, if (open) 1f else 0f).apply {
            duration = 250
            interpolator = DecelerateInterpolator()
            addUpdateListener { apply(it.animatedValue as Float, hidesWhenClosed = false) }
            doOnEnd { apply(progress) }
            start()
        }
    }

    /**
     * The panel off screen by what's left to open, the scrim as dark as it's open. Both hidden once closed,
     * so the content takes touches again; not mid-animation, which would cut it short.
     */
    private fun apply(newProgress: Float, hidesWhenClosed: Boolean = true) {
        progress = newProgress

        val visibility = if (progress > 0f || isOpen || !hidesWhenClosed) View.VISIBLE else View.INVISIBLE

        panelView?.translationX = (if (isOnRight) 1f else -1f) * panelWidth * (1f - progress)
        panelView?.visibility = visibility
        scrimView?.alpha = progress
        scrimView?.visibility = visibility
    }

    /** Open, the panel is all TalkBack reads. */
    private fun updateAccessibility() {
        contentView?.importantForAccessibility =
            if (isOpen) View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        if (isOpen) panelView?.sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_FOCUSED)
    }
}
