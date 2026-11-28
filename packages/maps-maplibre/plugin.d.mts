import type { NativuePlugin } from '@nativue/core/config'

export interface MapLibrePluginOptions {
  /**
   * The style maps are drawn with when a <MapView> has no mapStyle: a style's URL (OpenFreeMap,
   * MapTiler, Stadia, with a key in the URL when they need one), or resource://<file> for a style JSON
   * in the app's resources. OpenFreeMap's "liberty" by default.
   */
  style?: string
}

export const DEFAULT_STYLE: string

export default function mapLibre(options?: MapLibrePluginOptions): NativuePlugin
