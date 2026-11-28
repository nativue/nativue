package dev.nativue.maps.maplibre

import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry
import dev.nativue.maps.MapProviders

/** MapLibre Native as @nativue/maps' provider: maps({ provider: { android: '@nativue/maps-maplibre' } }). */
class MapLibrePlugin : NativuePlugin {
    // Again for each activity: it replaces the same maker.
    override fun register(registry: PluginRegistry) {
        MapProviders.register("@nativue/maps-maplibre") { context -> MapLibreProvider(context) }
    }
}
