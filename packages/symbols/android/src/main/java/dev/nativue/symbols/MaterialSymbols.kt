package dev.nativue.symbols

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.util.Log

/**
 * The font @nativue/symbols' plugin (plugin.mjs) puts in the app's assets, and each icon's codepoint by
 * name. Release builds have only the icons the app's code names.
 */
internal object MaterialSymbols {
    private const val TAG = "nativue"
    private const val FONT_ASSET = "material_symbols.ttf"
    private const val CODEPOINTS_ASSET = "material_symbols.codepoints"
    // As fontWeight's names: the font goes from 100 to 700.
    private val weights = mapOf(
        "ultralight" to 100, "thin" to 200, "light" to 300, "regular" to 400, "medium" to 500,
        "semibold" to 600, "bold" to 700, "heavy" to 700, "black" to 700,
    )

    private var typeface: Typeface? = null
    private var hasReadTypeface = false
    private var codepointsByName: Map<String, Int>? = null

    /** The icon's character, or null when the font doesn't have it (a name missing from a release build). */
    @Synchronized
    fun text(context: Context, name: String): String? {
        val codepoints = codepointsByName ?: readCodepoints(context).also { codepointsByName = it }

        return codepoints[name]?.let { String(Character.toChars(it)) }
    }

    /** Sets up paint to draw an icon size pixels square, centered on the point it's drawn at. */
    @Synchronized
    fun style(context: Context, paint: Paint, size: Float, fill: Boolean, weight: String?) {
        if (!hasReadTypeface) {
            typeface = readTypeface(context)
            hasReadTypeface = true
        }
        paint.typeface = typeface
        paint.textSize = size
        paint.textAlign = Paint.Align.CENTER
        // Before Android 8 the font draws at its defaults: outlined, regular.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            paint.fontVariationSettings = "'FILL' ${if (fill) 1 else 0}, 'wght' ${weights[weight] ?: 400}"
        }
    }

    /** Where to draw an icon's text so it's centered on [centerY]. */
    fun baseline(paint: Paint, centerY: Float): Float {
        val metrics = paint.fontMetrics

        return centerY - (metrics.ascent + metrics.descent) / 2
    }

    /** A tab bar or header icon, size pixels square; tinted by the bar. */
    fun bitmap(context: Context, icon: Map<*, *>, size: Int): Bitmap? {
        val text = (icon["name"] as? String)?.let { text(context, it) } ?: return null
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK }
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)

        style(context, paint, size.toFloat(), icon["fill"] == true, icon["weight"] as? String)
        Canvas(bitmap).drawText(text, size / 2f, baseline(paint, size / 2f), paint)

        return bitmap
    }

    private fun readTypeface(context: Context): Typeface? = runCatching {
        Typeface.createFromAsset(context.assets, FONT_ASSET)
    }.onFailure {
        Log.w(TAG, "@nativue/symbols: no $FONT_ASSET in the app: rebuild it with npm run android")
    }.getOrNull()

    private fun readCodepoints(context: Context): Map<String, Int> = runCatching {
        context.assets.open(CODEPOINTS_ASSET).bufferedReader().useLines { lines ->
            lines.mapNotNull { line ->
                val parts = line.split(' ')

                if (parts.size == 2) parts[0] to parts[1].toInt(16) else null
            }.toMap()
        }
    }.getOrDefault(emptyMap())
}
