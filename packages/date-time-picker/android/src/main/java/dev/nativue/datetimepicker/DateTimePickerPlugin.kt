package dev.nativue.datetimepicker

import android.os.Handler
import android.os.Looper
import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry

/** <DateTimePicker> and openDateTimePicker (src/index.ts). */
class DateTimePickerPlugin : NativuePlugin {
    private val mainThread = Handler(Looper.getMainLooper())

    override fun register(registry: PluginRegistry) {
        registry.addView("DateTimePicker") { sendEvent ->
            DateTimeField(registry.activity ?: registry.applicationContext, sendEvent)
        }

        registry.addAsyncFunction("dateTimePicker.open") { arguments, promise ->
            val options = arguments[0] as Map<*, *>
            val request = DateTimeRequest(
                value = (options["value"] as Number).toLong(),
                minimumDate = (options["minimumDate"] as? Number)?.toLong(),
                maximumDate = (options["maximumDate"] as? Number)?.toLong(),
            )

            mainThread.post {
                val activity = registry.activity
                    ?: return@post promise.reject("ERR_UNAVAILABLE", "The app has no activity open")

                DateTimeDialogs.pick(activity, options["mode"] as String, request) { picked ->
                    promise.resolve(picked?.toDouble())
                }
            }
        }
    }
}
