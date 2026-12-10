package dev.nativue

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs
import kotlin.math.roundToInt

// The views behind <ScreenStack>, <Screen> and <TabBar>, in Material 3's look: a top app bar, screens
// that slide in, sheets that slide up and are dragged down, and a bottom navigation bar. JS owns the
// stack and the selected tab; what the user does natively (back, a dragged sheet, a tab tap) is
// reported so JS updates them.

internal const val TRANSITION_DURATION_MS = 350L
internal val emphasizedInterpolator = PathInterpolator(0.2f, 0f, 0f, 1f)
private const val SCRIM = 0x52000000

fun View.dp(value: Float): Int = (value * resources.displayMetrics.density).roundToInt()

/** Where [this] is inside [ancestor], ignoring transforms (a sliding screen's insets don't change). */
fun View.offsetIn(ancestor: View): Pair<Int, Int> {
    var x = 0
    var y = 0
    var view: View = this

    while (view !== ancestor) {
        x += view.left
        y += view.top
        val parent = view.parent as? View ?: break
        x -= parent.scrollX
        y -= parent.scrollY
        view = parent
    }

    return Pair(x, y)
}

/**
 * View behind <Screen>: [content] holds the screen's views (laid out by Yoga), [header] floats above it.
 * The screen's Yoga node is padded by the header's height, so the content starts below it.
 */
@SuppressLint("ViewConstructor")
class ScreenView(context: Context) : ContainerView(context), ThemeAware {
    val content = ContainerView(context)
    val header = ScreenHeader(context)

    var onEvent: (eventName: String, payload: Any?) -> Unit = { _, _ -> }

    /** Left, top, right, bottom, in dp, as last sent to useSafeAreaInsets(). */
    var reportedSafeAreaInsets: List<Float>? = null

    var headerShown = true
        set(value) {
            field = value
            header.visibility = if (value) View.VISIBLE else View.GONE
            updateShape()
        }

    /** The `header` option: JS draws the header, as the content's first view. */
    var hasCustomHeader = false
        set(value) {
            field = value
            updateShape()
        }

    /** A sheet with a custom header, which draws none, still shows where to drag. */
    private val floatingDragHandle = DragHandle(context)

    /** "push", "modal", "formSheet" or "fullScreenModal". */
    var stackPresentation = "push"
        set(value) {
            field = value
            (parent as? ScreenStackView)?.updateSheetGroups()
        }

    /** "default", "none", "fade", "slideFromBottom", "slideFromRight" or "slideFromLeft": in and out. */
    var animation = "default"

    val isModal: Boolean
        get() = stackPresentation != "push"

    val isSheet: Boolean
        get() = stackPresentation == "modal" || stackPresentation == "formSheet"

    /** Tab bar item: { label, svg, systemImage, badge }. */
    var tabBarItem: Map<*, *> = emptyMap<String, Any>()
        set(value) {
            field = value
            (parent as? TabBarView)?.updateItems()
        }

    /** Pixels the status bar covers at the screen's top; the header extends under it. */
    var topInset = 0
        set(value) {
            field = value
            header.setPadding(0, value, 0, 0)
        }

    /** usePreventRemove: a sheet dragged down goes back up, and JS, told as for any dismissal, asks. */
    var preventsRemove = false

    /**
     * The sheet this screen is in: itself, or, for a screen pushed inside a sheet's group, the group's
     * first screen, which keeps the group's detent and position. Set by its stack.
     */
    var sheetOwner: ScreenView? = null
        set(value) {
            field = value
            updateShape()
        }

    /** A sheet's group: itself and the screens pushed inside it. Set by its stack. */
    var sheetGroup: List<ScreenView> = emptyList()

    /** Sliding out with its sheet's group: it stays in it until it's removed. */
    var isLeavingWithSheet = false

    /** Added on top, hidden until its slide in starts. */
    var isWaitingToSlideIn = false

    /** A formSheet's heights, as fractions of its full height, smallest first: it opens at the smallest. */
    var sheetDetents = listOf(1f)
        set(value) {
            val sortedDetents = value.sorted()

            if (sortedDetents == field) return // the same options rendered again: it stays where it is

            field = sortedDetents
            detentIndex = 0
            stopSheetSettling()
            // Dragged or settling, its translation was the sheet's; sliding in, it's the slide's.
            if (sheetPosition != null) sheetGroup.forEach { screen -> screen.translationY = 0f }
            sheetPosition = null
            onNeedsLayout()
        }

    private var detentIndex = 0

    private val activeDetents: List<Float>
        get() = if (stackPresentation == "formSheet") sheetDetents else listOf(1f)

    private val currentDetent: Float
        get() = activeDetents[detentIndex.coerceAtMost(activeDetents.lastIndex)]

    /** The fraction of its full height a sheet is laid out at: its detent's, its tallest while it moves. */
    val sheetLayoutFraction: Float
        get() = if (sheetPosition != null) activeDetents.last() else currentDetent

    /** Pixels from the stack's top a sheet stops at, at its largest: below the status bar. */
    var sheetTopLimit = 0f

    var onNeedsLayout: () -> Unit = {}

    /**
     * Pixels from the stack's top a sheet is at while dragged or settling: its group is laid out at its
     * tallest meanwhile, and translated here, so a drag lays the tree out twice, not on every move.
     */
    private var sheetPosition: Float? = null

    /** Settled on a detent: the translation stays until the new top lands, so it doesn't jump. */
    private var isSettlingOnDetent = false

    /** Dragged away: its translation is the slide out's now. */
    private var isLeaving = false

    /** Used by its whole group: a screen pushed inside a sheet drags it, with one settle at a time. */
    private val ownSheetDrag = SheetDrag(
        this,
        canDismiss = { sheetGroup.none { screen -> screen.preventsRemove } },
        detentOffsets = ::detentOffsets,
        readOffset = ::sheetOffset,
        writeOffset = ::moveSheet,
        lowestVisibleHeight = ::lowestVisibleHeight,
        onDetentChange = ::settleOnDetent,
    ) {
        // Where it is stays (laid out at its tallest, translated): the slide out takes it from there.
        if (sheetGroup.none { screen -> screen.preventsRemove }) isLeaving = true
        onEvent("dismissed", null)
    }

