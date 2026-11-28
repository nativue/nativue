package dev.nativue.localization

import android.os.LocaleList
import android.text.format.DateFormat
import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry
import java.util.Locale
import java.util.TimeZone

/** Localization (src/index.ts): the user's settings, read on each call. */
class LocalizationPlugin : NativuePlugin {
    override fun register(registry: PluginRegistry) {
        registry.addFunction("localization.get") { _ ->
            val locales = LocaleList.getDefault()

            mapOf(
                "locales" to (0 until locales.size()).map { locale(locales[it]) },
                "region" to Locale.getDefault().country.ifEmpty { null },
                "timeZone" to TimeZone.getDefault().id,
                "uses24HourClock" to DateFormat.is24HourFormat(registry.applicationContext),
            )
        }
    }

    private fun locale(locale: Locale) = mapOf(
        "languageTag" to locale.toLanguageTag(),
        "languageCode" to locale.language,
        "regionCode" to locale.country.ifEmpty { null },
    )
}
