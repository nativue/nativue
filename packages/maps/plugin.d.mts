import type { NativuePlugin } from '@nativue/core/config'

export interface MapsPluginOptions {
  /**
   * What draws the maps on each platform: 'apple' (Apple Maps, iOS only, the default there) or a
   * provider package's name, installed in the app. Android has no default: without one, maps
   * there show nothing.
   */
  provider?: { ios?: 'apple' | (string & {}); android?: string }
}

export default function maps(options?: MapsPluginOptions): NativuePlugin