    private val sheetDrag: SheetDrag
        get() = owner().ownSheetDrag

    init {
        applyThemeColors()
        clipChildren = true
        addView(content)
        addView(header)
        addView(floatingDragHandle)
        floatingDragHandle.visibility = View.GONE
        header.onEvent = { eventName, payload -> onEvent(eventName, payload) }
        header.onSearchingChange = { onNeedsLayout() } // the bridge updates what back does
    }

    override fun applyThemeColors() {
        // The same drawable: a sheet keeps its rounded corners.
        (background as? GradientDrawable ?: GradientDrawable().also { background = it }).setColor(ThemeColors.surface)
    }

    fun stopSheetSettling() {
        ownSheetDrag.cancelSettling()
        isSettlingOnDetent = false
    }

    /** dp the content starts at: below the header, or at the top without one. */
    val contentTop: Float
        get() = if (headerShown) (topInset + header.barHeight) / resources.displayMetrics.density else 0f

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        content.measure(exactly(measuredWidth), exactly(measuredHeight))
        header.measure(exactly(measuredWidth), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
        floatingDragHandle.measure(exactly(dp(32f)), exactly(dp(4f)))
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        content.layout(0, 0, right - left, bottom - top)
        header.layout(0, 0, right - left, header.measuredHeight)

        val handleLeft = (right - left - floatingDragHandle.measuredWidth) / 2
        val handleTop = topInset + dp(16f)
        floatingDragHandle.layout(
            handleLeft,
            handleTop,
            handleLeft + floatingDragHandle.measuredWidth,
            handleTop + floatingDragHandle.measuredHeight,
        )

        followSheet()
    }

    private fun owner(): ScreenView = sheetOwner ?: this

    private fun followSheet() {
        val owner = sheetOwner ?: return
        val position = owner.sheetPosition

        if (owner.isLeaving) return
        if (position != null) translationY = position - top else if (owner.isSettlingOnDetent) translationY = 0f
    }

    // Kept for a sheet sliding out, already removed from its stack.
    private var knownStackHeight = 0f

    private val stackHeight: Float
        get() = (parent as? View)?.height?.toFloat()?.also { height -> knownStackHeight = height } ?: knownStackHeight

    /** Pixels from the stack's top the sheet rests at, on its detent. */
    private val restingTop: Float
        get() = sheetTop(currentDetent, stackHeight, sheetTopLimit)

    /** Where each detent puts the sheet, in pixels from where it rests. */
    private fun detentOffsets(): List<Float> =
        activeDetents.map { fraction -> sheetTop(fraction, stackHeight, sheetTopLimit) - restingTop }

    /** How far below its resting top the sheet is (above: negative), wherever it's laid out. */
    private fun sheetOffset(): Float = (sheetPosition?.takeIf { !isLeaving } ?: (top + translationY)) - restingTop

    private fun lowestVisibleHeight(): Float = stackHeight - sheetTop(activeDetents.first(), stackHeight, sheetTopLimit)

    /** How much of a sheet shows, from 1 at its resting detent (or above) to 0 gone: the scrim follows it. */
    val sheetPresence: Float
        get() {
            val visibleHeight = stackHeight - restingTop

            return if (visibleHeight <= 0) 1f else 1 - (sheetOffset() / visibleHeight).coerceIn(0f, 1f)
        }

    private fun moveSheet(offset: Float) {
        val isFirstMove = sheetPosition == null

        isSettlingOnDetent = false
        sheetPosition = restingTop + offset
        sheetGroup.forEach { screen -> screen.followSheet() }
        if (isFirstMove) onNeedsLayout() // at its tallest while it moves
    }

    private fun settleOnDetent(index: Int) {
        if (index !in activeDetents.indices) return

        detentIndex = index
        sheetPosition = null
        isSettlingOnDetent = true
        onNeedsLayout()
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        if (sheetOwner == null) return false
        if (event.actionMasked == MotionEvent.ACTION_DOWN) owner().isLeaving = false // JS kept it: it drags again

        return sheetDrag.shouldIntercept(event, dragAreaBottom)
    }

    // Its header drags it (above), and so does content no child takes (onTouchEvent). A list shares each
    // drag through nested scrolling, as on iOS: up, the sheet grows to its tallest, then the list scrolls;
    // down, the list scrolls back to its top, then the sheet follows. Maps, web views and pans keep theirs.
    override fun onStartNestedScroll(child: View, target: View, axes: Int): Boolean =
        sheetOwner != null && axes and SCROLL_AXIS_VERTICAL != 0

    override fun onNestedScrollAccepted(child: View, target: View, axes: Int) {
        super.onNestedScrollAccepted(child, target, axes)
        sheetDrag.beginSharedDrag()
    }

    override fun onNestedPreScroll(target: View, dx: Int, dy: Int, consumed: IntArray) {
        consumed[1] = sheetDrag.takeShare(dy.toFloat(), contentIsAtTop = !target.canScrollVertically(-1)).roundToInt()
    }

    // What the list couldn't scroll: past its top in the same drag, the sheet follows.
    override fun onNestedScroll(target: View, dxConsumed: Int, dyConsumed: Int, dxUnconsumed: Int, dyUnconsumed: Int) {
        if (dyUnconsumed < 0) sheetDrag.takeShare(dyUnconsumed.toFloat(), contentIsAtTop = true)
    }

    override fun onNestedPreFling(target: View, velocityX: Float, velocityY: Float): Boolean =
        sheetDrag.takeFling(velocityY)

    override fun onStopNestedScroll(child: View) {
        super.onStopNestedScroll(child)
        sheetDrag.endSharedDrag()
    }

