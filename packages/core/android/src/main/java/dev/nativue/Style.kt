package dev.nativue

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Paint
import android.graphics.Typeface
import android.text.SpannableString
import android.text.Spanned
import android.text.TextUtils
import android.text.style.LineHeightSpan
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.TypefaceCompat
import com.facebook.yoga.YogaAlign
import com.facebook.yoga.YogaDisplay
import com.facebook.yoga.YogaEdge
import com.facebook.yoga.YogaFlexDirection
import com.facebook.yoga.YogaGutter
import com.facebook.yoga.YogaJustify
import com.facebook.yoga.YogaNode
import com.facebook.yoga.YogaOverflow
import com.facebook.yoga.YogaPositionType
import com.facebook.yoga.YogaWrap
import kotlin.math.roundToInt

/**
 * Receives only the properties that changed: the JS renderer diffs style objects before sending. A removed
 * property arrives as null and goes back to its default, as in CSS.
 */
fun NativeNode.applyStyle(changes: Map<String, Any?>) {
    for ((property, value) in changes) {
        if (isDrivenByInsets(property)) continue

        layoutPropertySetters[property]?.invoke(yogaNode, value ?: layoutDefaults[property] ?: Float.NaN)
        // Some properties are both: overflow also clips the view.
        applyVisualProperty(property, value)
    }

    if ("fontSize" in changes || "fontWeight" in changes) applyFont(changes)
}

/** Safe area and keyboard insets drive these paddings, so style values would fight them. */
private fun NativeNode.isDrivenByInsets(property: String): Boolean = when (view) {
    is SafeAreaView -> property.startsWith("padding")
    is KeyboardAvoidingView -> property == "paddingBottom"
    else -> false
}

private fun NativeNode.applyVisualProperty(property: String, value: Any?) {
    val textView = view as? TextView

    when (property) {
        "backgroundColor" -> updateBox { backgroundColor = androidColor(value) ?: 0 }
        "backgroundImage" -> updateBox {
            gradients = (value as? List<*>)?.filterIsInstance<Map<*, *>>().orEmpty()
            density = view.resources.displayMetrics.density
        }
        "borderRadius" -> updateBox { cornerRadius = pixels(value) }
        "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius" -> updateBox {
            cornerRadii[CORNERS.indexOf(property)] = value?.let { pixels(it) }
        }
        "borderWidth" -> updateBox { borderWidth = pixels(value) }
        "borderColor" -> updateBox { borderColor = androidColor(value) ?: 0 }
        "shadowColor" -> updateBox { shadowColor = androidColor(value) ?: 0xFF000000.toInt() }
        "shadowOpacity" -> updateBox { shadowOpacity = number(value) ?: 0f }
        "shadowRadius" -> updateBox { shadowRadius = pixels(value ?: 3) }
        "shadowOffset" -> updateBox {
            val offset = value as? Map<*, *>
            shadowOffsetX = pixels(offset?.get("width") ?: 0)
            shadowOffsetY = pixels(offset?.get("height") ?: -3)
        }
        "opacity" -> view.alpha = number(value) ?: 1f
        "transform" -> view.applyTransform(value)
        "overflow" -> setClipsContent(value == "hidden")
        "color" -> when (val view = textView) {
            is TextLabel -> view.styleColor = androidColor(value)
            is TextInputView -> view.styleColor = androidColor(value)
            else -> androidColor(value)?.let { view?.setTextColor(it) }
        }
        "placeholderTextColor" -> (textView as? TextInputView)?.placeholderColor = androidColor(value)
        "textAlign" -> textView?.gravity = textGravities[value] ?: Gravity.START
        "textDecorationLine" -> textView?.let { it.paintFlags = decoratedPaintFlags(it.paintFlags, value as? String) }
        "fontStyle" -> {
            isItalic = value == "italic"
            updateTypeface()
        }
        "fontFamily" -> {
            fontFamily = value as? String
            updateTypeface()
        }
        "fontVariant" -> textView?.let {
            it.fontFeatureSettings = if ((value as? List<*>)?.contains("tabular-nums") == true) "tnum" else null
            markContentChanged()
        }
        "letterSpacing" -> {
            letterSpacing = value
            updateTextSpacing()
        }
        "lineHeight" -> {
            lineHeight = value
            updateTextSpacing()
        }
        "lineClamp" -> textView?.let {
            val lines = number(value)?.toInt() ?: 0

            it.maxLines = if (lines > 0) lines else Int.MAX_VALUE
            it.ellipsize = if (lines > 0) TextUtils.TruncateAt.END else null
            markContentChanged()
        }
    }
}

