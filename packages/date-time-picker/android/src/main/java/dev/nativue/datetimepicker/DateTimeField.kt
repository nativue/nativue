package dev.nativue.datetimepicker

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.format.DateFormat
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import dev.nativue.PluginView
import dev.nativue.SendEvent
import java.util.Date
import kotlin.math.roundToInt

/**
 * <DateTimePicker> on Android: the value as the device writes it, a button for the date and one for the
 * time, each opening its dialog. It reports its size, for the component to lay it out by.
 */
@SuppressLint("ViewConstructor")
class DateTimeField(context: Context, private val sendEvent: SendEvent) : LinearLayout(context), PluginView {
    private var request = DateTimeRequest(System.currentTimeMillis(), null, null)
    private var mode = "date"
    private val dateButton = button { DateTimeDialogs.pickDate(context, request, ::change) }
    private val timeButton = button { DateTimeDialogs.pickTime(context, request, ::change) }
    private var reportedSize: Pair<Float, Float>? = null
    private var hasPendingUpdate = false

    init {
        orientation = HORIZONTAL
        addView(dateButton)
        addView(timeButton)
        applyColors()
    }

    override fun setProp(key: String, value: Any?) {
        when (key) {
            "value" -> request = request.copy(value = (value as? Number)?.toLong() ?: return)
            "minimumDate" -> request = request.copy(minimumDate = (value as? Number)?.toLong())
            "maximumDate" -> request = request.copy(maximumDate = (value as? Number)?.toLong())
            "mode" -> mode = value as? String ?: "date"
            "disabled" -> (value as? Boolean ?: false).let { disabled ->
                alpha = if (disabled) 0.38f else 1f
                dateButton.isEnabled = !disabled
                timeButton.isEnabled = !disabled
            }
            else -> return
        }

        scheduleUpdate()
    }

    private fun change(value: Long?) {
        if (value != null) sendEvent("change", value.toDouble())
    }

    // Props come one by one: the text and the size once they're all in.
    private fun scheduleUpdate() {
        if (hasPendingUpdate) return

        hasPendingUpdate = true
        post {
            hasPendingUpdate = false
            update()
        }
    }

    private fun update() {
        val date = Date(request.value)

        dateButton.text = java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM).format(date)
        timeButton.text = DateFormat.getTimeFormat(context).format(date)
        dateButton.visibility = if (mode == "time") GONE else VISIBLE
        timeButton.visibility = if (mode == "date") GONE else VISIBLE
        // Set again, not changed in place, for the margin to resolve to a side.
        timeButton.layoutParams = (timeButton.layoutParams as LayoutParams).apply {
            marginStart = if (mode == "datetime") dp(6) else 0
        }
        reportSize()
    }

    private fun reportSize() {
        measure(MeasureSpec.UNSPECIFIED, MeasureSpec.UNSPECIFIED)
        requestLayout() // measured outside a layout pass: nativue's layout measures it again

        val density = resources.displayMetrics.density
        val size = measuredWidth / density to measuredHeight / density

        if (size == reportedSize) return

        reportedSize = size
        sendEvent("contentsize", mapOf("width" to size.first.toDouble(), "height" to size.second.toDouble()))
    }

    // The activity isn't recreated when the system switches between light and dark.
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyColors()
        update() // the 24-hour setting may have changed too
    }

    // Material 3's on-surface text on a surface-container-highest chip, light or dark with the system.
    private fun applyColors() {
        val isDark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        val textColor = if (isDark) 0xFFE6E0E9.toInt() else 0xFF1D1B20.toInt()
        val chipColor = if (isDark) 0xFF36343B.toInt() else 0xFFE6E0E9.toInt()
        val rippleColor = if (isDark) 0x1FFFFFFF else 0x1F000000

        for (button in listOf(dateButton, timeButton)) {
            val chip = GradientDrawable().apply {
                cornerRadius = dp(8).toFloat()
                setColor(chipColor)
            }

            button.setTextColor(textColor)
            button.background = RippleDrawable(ColorStateList.valueOf(rippleColor), chip, null)
        }
    }

    private fun button(onPress: () -> Unit) = TextView(context).apply {
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        gravity = Gravity.CENTER
        setPadding(dp(12), dp(8), dp(12), dp(8))
        isClickable = true
        isFocusable = true
        setOnClickListener { onPress() }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).roundToInt()
}