    /**
     * Pixels from the top a sheet's drag starts in: its header, native or custom (at least its handle's
     * strip). Without either (a nested layout's), as tall as the native one would be.
     */
    private val dragAreaBottom: Float
        get() {
            if (!hasCustomHeader) return (topInset + header.barHeight).toFloat()

            // The router puts a custom header first in the content's wrapper.
            val customHeader = (content.getChildAt(0) as? ViewGroup)?.getChildAt(0)

            return maxOf(customHeader?.bottom ?: 0, topInset + dp(40f)).toFloat()
        }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean = sheetOwner != null && sheetDrag.onTouchEvent(event)

    private fun updateShape() {
        val isInSheet = sheetOwner != null
        val radius = if (isInSheet) dp(28f).toFloat() else 0f

        (background as GradientDrawable).cornerRadii = floatArrayOf(radius, radius, radius, radius, 0f, 0f, 0f, 0f)
        clipToOutline = isInSheet
        header.showsDragHandle = isInSheet
        floatingDragHandle.visibility = if (isInSheet && hasCustomHeader) View.VISIBLE else View.GONE
    }
}

class DragHandle(context: Context) : View(context), ThemeAware {
    init {
        background = GradientDrawable().apply { cornerRadius = dp(2f).toFloat() }
        applyThemeColors()
    }

    override fun applyThemeColors() {
        (background as GradientDrawable).setColor(ThemeColors.onSurfaceVariant and 0x66FFFFFF)
    }
}

/**
 * How far from its stack's top a sheet starts, in the same unit: at `fraction` of its full height (from
 * `topLimit` down), as iOS's detents measure.
 */
fun sheetTop(fraction: Float, stackHeight: Float, topLimit: Float) = topLimit + (stackHeight - topLimit) * (1 - fraction)

/**
 * Drags a sheet from its top area, between its detents (offsets from where it's laid out); far or fast
 * enough below the smallest dismisses it, otherwise it settles on the nearest.
 */
class SheetDrag(
    private val sheet: View,
    private val canDismiss: () -> Boolean = { true },
    private val detentOffsets: () -> List<Float> = { listOf(0f) },
    private val readOffset: () -> Float = { sheet.translationY },
    private val writeOffset: (Float) -> Unit = { sheet.translationY = it },
    /** How much of it shows at its smallest detent: dragged a quarter of that below, it closes. */
    private val lowestVisibleHeight: () -> Float = { sheet.height.toFloat() },
    private val onDetentChange: (index: Int) -> Unit = {},
    private val onDismiss: () -> Unit,
) {
    private val touchSlop = ViewConfiguration.get(sheet.context).scaledTouchSlop
    private var startX = 0f
    private var startY = 0f
    private var startOffset = 0f
    private var isDragging = false
    private var velocityTracker: VelocityTracker? = null
    private var settling: ValueAnimator? = null

    /** A touch stopped it settling: if no drag follows, it settles again when the touch ends. */
    private var wasSettlingInterrupted = false

    /** Stops settling on a detent, without reaching it. */
    fun cancelSettling() {
        val animator = settling

        settling = null
        animator?.cancel()
    }

    /** Whether a touch starting in its drag area (pixels from its top) has become its drag. */
    fun shouldIntercept(event: MotionEvent, dragAreaBottom: Float): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                wasSettlingInterrupted = settling != null
                cancelSettling() // grabbed again while settling: the finger takes it from there
                startX = event.rawX
                startY = event.rawY
                startOffset = readOffset()
                isDragging = false
                velocityTracker = VelocityTracker.obtain().also { it.addMovement(event) }
                return false
            }

            MotionEvent.ACTION_MOVE -> {
                velocityTracker?.addMovement(event)
                val startedInDragArea = startY - sheet.offsetOnScreenY() < dragAreaBottom
                val distance = event.rawY - startY

                isDragging = startedInDragArea && isVertical(event) &&
                    (distance > 0 || canGrow())
            }

            // A tap (taken by a child) on a sheet that was settling.
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> if (wasSettlingInterrupted && !isDragging) settle(0f)
        }

        return isDragging
    }

    /** Whether a taller detent is above where it is; a pixel off is rounding (layout is in whole pixels). */
    fun canGrow(): Boolean = highestOffset() < readOffset() - 1f

    private fun isVertical(event: MotionEvent): Boolean {
        val distance = abs(event.rawY - startY)

        return distance > touchSlop && distance > abs(event.rawX - startX)
    }

    private var hasSharedDragMoved = false

    fun beginSharedDrag() {
        wasSettlingInterrupted = wasSettlingInterrupted || settling != null
        cancelSettling()
        hasSharedDragMoved = false
    }

    /**
     * Its share of a scroll view's drag step: [scrollDelta] is the content's (positive scrolls it down,
     * the finger going up). Up, it grows to its tallest; down, it follows once the content is at its top.
     * Returns what it took, in the content's terms.
     */
    fun takeShare(scrollDelta: Float, contentIsAtTop: Boolean): Float {
        val offset = readOffset()
        val newOffset = when {
            scrollDelta > 0 -> maxOf(offset - scrollDelta, highestOffset())
            scrollDelta < 0 && contentIsAtTop -> offset - scrollDelta
            else -> return 0f
        }

        if (newOffset == offset) return 0f

        writeOffset(newOffset)
        (sheet.parent as? View)?.invalidate() // the scrim follows the sheet
        hasSharedDragMoved = true

        return offset - newOffset
    }

    /**
     * A fling at the end of a shared drag: it settles with it, unless it's at its tallest and the content
     * flings on. [scrollVelocity] is the content's (positive scrolls it down).
     */
    fun takeFling(scrollVelocity: Float): Boolean {
        if (!hasSharedDragMoved) return false

        hasSharedDragMoved = false
        val reachedTallest = readOffset() <= highestOffset()

        if (reachedTallest && scrollVelocity > 0) {
            settle(0f)
            return false
        }

        release(-scrollVelocity)

        return true
    }

    fun endSharedDrag() {
        if (hasSharedDragMoved) {
            hasSharedDragMoved = false
            release(0f)
        } else if (wasSettlingInterrupted) {
            settle(0f) // the list took the whole drag: the sheet finishes settling
        }
    }

    private fun highestOffset(): Float = detentOffsets().minOrNull() ?: 0f

    @SuppressLint("ClickableViewAccessibility")
    fun onTouchEvent(event: MotionEvent): Boolean {
        velocityTracker?.addMovement(event)

        // Content no child takes: a drag once it's vertical; a tap does nothing.
        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> {
                if (!isDragging) isDragging = isVertical(event)
                if (!isDragging) return true

                writeOffset((startOffset + event.rawY - startY).coerceAtLeast(highestOffset()))
                (sheet.parent as? View)?.invalidate() // the scrim follows the sheet
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> if (isDragging) finishDrag() else endTap()
        }

        return true
    }

    private fun endTap() {
        velocityTracker?.recycle()
        velocityTracker = null
        if (wasSettlingInterrupted) settle(0f)
    }

    private fun finishDrag() {
        val tracker = velocityTracker
        tracker?.computeCurrentVelocity(1000)
        val velocity = tracker?.yVelocity ?: 0f
        tracker?.recycle()
        velocityTracker = null
        isDragging = false

        release(velocity)
    }

    /** Let go with [velocity] (positive: down): it closes if far or fast enough, otherwise it settles. */
    private fun release(velocity: Float) {
        wasSettlingInterrupted = false

        val offset = readOffset()
        val lowestOffset = detentOffsets().maxOrNull() ?: 0f
        val isBelowLowest = offset >= lowestOffset
        val isDismissing = offset > lowestOffset + lowestVisibleHeight() / 4f ||
            (isBelowLowest && velocity > sheet.dp(1000f))

        if (isDismissing) onDismiss()
        if (isDismissing && canDismiss()) return

        settle(velocity, toLowest = isDismissing)
    }

    /** To the nearest detent; a fling carries on a little, to the next one. */
    private fun settle(velocity: Float, toLowest: Boolean = false) {
        wasSettlingInterrupted = false

        val offsets = detentOffsets()
        val offset = readOffset()
        val lowestOffset = offsets.maxOrNull() ?: 0f

        val projectedOffset = offset + velocity * 0.15f
        val index = offsets.indices.minByOrNull { abs(offsets[it] - projectedOffset) } ?: 0
        val targetOffset = if (toLowest) lowestOffset else offsets.getOrElse(index) { 0f }
        val targetIndex = offsets.indexOf(targetOffset).coerceAtLeast(0)

        cancelSettling()
        settling = ValueAnimator.ofFloat(offset, targetOffset).apply {
            duration = 250
            interpolator = emphasizedInterpolator
            addUpdateListener { animator ->
                writeOffset(animator.animatedValue as Float)
                (sheet.parent as? View)?.invalidate()
            }
            doOnEnd { if (settling === this) onDetentChange(targetIndex) }
            start()
        }
    }

    private fun View.offsetOnScreenY(): Float {
        val location = IntArray(2)
        getLocationOnScreen(location)

        return location[1].toFloat()
    }
}

