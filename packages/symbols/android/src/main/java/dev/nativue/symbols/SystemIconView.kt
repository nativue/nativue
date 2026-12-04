package dev.nativue.symbols

import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View
import dev.nativue.PluginView
import dev.nativue.SendEvent
import dev.nativue.androidColor

/** <SystemIcon> on Android: a Material Symbol, drawn from the font. */
internal class SystemIconView(context: Context, private val sendEvent: SendEvent) : View(context), PluginView {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = textColor(resources.configuration) }
    private var color: Int? = null
    private var name: String? = null
    private var size = 24f
    private var fill = false
    private var weight: String? = null
    private var text: String? = null

    override fun setProp(key: String, value: Any?) {
        when (key) {
            "name" -> name = value as? String
            "size" -> size = (value as? Number)?.toFloat() ?: 24f
            "fill" -> fill = value == true
            "weight" -> weight = value as? String
            "color" -> {
                color = androidColor(value)
                paint.color = color ?: textColor(resources.configuration)
            }
            else -> return
        }
        text = name?.let { MaterialSymbols.text(context, it) }
        if (key == "name" && name != null && text == null) sendEvent("missingsymbol", name)
        MaterialSymbols.style(context, paint, size * resources.displayMetrics.density, fill, weight)
        invalidate()
    }

    // The activity isn't recreated when the system switches to dark (configChanges has uiMode).
    override fun onConfigurationChanged(configuration: Configuration) {
        super.onConfigurationChanged(configuration)
        if (color != null) return

        paint.color = textColor(configuration)
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val text = text ?: return

        canvas.drawText(text, width / 2f, MaterialSymbols.baseline(paint, height / 2f), paint)
    }
}

/** As <Text> without a color: black, or white in dark mode. */
private fun textColor(configuration: Configuration): Int {
    val nightMode = configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK

    return if (nightMode == Configuration.UI_MODE_NIGHT_YES) Color.WHITE else Color.BLACK
}