/** 'underline', 'line-through' or both: paint flags, which outlast text changes. */
private fun decoratedPaintFlags(flags: Int, decorationLine: String?): Int {
    val undecorated = flags and (Paint.UNDERLINE_TEXT_FLAG or Paint.STRIKE_THRU_TEXT_FLAG).inv()
    val underline = if (decorationLine?.contains("underline") == true) Paint.UNDERLINE_TEXT_FLAG else 0
    val lineThrough = if (decorationLine?.contains("line-through") == true) Paint.STRIKE_THRU_TEXT_FLAG else 0

    return undecorated or underline or lineThrough
}

private fun NativeNode.updateBox(change: BoxDrawable.() -> Unit) {
    box.change()
    box.invalidateSelf()
    view.invalidateOutline()
}

private fun NativeNode.setClipsContent(clips: Boolean) {
    (view as? ViewGroup)?.clipChildren = clips
    view.clipToOutline = clips // rounded corners clip too: the outline comes from the background
}

/**
 * [{ translateX }, { translateY }, { scale }, { scaleX }, { scaleY }, { rotate: '45deg' | '1rad' | radians }].
 * Android composes them in its own order (scale, rotate, translate), not the list's.
 */
fun View.applyTransform(value: Any?) {
    val steps = (value as? List<*>)?.filterIsInstance<Map<*, *>>() ?: emptyList()
    val amounts = steps.associate { step -> step.keys.first() as String to step.values.first() }
    val scale = number(amounts["scale"]) ?: 1f
    val density = resources.displayMetrics.density

    translationX = (number(amounts["translateX"]) ?: 0f) * density
    translationY = (number(amounts["translateY"]) ?: 0f) * density
    scaleX = scale * (number(amounts["scaleX"]) ?: 1f)
    scaleY = scale * (number(amounts["scaleY"]) ?: 1f)
    rotation = degrees(amounts["rotate"])
}

/** Strings say their unit; numbers (from Animated) are radians. */
private fun degrees(value: Any?): Float {
    if (value is Number) return Math.toDegrees(value.toDouble()).toFloat()

    val text = value as? String ?: return 0f
    val amount = text.trimEnd('d', 'e', 'g', 'r', 'a').toFloatOrNull() ?: return 0f

    return if (text.endsWith("rad")) Math.toDegrees(amount.toDouble()).toFloat() else amount
}

/** The system font at a weight (100 to 900). */
fun typefaceOfWeight(context: Context, weight: Int, isItalic: Boolean = false): Typeface =
    TypefaceCompat.create(context, Typeface.DEFAULT, weight, isItalic)

/** Font size and weight can change independently, so the node remembers both. */
private fun NativeNode.applyFont(changes: Map<String, Any?>) {
    if ("fontSize" in changes) fontSize = number(changes["fontSize"]) ?: DEFAULT_FONT_SIZE
    if ("fontWeight" in changes) fontWeight = changes["fontWeight"]?.let(::fontWeightOf) ?: 400

    updateTypeface()
    updateFontSize()
}

private fun NativeNode.updateTypeface() {
    val textView = view as? TextView ?: return
    val family = fontFamily?.let { bundledTypeface(textView.context, it) } ?: Typeface.DEFAULT

    textView.typeface = TypefaceCompat.create(textView.context, family, fontWeight, isItalic)
    markContentChanged()
}

