package dev.nativue.device

import android.os.Build
import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry

/** Device (src/index.ts): the app's package info and the hardware's model. */
class DevicePlugin : NativuePlugin {
    override fun register(registry: PluginRegistry) {
        registry.addFunction("device.info") { _ ->
            val context = registry.applicationContext
            @Suppress("DEPRECATION") // the replacements need Android 13 (getPackageInfo) and 9 (longVersionCode)
            val packageInfo = context.packageManager.getPackageInfo(context.packageName, 0)
            @Suppress("DEPRECATION")
            val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) packageInfo.longVersionCode else packageInfo.versionCode.toLong()

            mapOf(
                "appVersion" to (packageInfo.versionName ?: ""),
                "buildNumber" to versionCode.toString(),
                "applicationId" to context.packageName,
                "manufacturer" to Build.MANUFACTURER,
                "model" to Build.MODEL,
                "isEmulator" to isEmulator(),
            )
        }
    }

    // ponytail: the build's fingerprint, as Android Studio's emulators set it; other emulators may not.
    private fun isEmulator() =
        Build.FINGERPRINT.startsWith("generic") || Build.HARDWARE in setOf("goldfish", "ranchu") || Build.PRODUCT.contains("sdk")
}