/** Material 3's small top app bar (large with `headerLargeTitle`): back arrow, title and text actions. */
class ScreenHeader(context: Context) : LinearLayout(context), ThemeAware {
    var onEvent: (eventName: String, payload: Any?) -> Unit = { _, _ -> }

    private val dragHandle = DragHandle(context)
    private val row = LinearLayout(context)
    private val navigationButton = IconButton(context).apply {
        setIcon(R.drawable.nativue_arrow_back)
        color = ThemeColors.onSurface
    }
    private val leftItems = LinearLayout(context)
    private val title = textView(22f, Typeface.NORMAL)
    private val rightItems = LinearLayout(context)
    private val largeTitle = textView(28f, Typeface.NORMAL)
    private val searchButton = IconButton(context).apply { setIcon(R.drawable.nativue_search) }
    private val searchField = android.widget.EditText(context)
    private var navigationIcon: Int? = null

    /** The search field shows instead of the title and items; back closes it. */
    var isSearching = false
        private set

    var onSearchingChange: () -> Unit = {}

    var tintColor: Int? = null
        set(value) {
            field = value
            navigationButton.color = value ?: ThemeColors.onSurface
            tint(searchButton)
            listOf(leftItems, rightItems).forEach { items ->
                for (index in 0 until items.childCount) tint(items.getChildAt(index))
            }
        }

    private val actionColor: Int
        get() = tintColor ?: ThemeColors.onSurfaceVariant

    var showsDragHandle = false
        set(value) {
            field = value
            dragHandle.visibility = if (value) View.VISIBLE else View.GONE
        }

    var isLarge = false
        set(value) {
            field = value
            showTitles()
        }

    /** The bar's height without the status bar above it. */
    val barHeight: Int
        get() = dp(64f) + (if (isLarge) dp(88f) else 0) + (if (showsDragHandle) dp(22f) else 0)

    init {
        orientation = VERTICAL
        applyThemeColors()
        dragHandle.visibility = View.GONE
        addView(dragHandle, LayoutParams(dp(32f), dp(4f)).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            topMargin = dp(16f)
            bottomMargin = dp(2f)
        })

