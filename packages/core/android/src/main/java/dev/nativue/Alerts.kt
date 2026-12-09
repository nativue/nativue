package dev.nativue

import android.app.AlertDialog
import android.content.Context
import android.content.DialogInterface
import android.content.res.Configuration
import android.graphics.Color
import android.widget.ArrayAdapter
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView

/**
 * Alert.alert: the system dialog, reporting the index of the button pressed, or -1 when it closes without
 * one. As Android lays them out: a cancel button as the negative one, the last other one as the positive
 * one (on the right); more than three become a list, under the message.
 */
object Alerts {
    /** Material's error colors, for destructive buttons, light and dark. */
    private val DESTRUCTIVE_COLOR = Color.rgb(0xB3, 0x26, 0x1E)
    private val DESTRUCTIVE_COLOR_DARK = Color.rgb(0xF2, 0xB8, 0xB5)

    fun show(
        context: Context,
        title: String?,
        message: String?,
        buttons: List<Map<*, *>>,
        isCancelable: Boolean,
        onResult: (Int) -> Unit,
    ) {
        val shownButtons = buttons.ifEmpty { listOf(mapOf("text" to "OK")) }
        var isAnswered = false

        fun answer(index: Int) {
            if (isAnswered) return

            isAnswered = true
            onResult(index)
        }

        // Closed by back, a tap outside or the activity going away: -1, unless a button answered first.
        val builder = AlertDialog.Builder(context)
            .setTitle(title)
            .setCancelable(isCancelable)
            .setOnDismissListener { answer(-1) }
        val dialogButtonByIndex = mutableMapOf<Int, Int>()
        var buttonList: ListView? = null

        if (shownButtons.size > 3) {
            buttonList = ListView(context).apply {
                adapter = ArrayAdapter(context, android.R.layout.simple_list_item_1, shownButtons.map { text(it) })
            }
            builder.setView(messageAndList(context, message, buttonList))
        } else {
            builder.setMessage(message)
            dialogButtonIndices(shownButtons).forEach { (dialogButton, index) ->
                dialogButtonByIndex[index] = dialogButton
                val text = text(shownButtons[index])

                when (dialogButton) {
                    DialogInterface.BUTTON_POSITIVE -> builder.setPositiveButton(text) { _, _ -> answer(index) }
                    DialogInterface.BUTTON_NEGATIVE -> builder.setNegativeButton(text) { _, _ -> answer(index) }
                    else -> builder.setNeutralButton(text) { _, _ -> answer(index) }
                }
            }
        }

        val dialog = builder.create()
        val destructiveColor = if (isNight(context)) DESTRUCTIVE_COLOR_DARK else DESTRUCTIVE_COLOR

        buttonList?.setOnItemClickListener { _, _, position, _ ->
            answer(position)
            dialog.dismiss()
        }
        dialog.show()
        dialogButtonByIndex.forEach { (index, dialogButton) ->
            if (shownButtons[index]["style"] == "destructive") dialog.getButton(dialogButton)?.setTextColor(destructiveColor)
        }
    }

    /** AlertDialog shows a list or a message, not both: the message goes above the list in a view of its own. */
    private fun messageAndList(context: Context, message: String?, list: ListView): LinearLayout {
        val layout = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }

        if (message != null) {
            val padding = (24 * context.resources.displayMetrics.density).toInt()

            layout.addView(TextView(context).apply {
                text = message
                setPadding(padding, padding / 3, padding, padding / 3)
            })
        }
        layout.addView(list)

        return layout
    }

    private fun isNight(context: Context): Boolean =
        context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    /** Which dialog button each one is: the cancel one negative, the last other positive, a third neutral. */
    private fun dialogButtonIndices(buttons: List<Map<*, *>>): Map<Int, Int> {
        val cancelIndex = buttons.indexOfFirst { it["style"] == "cancel" }
        val others = buttons.indices.filter { it != cancelIndex }
        val positions = mutableMapOf<Int, Int>()

        others.lastOrNull()?.let { positions[DialogInterface.BUTTON_POSITIVE] = it }
        if (cancelIndex != -1) positions[DialogInterface.BUTTON_NEGATIVE] = cancelIndex

        val remaining = others.dropLast(1)

        if (cancelIndex == -1 && remaining.size == 2) {
            positions[DialogInterface.BUTTON_NEUTRAL] = remaining[0]
            positions[DialogInterface.BUTTON_NEGATIVE] = remaining[1]
        } else {
            remaining.firstOrNull()?.let { positions[DialogInterface.BUTTON_NEUTRAL] = it }
        }

        return positions
    }

    private fun text(button: Map<*, *>): String = button["text"] as? String ?: "OK"
}