private val bundledTypefaces = mutableMapOf<String, Typeface?>()

/**
 * A font in res/font by its family's name, lowercase with underscores: "Anton" is res/font/anton, a font
 * file or a family XML of several faces, the closest of which the weight and style pick.
 */
private fun bundledTypeface(context: Context, family: String): Typeface? {
    if (family in bundledTypefaces) return bundledTypefaces[family]

    val name = family.lowercase().replace(Regex("[^a-z0-9_]"), "_")
    @SuppressLint("DiscouragedApi") // the name comes from JS, so there's no R.font constant
    val id = context.resources.getIdentifier(name, "font", context.packageName)
    // One that can't load (a family XML naming a face that isn't there) falls back too.
    val typeface = if (id == 0) null else runCatching { ResourcesCompat.getFont(context, id) }.getOrNull()

    if (typeface == null) Log.w("nativue", "No font named $family: add res/font/$name to the app's resources, with font: true")
    bundledTypefaces[family] = typeface

    return typeface
}

/**
 * In sp: scaled to the system's text size, like the platform's own text. Android converts sp when it's
 * set, so this runs again when that size changes.
 */
fun NativeNode.updateFontSize() {
    val textView = view as? TextView ?: return
    textView.setTextSize(TypedValue.COMPLEX_UNIT_SP, fontSize)

    if (letterSpacing != null || lineHeight != null) updateTextSpacing()
    markContentChanged()
}

/** letterSpacing and lineHeight, which can be in ems of the font size: set again when that size changes. */
private fun NativeNode.updateTextSpacing() {
    val textLabel = view as? TextLabel ?: return

    // Android's is in ems already.
    textLabel.letterSpacing = ems(letterSpacing) ?: number(letterSpacing)?.let { pixels(it) / textLabel.textSize } ?: 0f
    textLabel.text = withLineHeight(textLabel.text.toString())
    markContentChanged()
}