        row.gravity = Gravity.CENTER_VERTICAL
        row.setPadding(dp(4f), 0, dp(4f), 0)
        navigationButton.setOnClickListener { if (isSearching) closeSearch() else onEvent("dismissed", null) }
        row.addView(navigationButton, LayoutParams(dp(48f), dp(48f)))
        row.addView(leftItems)
        row.addView(title, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(12f) })
        row.addView(searchField, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(4f) })
        row.addView(searchButton, LayoutParams(dp(48f), dp(48f)))
        row.addView(rightItems)
        setUpSearch()
        addView(row, LayoutParams(LayoutParams.MATCH_PARENT, dp(64f)))

        largeTitle.visibility = View.GONE
        largeTitle.setPadding(dp(16f), 0, dp(16f), dp(28f))
        largeTitle.gravity = Gravity.BOTTOM
        addView(largeTitle, LayoutParams(LayoutParams.MATCH_PARENT, dp(88f)))
    }

    override fun applyThemeColors() {
        setBackgroundColor(ThemeColors.surface)
        listOf(title, largeTitle, searchField).forEach { it.setTextColor(ThemeColors.onSurface) }
        searchField.setHintTextColor(ThemeColors.onSurfaceVariant)
        tintColor = tintColor // repaints the navigation button and the items
    }

    fun setTitle(text: String?) {
        title.text = text
        largeTitle.text = text
    }

    /** Back arrow inside a stack, a close icon on a full screen modal, nothing on a group's first screen. */
    fun setNavigation(icon: Int?) {
        navigationIcon = icon
        if (!isSearching) showNavigation(icon)
    }

    private fun showNavigation(icon: Int?) {
        navigationButton.visibility = if (icon == null) View.GONE else View.VISIBLE
        icon?.let(navigationButton::setIcon)
        (title.layoutParams as LayoutParams).marginStart = dp(if (icon == null) 12f else 4f)
    }

    /**
     * [{ title?, image?, drawnIcon?, systemImage? }]: an icon shows as an icon button, otherwise the title as a
     * text button; SF Symbol names are iOS-only. Presses are reported with the side and index, since the
     * handlers live in JS.
     */
    fun setItems(value: Any?, side: String) {
        val items = if (side == "right") rightItems else leftItems
        items.removeAllViews()

        (value as? List<*>)?.filterIsInstance<Map<*, *>>()?.forEachIndexed { index, item ->
            val hasIcon = item["image"] != null || item["drawnIcon"] != null
            val button = if (hasIcon) IconButton(context).apply { setIcon(item) } else textButton(item["title"] as? String ?: "")
            val width = if (hasIcon) dp(48f) else LayoutParams.WRAP_CONTENT

            tint(button)
            button.contentDescription = item["title"] as? String
            button.setOnClickListener { onEvent("headeritempress", mapOf("side" to side, "index" to index)) }
            items.addView(button, LayoutParams(width, if (hasIcon) dp(48f) else dp(40f)))
        }
    }

    /** `options` is { placeholder }, or null for none. */
    fun setSearchBar(options: Map<*, *>?) {
        searchField.hint = options?.get("placeholder") as? String
        if (options == null) closeSearch()
        searchButton.visibility = if (options != null && !isSearching) View.VISIBLE else View.GONE
    }

    fun closeSearch() {
        if (!isSearching) return

        isSearching = false
        hideKeyboard(searchField)
        searchField.text.clear()
        searchField.visibility = View.GONE
        listOf(leftItems, rightItems, searchButton).forEach { it.visibility = View.VISIBLE }
        showTitles()
        showNavigation(navigationIcon)
        onEvent("searchcancel", null)
        onSearchingChange()
    }

    private fun openSearch() {
        isSearching = true
        listOf(leftItems, rightItems, searchButton).forEach { it.visibility = View.GONE }
        showTitles()
        searchField.visibility = View.VISIBLE
        showNavigation(ARROW_BACK)
        searchField.requestFocus()
        context.getSystemService(android.view.inputmethod.InputMethodManager::class.java)
            .showSoftInput(searchField, 0)
        onSearchingChange()
    }

    private fun showTitles() {
        title.visibility = when {
            isSearching -> View.GONE
            isLarge -> View.INVISIBLE
            else -> View.VISIBLE
        }
        largeTitle.visibility = if (isLarge && !isSearching) View.VISIBLE else View.GONE
    }

    private fun setUpSearch() {
        searchButton.visibility = View.GONE
        searchButton.contentDescription = "Search"
        searchButton.setOnClickListener { openSearch() }

        searchField.visibility = View.GONE
        searchField.background = null
        searchField.isSingleLine = true
        searchField.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
        searchField.imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH
        searchField.inputType = android.text.InputType.TYPE_CLASS_TEXT
        searchField.doAfterTextChange { text -> onEvent("searchchange", mapOf("text" to text)) }
        searchField.setOnEditorActionListener { _, _, event ->
            // A hardware Enter comes down and up.
            if (event != null && event.action != android.view.KeyEvent.ACTION_DOWN) return@setOnEditorActionListener true

            hideKeyboard(searchField)
            onEvent("searchsubmit", mapOf("text" to searchField.text.toString()))
            true
        }
    }

    private fun textButton(title: String) = textView(14f, Typeface.BOLD).apply {
        text = title
        gravity = Gravity.CENTER
        setPadding(dp(12f), 0, dp(12f), 0)
        background = ripple(dp(20f).toFloat())
    }

    private fun tint(item: View) {
        (item as? TextView)?.setTextColor(actionColor)
        (item as? IconButton)?.color = actionColor
    }

    private fun textView(size: Float, style: Int) = TextView(context).apply {
        setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
        setTextColor(ThemeColors.onSurface)
        typeface = typefaceOfWeight(context, if (style == Typeface.BOLD) 500 else 400)
        isSingleLine = true
        ellipsize = android.text.TextUtils.TruncateAt.END
        includeFontPadding = false
    }


    companion object {
        val ARROW_BACK = R.drawable.nativue_arrow_back
        val CLOSE = R.drawable.nativue_close
    }
}

private fun android.widget.EditText.doAfterTextChange(action: (String) -> Unit) {
    addTextChangedListener(object : android.text.TextWatcher {
        override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) {}

        override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) {}

        override fun afterTextChanged(text: android.text.Editable?) = action(text.toString())
    })
}

/** A 24dp icon in a 48dp round touch target with a ripple. */
class IconButton(context: Context) : FrameLayout(context) {
    private val icon = ImageView(context)

    var color: Int = 0
        set(value) {
            field = value
            icon.imageTintList = ColorStateList.valueOf(value)
        }

