import Nativue
import NativueMaps

/// Draws @nativue/maps' <MapView> with MapLibre, when maps({ provider: { ios: '@nativue/maps-maplibre' } }).
public final class MapLibrePlugin: NativuePlugin {
    public init() {}

    public func register(in registry: PluginRegistry) {
        MapProviders.register("@nativue/maps-maplibre") { MapLibreProvider() }
    }
}