/** A <Text>'s text, its lines as tall as lineHeight when it has one. */
fun NativeNode.withLineHeight(text: String): CharSequence {
    val textSize = (view as? TextLabel)?.textSize ?: return text
    val height = ems(lineHeight)?.let { it * textSize } ?: number(lineHeight)?.let { pixels(it) } ?: return text

    return SpannableString(text).apply {
        setSpan(CenteredLineHeightSpan(height.roundToInt()), 0, length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    }
}

/** "1.5em" as 1.5; null for anything else. */
private fun ems(value: Any?): Float? = (value as? String)?.takeIf { it.endsWith("em") }?.dropLast(2)?.toFloatOrNull()

/** Each line [height] pixels tall, the text centered in it, as CSS lays out a line height. */
private class CenteredLineHeightSpan(private val height: Int) : LineHeightSpan {
    override fun chooseHeight(
        text: CharSequence,
        start: Int,
        end: Int,
        spanStart: Int,
        lineHeight: Int,
        metrics: Paint.FontMetricsInt,
    ) {
        val extra = height - (metrics.descent - metrics.ascent)

        metrics.ascent -= extra / 2
        metrics.descent += extra - extra / 2
        metrics.top = metrics.ascent
        metrics.bottom = metrics.descent
    }
}

private fun NativeNode.pixels(value: Any?): Float = (number(value) ?: 0f) * view.resources.displayMetrics.density

fun number(value: Any?): Float? = (value as? Number)?.toFloat()

/** Colors arrive as 0xRRGGBBAA numbers (src/colors.ts parses every CSS format); Android's are ARGB. */
fun androidColor(value: Any?): Int? {
    val rgba = (value as? Number)?.toLong()?.toInt() ?: return null

    return (rgba ushr 8) or (rgba shl 24)
}

// ---------- CSS value tables ----------

// In BoxDrawable.cornerRadii's order.
private val CORNERS = listOf("borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius")

private val edgesBySuffix = mapOf(
    "" to YogaEdge.ALL,
    "Horizontal" to YogaEdge.HORIZONTAL,
    "Vertical" to YogaEdge.VERTICAL,
    "Top" to YogaEdge.TOP,
    "Bottom" to YogaEdge.BOTTOM,
    "Left" to YogaEdge.LEFT,
    "Right" to YogaEdge.RIGHT,
    "Start" to YogaEdge.START,
    "End" to YogaEdge.END,
)

private val positionEdges = mapOf(
    "top" to YogaEdge.TOP,
    "bottom" to YogaEdge.BOTTOM,
    "left" to YogaEdge.LEFT,
    "right" to YogaEdge.RIGHT,
    "start" to YogaEdge.START,
    "end" to YogaEdge.END,
)

private val flexDirections = mapOf(
    "row" to YogaFlexDirection.ROW,
    "row-reverse" to YogaFlexDirection.ROW_REVERSE,
    "column" to YogaFlexDirection.COLUMN,
    "column-reverse" to YogaFlexDirection.COLUMN_REVERSE,
)

private val justifications = mapOf(
    "flex-start" to YogaJustify.FLEX_START,
    "center" to YogaJustify.CENTER,
    "flex-end" to YogaJustify.FLEX_END,
    "space-between" to YogaJustify.SPACE_BETWEEN,
    "space-around" to YogaJustify.SPACE_AROUND,
    "space-evenly" to YogaJustify.SPACE_EVENLY,
)

private val alignments = mapOf(
    "auto" to YogaAlign.AUTO,
    "flex-start" to YogaAlign.FLEX_START,
    "center" to YogaAlign.CENTER,
    "flex-end" to YogaAlign.FLEX_END,
    "stretch" to YogaAlign.STRETCH,
    "baseline" to YogaAlign.BASELINE,
    "space-between" to YogaAlign.SPACE_BETWEEN,
    "space-around" to YogaAlign.SPACE_AROUND,
    "space-evenly" to YogaAlign.SPACE_EVENLY,
)

private val wraps = mapOf(
    "nowrap" to YogaWrap.NO_WRAP,
    "wrap" to YogaWrap.WRAP,
    "wrap-reverse" to YogaWrap.WRAP_REVERSE,
)

private val positionTypes = mapOf(
    "relative" to YogaPositionType.RELATIVE,
    "absolute" to YogaPositionType.ABSOLUTE,
    "static" to YogaPositionType.STATIC,
)

private val displays = mapOf("flex" to YogaDisplay.FLEX, "none" to YogaDisplay.NONE)

private val overflows = mapOf(
    "visible" to YogaOverflow.VISIBLE,
    "hidden" to YogaOverflow.HIDDEN,
    "scroll" to YogaOverflow.SCROLL,
)

private val textGravities = mapOf(
    "auto" to Gravity.START,
    "left" to Gravity.LEFT,
    "center" to Gravity.CENTER_HORIZONTAL,
    "right" to Gravity.RIGHT,
    "justify" to Gravity.START,
)

// ---------- Layout properties (Yoga) ----------

private typealias LayoutPropertySetter = (YogaNode, Any) -> Unit

/** What a removed property goes back to: Yoga's defaults. The others are undefined (NaN, unset). */
private val layoutDefaults = mapOf(
    "flexDirection" to "column",
    "justifyContent" to "flex-start",
    "alignItems" to "stretch",
    "alignSelf" to "auto",
    "alignContent" to "flex-start",
    "flexWrap" to "nowrap",
    "position" to "relative",
    "display" to "flex",
    "overflow" to "visible",
    "flexBasis" to "auto",
    "width" to "auto",
    "height" to "auto",
)

private val layoutPropertySetters: Map<String, LayoutPropertySetter> = buildMap {
    put("flexDirection", enumSetter(flexDirections, YogaNode::setFlexDirection))
    put("justifyContent", enumSetter(justifications, YogaNode::setJustifyContent))
    put("alignItems", enumSetter(alignments, YogaNode::setAlignItems))
    put("alignSelf", enumSetter(alignments, YogaNode::setAlignSelf))
    put("alignContent", enumSetter(alignments, YogaNode::setAlignContent))
    put("flexWrap", enumSetter(wraps, YogaNode::setWrap))
    put("position", enumSetter(positionTypes, YogaNode::setPositionType))
    put("display", enumSetter(displays, YogaNode::setDisplay))
    put("overflow", enumSetter(overflows, YogaNode::setOverflow))

    put("flex", numberSetter(YogaNode::setFlex))
    put("flexGrow", numberSetter(YogaNode::setFlexGrow))
    put("flexShrink", numberSetter(YogaNode::setFlexShrink))
    put("aspectRatio", numberSetter(YogaNode::setAspectRatio))

    put("flexBasis", lengthSetter(YogaNode::setFlexBasis, YogaNode::setFlexBasisPercent, YogaNode::setFlexBasisAuto))
    put("width", lengthSetter(YogaNode::setWidth, YogaNode::setWidthPercent, YogaNode::setWidthAuto))
    put("height", lengthSetter(YogaNode::setHeight, YogaNode::setHeightPercent, YogaNode::setHeightAuto))
    put("minWidth", lengthSetter(YogaNode::setMinWidth, YogaNode::setMinWidthPercent))
    put("minHeight", lengthSetter(YogaNode::setMinHeight, YogaNode::setMinHeightPercent))
    put("maxWidth", lengthSetter(YogaNode::setMaxWidth, YogaNode::setMaxWidthPercent))
    put("maxHeight", lengthSetter(YogaNode::setMaxHeight, YogaNode::setMaxHeightPercent))

    put("gap", numberSetter { node, gap -> node.setGap(YogaGutter.ALL, gap) })
    put("rowGap", numberSetter { node, gap -> node.setGap(YogaGutter.ROW, gap) })
    put("columnGap", numberSetter { node, gap -> node.setGap(YogaGutter.COLUMN, gap) })

    for ((suffix, edge) in edgesBySuffix) {
        put("padding$suffix", lengthSetter({ node, points -> node.setPadding(edge, points) }, { node, percent -> node.setPaddingPercent(edge, percent) }))
        put(
            "margin$suffix",
            lengthSetter(
                { node, points -> node.setMargin(edge, points) },
                { node, percent -> node.setMarginPercent(edge, percent) },
                { node -> node.setMarginAuto(edge) },
            ),
        )
    }

    for ((property, edge) in positionEdges) {
        put(property, lengthSetter({ node, points -> node.setPosition(edge, points) }, { node, percent -> node.setPositionPercent(edge, percent) }))
    }
}

private fun <Value> enumSetter(valuesByName: Map<String, Value>, apply: (YogaNode, Value) -> Unit): LayoutPropertySetter =
    { node, value -> valuesByName[value]?.let { apply(node, it) } }

private fun numberSetter(apply: (YogaNode, Float) -> Unit): LayoutPropertySetter =
    { node, value -> number(value)?.let { apply(node, it) } }

/** Lengths accept points (`16`), percentages (`'50%'`) and, where supported, `'auto'`. */
private fun lengthSetter(
    setPoints: (YogaNode, Float) -> Unit,
    setPercent: (YogaNode, Float) -> Unit,
    setAuto: ((YogaNode) -> Unit)? = null,
): LayoutPropertySetter = { node, value ->
    val points = number(value)
    val text = value as? String

    when {
        points != null -> setPoints(node, points)
        text == "auto" -> setAuto?.invoke(node)
        text != null && text.endsWith("%") -> text.dropLast(1).toFloatOrNull()?.let { setPercent(node, it) }
    }
}

/** 'normal', 'bold' or '100'...'900' (a number works too). */
private fun fontWeightOf(name: Any): Int = when (name) {
    "normal" -> 400
    "bold" -> 700
    else -> name.toString().toFloatOrNull()?.toInt() ?: 400
}