    init {
        background = ripple(dp(24f).toFloat())
        addView(icon, LayoutParams(dp(24f), dp(24f), Gravity.CENTER))
    }

    fun setIcon(drawable: Int) {
        icon.setImageResource(drawable)
    }

    /** A header item's icon: { image } or { drawnIcon }. */
    fun setIcon(item: Map<*, *>) {
        NavigationIcons.show(item, icon, dp(24f))
    }
}

/** A bounded press ripple, clipped to a rounded rectangle. */
fun ripple(cornerRadius: Float): RippleDrawable {
    val mask = GradientDrawable().apply {
        setColor(0xFFFFFFFF.toInt())
        this.cornerRadius = cornerRadius
    }

    return RippleDrawable(ColorStateList.valueOf(ThemeColors.ripple), null, mask)
}

/**
 * View behind <ScreenStack>: its <Screen> children, the top one showing. A screen added on top slides
 * in (a modal slides up), one removed from the top slides out; the screens under the top one hide.
 * A modal screen starts a group: the screens after it open inside it.
 */
class ScreenStackView(context: Context) : ContainerView(context) {
    private val screens: List<ScreenView>
        get() = screenChildren()

    init {
        clipChildren = true
    }

    /** Whether the system back gesture has something to pop here. */
    val canGoBack: Boolean
        get() = screens.size > 1

    /** The top screen asks JS to go; JS removes it, which slides it out. */
    fun goBack() {
        screens.lastOrNull()?.onEvent?.invoke("dismissed", null)
    }

    /** The second screen asks JS to go, which takes every one above it too, asking a guarded one once. */
    fun popToFirst() {
        screens.getOrNull(1)?.onEvent?.invoke("dismissed", null)
    }

    override fun onViewAdded(child: View) {
        updateHeaders()
        updateSheetGroups()

        val screen = child as? ScreenView ?: return
        val previous = screens.getOrNull(screens.size - 2) ?: return
        if (!isLaidOut || screens.last() !== screen) return showTopScreens()

        // After the batch that added it: a page's own options (its animation) come later in it.
        screen.isWaitingToSlideIn = true
        screen.visibility = View.INVISIBLE
        post {
            screen.isWaitingToSlideIn = false
            val currentPrevious = screens.getOrNull(screens.size - 2)

            if (screens.lastOrNull() === screen && currentPrevious != null) slideIn(screen, currentPrevious) else showTopScreens()
        }
    }

    /** Called instead of removeView for a screen: the top one slides out first. */
    fun removeScreen(screen: ScreenView) {
        if (screen.sheetOwner === screen) screen.stopSheetSettling() // a screen pushed inside leaves it settling

        if (screen.isLeavingWithSheet) return removeLeavingScreen(screen)
        if (isLaidOut && screen.sheetGroup.size > 1 && screens.lastOrNull() in screen.sheetGroup) {
            return slideSheetGroupOut(screen)
        }

        val isTop = screens.lastOrNull() === screen
        val previous = screens.getOrNull(screens.size - 2)

        if (!isTop || previous == null || !isLaidOut) {
            removeView(screen)
            updateHeaders()
            updateSheetGroups()
            showTopScreens()
            return
        }

        startViewTransition(screen)
        removeView(screen)
        updateHeaders()
        updateSheetGroups()
        previous.visibility = View.VISIBLE

        animateTransition(screen, entering = false, previous) {
            endViewTransition(screen)
            showTopScreens()
        }
    }

    /**
     * A sheet leaving with screens pushed inside it (JS removes it first): the group slides down as one,
     * and its screens, removed next, stay drawn until it's out.
     */
    private fun slideSheetGroupOut(sheet: ScreenView) {
        val group = sheet.sheetGroup
        val covered = screens.getOrNull(screens.indexOf(sheet) - 1)

        group.forEach { screen ->
            screen.isLeavingWithSheet = true
            startViewTransition(screen)
        }
        removeLeavingScreen(sheet)
        covered?.visibility = View.VISIBLE

        val startOffsets = group.map { screen -> screen.translationY }

        fun finish() {
            group.forEach(::endViewTransition)
            // Screens JS kept (only the sheet left, say) come back on their own.
            group.filter { screen -> screen.parent === this@ScreenStackView }.forEach { screen ->
                screen.isLeavingWithSheet = false
                screen.translationY = 0f
                screen.alpha = 1f
            }
            updateHeaders()
            updateSheetGroups()
            showTopScreens()
        }

        when (sheet.animation) {
            "none" -> finish()
            "fade" -> animate({ progress -> group.forEach { screen -> screen.alpha = 1 - progress } }, ::finish)
            else -> animate({ progress ->
                group.forEachIndexed { index, screen ->
                    screen.translationY = startOffsets[index] + (height - startOffsets[index]) * progress
                }
                invalidate() // the scrim follows the sheet
            }, ::finish)
        }
    }

    private fun removeLeavingScreen(screen: ScreenView) {
        removeView(screen)
        updateHeaders()
        updateSheetGroups()
    }

    private fun slideIn(screen: ScreenView, previous: ScreenView) {
        screen.visibility = View.VISIBLE
        previous.visibility = View.VISIBLE
        animateTransition(screen, entering = true, previous) { showTopScreens() }
    }

    /**
     * By the screen's `animation`. Pushes slide horizontally by default, the previous screen moving a
     * quarter of the way; modals slide up over the previous screen, which stays.
     */
    private fun animateTransition(screen: ScreenView, entering: Boolean, previous: ScreenView, onEnd: () -> Unit) {
        when (screen.animation) {
            "none" -> return onEnd()
            "fade" -> return fade(screen, entering, onEnd)
        }

        // A modal slides up whatever its slide, as on iOS.
        val isVertical = screen.isModal || screen.animation == "slideFromBottom"
        val direction = if (!isVertical && screen.animation == "slideFromLeft") -1f else 1f
        val distance = (if (isVertical) height else width) * direction
        // A sheet dragged down leaves from where it is.
        val startOffset = if (entering) distance else if (isVertical) screen.translationY else 0f
        val endOffset = if (entering) 0f else distance
        val previousShift = if (isVertical) 0f else -width / 4f * direction

        fun moveScreens(progress: Float) {
            val offset = startOffset + (endOffset - startOffset) * progress
            if (isVertical) screen.translationY = offset else screen.translationX = offset
            // Covered (offset 0), the previous screen sits a quarter of the way over; uncovered, in place.
            previous.translationX = previousShift * (1 - offset / distance)
            invalidate() // the scrim follows the sheet
        }

        animate(::moveScreens, onEnd)
    }

