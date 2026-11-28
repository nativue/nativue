export const DEFAULT_STYLE = 'https://tiles.openfreemap.org/styles/liberty'

/**
 * nativue.config.ts: `plugins: [mapLibre({ style: 'https://...' })]`. The style MapLibre draws maps
 * with when a <MapView> has no mapStyle: a style's URL, or resource://<file> for a style JSON in
 * the app's resources. OpenFreeMap's "liberty" by default, with no key.
 */
export default function mapLibre({ style = DEFAULT_STYLE } = {}) {
  if (typeof style !== 'string' || style.trim() === '') {
    throw new Error('@nativue/maps-maplibre: style is a style URL, a non-empty string')
  }

  return {
    name: '@nativue/maps-maplibre',
    ios: {
      infoPlist(plist) {
        plist.NativueMapLibreStyle = style
      },
    },
    android: {
      strings(strings) {
        strings.nativue_maplibre_style = style
      },
    },
  }
}
