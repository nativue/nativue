package dev.nativue.datetimepicker

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.text.format.DateFormat
import java.util.Calendar

/** What a picker starts at and may give, in JavaScript's time: milliseconds since 1970. */
data class DateTimeRequest(val value: Long, val minimumDate: Long?, val maximumDate: Long?) {
    /** The dialogs bound only the date: a time picked past a bound comes back at the bound. */
    fun bounded(picked: Long): Long = picked.coerceIn(minimumDate ?: Long.MIN_VALUE, maximumDate ?: Long.MAX_VALUE)
}

/** null: canceled. */
typealias OnPicked = (Long?) -> Unit

/** The system's dialogs, which follow the device's locale, its 24-hour setting and the app's light or dark theme. */
object DateTimeDialogs {
    fun pick(context: Context, mode: String, request: DateTimeRequest, onPicked: OnPicked) {
        when (mode) {
            "time" -> pickTime(context, request, onPicked)
            "datetime" -> pickDate(context, request) { date ->
                if (date == null) onPicked(null)
                else pickTime(context, request.copy(value = date), onPicked)
            }
            else -> pickDate(context, request, onPicked)
        }
    }

    fun pickDate(context: Context, request: DateTimeRequest, onPicked: OnPicked) {
        val calendar = calendarAt(request.value)
        val dialog = DatePickerDialog(
            context,
            { _, year, month, day ->
                calendar.set(year, month, day)
                onPicked(request.bounded(calendar.timeInMillis))
            },
            calendar[Calendar.YEAR],
            calendar[Calendar.MONTH],
            calendar[Calendar.DAY_OF_MONTH],
        )

        request.minimumDate?.let { dialog.datePicker.minDate = it }
        request.maximumDate?.let { dialog.datePicker.maxDate = it }
        // Cancel, back and a tap outside all cancel the dialog.
        dialog.setOnCancelListener { onPicked(null) }
        dialog.show()
    }

    fun pickTime(context: Context, request: DateTimeRequest, onPicked: OnPicked) {
        val calendar = calendarAt(request.value)
        val dialog = TimePickerDialog(
            context,
            { _, hour, minute ->
                calendar.set(Calendar.HOUR_OF_DAY, hour)
                calendar.set(Calendar.MINUTE, minute)
                calendar.set(Calendar.SECOND, 0)
                calendar.set(Calendar.MILLISECOND, 0)
                onPicked(request.bounded(calendar.timeInMillis))
            },
            calendar[Calendar.HOUR_OF_DAY],
            calendar[Calendar.MINUTE],
            DateFormat.is24HourFormat(context),
        )

        dialog.setOnCancelListener { onPicked(null) }
        dialog.show()
    }

    private fun calendarAt(time: Long): Calendar = Calendar.getInstance().apply { timeInMillis = time }
}