    private fun fade(screen: ScreenView, entering: Boolean, onEnd: () -> Unit) {
        animate({ progress -> screen.alpha = if (entering) progress else 1 - progress }) {
            screen.alpha = 1f
            onEnd()
        }
    }

    private fun animate(step: (progress: Float) -> Unit, onEnd: () -> Unit) {
        step(0f) // before the first frame draws, or the entering screen flashes in place
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = TRANSITION_DURATION_MS
            interpolator = emphasizedInterpolator
            addUpdateListener { animator -> step(animator.animatedValue as Float) }
            doOnEnd(onEnd)
            start()
        }
    }

    // Above a sheet, the dimmed screen it covers takes no touch: a tap there closes the sheet, as on iOS.
    override fun onInterceptTouchEvent(event: MotionEvent): Boolean = isAboveTopSheet(event)

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        val sheet = screens.lastOrNull()?.sheetOwner ?: return false

        if (event.actionMasked == MotionEvent.ACTION_UP && isAboveTopSheet(event)) sheet.onEvent("dismissed", null)

        return true
    }

    private fun isAboveTopSheet(event: MotionEvent): Boolean {
        val sheet = screens.lastOrNull()?.sheetOwner ?: return false

        return event.y < sheet.top + sheet.translationY
    }

    /** The top screen and, under a sheet, the screen it covers show; the rest hide. */
    private fun showTopScreens() {
        val screens = screens
        val topIndex = screens.lastIndex
        // Under a sheet, or a screen pushed inside one, the screen the sheet covers shows.
        val sheet = screens.lastOrNull()?.sheetOwner
        val coveredIndex = if (sheet != null) screens.indexOf(sheet) - 1 else topIndex

        screens.forEachIndexed { index, screen ->
            screen.visibility = if (index >= coveredIndex && !screen.isWaitingToSlideIn) View.VISIBLE else View.INVISIBLE
            screen.translationX = 0f
            // A sheet's screens: where its drag or settle put them.
            if (screen.sheetOwner == null && (index != topIndex || !screen.isModal)) screen.translationY = 0f
        }
    }

    /** Screens pushed after a sheet open inside it: they share its detent, position and drag. */
    fun updateSheetGroups() {
        val screens = screens
        val groups = mutableMapOf<ScreenView, MutableList<ScreenView>>()
        var sheet: ScreenView? = null

        for (screen in screens) {
            if (screen.isLeavingWithSheet) continue
            if (screen.isModal) sheet = screen.takeIf { it.isSheet }
            screen.sheetOwner = sheet
            sheet?.let { groups.getOrPut(it) { mutableListOf() }.add(screen) }
        }
        screens.forEach { screen -> screen.sheetGroup = groups[screen].orEmpty() }
    }

    /** A back arrow on screens pushed inside a group; a close icon on a full screen modal. */
    private fun updateHeaders() {
        screens.forEachIndexed { index, screen ->
            val icon = when {
                screen.stackPresentation == "fullScreenModal" -> ScreenHeader.CLOSE
                index == 0 || screen.isModal -> null
                else -> ScreenHeader.ARROW_BACK
            }
            screen.header.setNavigation(icon)
        }
    }

    /** A sheet dims what's under it, more as it comes in. */
    override fun drawChild(canvas: Canvas, child: View, drawingTime: Long): Boolean {
        if (child is ScreenView && child.isSheet && child.visibility == View.VISIBLE && height > 0) {
            canvas.drawColor(((SCRIM ushr 24) * child.sheetPresence).toInt() shl 24)
        }

        return super.drawChild(canvas, child, drawingTime)
    }
}

internal fun ValueAnimator.doOnEnd(action: () -> Unit) {
    addListener(object : android.animation.AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: android.animation.Animator) = action()
    })
}

/**
 * View behind <TabBar>: its <Screen> children above a Material 3 navigation bar, the selected one
 * showing. A tap on the bar is reported so JS switches; a tap on the selected tab goes back to its first
 * screen, or scrolls it to the top.
 */
class TabBarView(context: Context) : ContainerView(context), ThemeAware {
    var onTabChange: (index: Int) -> Unit = {}

    var selectedIndex = 0
        set(value) {
            field = value
            showSelectedScreen()
            updateItems()
        }

    var activeTintColor: Int? = null
        set(value) {
            field = value
            updateItems()
        }

    var inactiveTintColor: Int? = null
        set(value) {
            field = value
            updateItems()
        }

    /** Material's surface container by default. */
    var barBackgroundColor: Int? = null
        set(value) {
            field = value
            bar.setBackgroundColor(value ?: ThemeColors.barBackground)
        }

    /** Pixels the system navigation bar covers; the bar extends under it. */
    var bottomInset = 0
        set(value) {
            if (field == value) return
            field = value
            bar.setPadding(0, 0, 0, value)
            requestLayout()
        }

    /** For a bar JS draws instead: the screens then reach the bottom of this view. */
    var barHidden = false
        set(value) {
            field = value
            bar.visibility = if (value) View.GONE else View.VISIBLE
            requestLayout()
        }

    /** The bar's height in dp, which the screens stop above. */
    val barHeight: Float
        get() = if (barHidden) 0f else (dp(80f) + bottomInset) / resources.displayMetrics.density

    private val bar = LinearLayout(context)

    private val screens: List<ScreenView>
        get() = screenChildren()

