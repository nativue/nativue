# @nativue/maps-maplibre

[MapLibre Native](https://maplibre.org) as the map provider of
[@nativue/maps](../maps/README.md): vector maps from any style, on iOS and Android, with no key by
default. It draws `<MapView>`; the components and their API are `@nativue/maps`'.

```sh
npm install @nativue/maps @nativue/maps-maplibre
```

```ts
// nativue.config.ts
import maps from '@nativue/maps/plugin'
import mapLibre from '@nativue/maps-maplibre/plugin'

export default defineConfig({
  plugins: [
    // Apple Maps stays on iOS; ios: '@nativue/maps-maplibre' gives both platforms the same look.
    maps({ provider: { android: '@nativue/maps-maplibre' } }),
    mapLibre({ style: 'https://tiles.openfreemap.org/styles/liberty' }),
  ],
})
```

Then rebuild the app (`npm run ios`, `npm run android`).

## Styles

`style` (and a `<MapView>`'s `mapStyle`) is a style's URL, from any provider:

| Style                                                                                                                                       | Key        |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| [OpenFreeMap](https://openfreemap.org): `https://tiles.openfreemap.org/styles/liberty` (the default), `positron`, `bright`, `dark`, `fiord` | none       |
| [MapTiler](https://www.maptiler.com/cloud/): `https://api.maptiler.com/maps/streets-v2/style.json?key=…`                                    | in the URL |
| [Stadia Maps](https://stadiamaps.com): `https://tiles.stadiamaps.com/styles/alidade_smooth.json?api_key=…`                                  | in the URL |

A style JSON of your own goes in the app's resources and is named with `resource://`:

```ts
resources: [{ source: './assets/map-style.json', android: { type: 'assets' } }],
plugins: [mapLibre({ style: 'resource://map-style.json' })],
```

> [!NOTE]
> OpenFreeMap is free, with no key and no limits, and runs on donations, with no service level
> agreement. For a large app, host the tiles yourself (OpenFreeMap is open source, with weekly
> downloads of the whole planet) or use a paid provider. Never point a style at
> `tile.openstreetmap.org`: its usage policy forbids heavy use, which an app that ships to many users
> is.

## Attribution

The map shows its style's attribution (for OpenFreeMap, "OpenFreeMap © OpenMapTiles Data from
OpenStreetMap") behind the ⓘ button, with MapLibre's logo, and both always show: OpenStreetMap's
license requires its credit to be visible. `attributionPosition` moves them to another corner.

## What it supports

Everything `<MapView>` has but `mapType` (a style is the map's look: pick a satellite style
instead).

- **Clusters:** the GeoJSON source's own, so `clustering.radius` and `clustering.minPoints` work.
- **Markers:** symbols. Vue content and images are anchored at their `anchor`.
- **Titles:** `title` shows below the marker, and `subtitle` too once the marker is pressed, as on
  Apple Maps. They use a font from the style's own labels; labels that collide hide, the markers don't.
- **Circles:** polygons of 64 points.
- **Styles:** changing `mapStyle` keeps every marker and shape.

## Size

What MapLibre adds to a release build (an app bundle downloads only the device's ABI):

| Platform | Installed               | Download     |
| -------- | ----------------------- | ------------ |
| iOS      | 7.8 MB (arm64)          | about 3.2 MB |
| Android  | about 12 MB (arm64 APK) | about 4.5 MB |

## Versions

MapLibre Native 6.31 on iOS (7.x needs iOS 15.5; nativue's minimum is 15.1), and 13.8 on Android
(`android-sdk-opengl`: OpenGL ES runs on every device and emulator, at half the size of the build that
also has Vulkan).

## Planned

Offline maps and heatmaps.
