package dev.nativue.symbols

import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry

/** <SystemIcon> (src/index.ts) and systemIcon()'s tab bar and header icons: Material Symbols. */
class SymbolsPlugin : NativuePlugin {
    override fun register(registry: PluginRegistry) {
        registry.addView("SystemIcon") { sendEvent ->
            SystemIconView(registry.activity ?: registry.applicationContext, sendEvent)
        }
        registry.addIconDrawer("materialSymbol") { icon, size ->
            MaterialSymbols.bitmap(registry.applicationContext, icon, size)
        }
    }
}