    init {
        clipChildren = true
        bar.setBackgroundColor(ThemeColors.barBackground)
        addView(bar)
    }

    override fun applyThemeColors() {
        barBackgroundColor = barBackgroundColor
        updateItems()
    }

    override fun onViewAdded(child: View) {
        if (child === bar) return

        bringChildToFront(bar)
        showSelectedScreen()
        updateItems()
    }

    override fun onViewRemoved(child: View) {
        showSelectedScreen()
        updateItems()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        bar.measure(exactly(measuredWidth), exactly(dp(80f) + bottomInset))
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        bar.layout(0, bottom - top - bar.measuredHeight, right - left, bottom - top)
    }

    private fun showSelectedScreen() {
        screens.forEachIndexed { index, screen ->
            screen.visibility = if (index == selectedIndex) View.VISIBLE else View.INVISIBLE
        }
    }

    fun updateItems() {
        bar.removeAllViews()

        screens.forEachIndexed { index, screen ->
            val item = TabItemView(context)
            item.update(screen.tabBarItem, isSelected = index == selectedIndex, activeTintColor, inactiveTintColor)
            item.setOnClickListener { select(index) }
            bar.addView(item, LinearLayout.LayoutParams(0, dp(80f), 1f))
        }
    }

    /** The selected tab tapped again on a bar JS draws: what tapping it again on the native bar does. */
    fun reselect() = select(selectedIndex)

    /**
     * Whether the selected tab's stack has screens to go back from, or the selected tab's of a navigator
     * nested in it: a drawer's edge is then for back.
     */
    val selectedTabCanGoBack: Boolean
        get() {
            val selected = screens.getOrNull(selectedIndex) ?: return false
            val nestedTabBar = findFirst<TabBarView>(selected)
            val stack = findFirst<ScreenStackView>(selected)
            // A stack inside the nested navigator may be another of its tabs': that navigator knows.
            val isStackInNestedTabBar = stack != null && nestedTabBar != null &&
                generateSequence(stack as View) { it.parent as? View }.any { it === nestedTabBar }

            if (isStackInNestedTabBar && nestedTabBar != null) return nestedTabBar.selectedTabCanGoBack

            return stack?.canGoBack == true || nestedTabBar?.selectedTabCanGoBack == true
        }

    private fun select(index: Int) {
        if (index != selectedIndex) return onTabChange(index)

        val stack = screens.getOrNull(index)?.let { findFirst<ScreenStackView>(it) }
        if (stack != null && stack.canGoBack) stack.popToFirst()
        else screens.getOrNull(index)?.let { findFirst<ScrollContainerView>(it) }?.scrollToTop()
    }

    /** Breadth-first, so the screen's own list wins over one nested deeper. */
    private inline fun <reified Target : View> findFirst(root: View): Target? {
        val queue = ArrayDeque(listOf(root))

        while (queue.isNotEmpty()) {
            val view = queue.removeFirst()
            if (view is Target && view !== root) return view
            if (view is ViewGroup) for (index in 0 until view.childCount) queue.add(view.getChildAt(index))
        }

        return null
    }
}

/** Text in dp, which keeps its size whatever the system's text size (tab labels, like iOS's). */
class FixedSizeTextView(context: Context) : TextView(context)

/** One destination of the navigation bar: an icon in a pill when selected, a label and a badge. */
private class TabItemView(context: Context) : LinearLayout(context) {
    private val indicator = FrameLayout(context)
    private val icon = ImageView(context)
    private val label = FixedSizeTextView(context)
    private val badge = FixedSizeTextView(context)

    init {
        orientation = VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        setPadding(0, dp(12f), 0, dp(16f))
        clipChildren = false

        indicator.addView(icon, FrameLayout.LayoutParams(dp(24f), dp(24f), Gravity.CENTER))
        // In dp: like iOS's, tab labels keep their size whatever the system's text size, so they fit the bar.
        badge.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 11f)
        badge.setTextColor(0xFFFFFFFF.toInt())
        badge.gravity = Gravity.CENTER
        badge.setPadding(dp(4f), 0, dp(4f), 0)
        badge.minWidth = dp(16f)
        badge.background = GradientDrawable().apply {
            setColor(0xFFB3261E.toInt())
            cornerRadius = dp(8f).toFloat()
        }
        indicator.addView(badge, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, dp(16f)).apply {
            leftMargin = dp(34f)
            topMargin = dp(2f)
        })
        indicator.clipChildren = false
        addView(indicator, LayoutParams(dp(64f), dp(32f)))

        label.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 12f)
        label.typeface = typefaceOfWeight(context, 500)
        label.gravity = Gravity.CENTER
        label.isSingleLine = true
        addView(label, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(4f) })

        background = RippleDrawable(ColorStateList.valueOf(ThemeColors.ripple), null, null)
    }

    /** SF Symbol names are iOS-only: an image or a drawn icon shows here. */
    fun update(item: Map<*, *>, isSelected: Boolean, activeTintColor: Int?, inactiveTintColor: Int?) {
        val activeColor = activeTintColor ?: ThemeColors.onSurface
        val color = if (isSelected) activeColor else inactiveTintColor ?: ThemeColors.onSurfaceVariant
        NavigationIcons.show(item, icon, dp(24f))
        icon.imageTintList = ColorStateList.valueOf(color)
        label.text = item["label"] as? String ?: ""
        label.setTextColor(color)

        indicator.background = if (!isSelected) null else GradientDrawable().apply {
            setColor((activeColor and 0xFFFFFF) or 0x29000000)
            cornerRadius = dp(16f).toFloat()
        }

        val badgeText = item["badge"]?.let { if (it is Number) it.toInt().toString() else it.toString() }
        badge.text = badgeText
        badge.visibility = if (badgeText.isNullOrEmpty()) View.GONE else View.VISIBLE
    }
}

/** The screens among a container's children, in order. */
internal fun ViewGroup.screenChildren(): List<ScreenView> = (0 until childCount).mapNotNull { getChildAt(it) as? ScreenView }
