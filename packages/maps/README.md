# @nativue/maps

Maps in [nativue](https://github.com/nativue/nativue) apps: markers (with Vue content too), lines,
polygons, circles, clusters and the camera, with one API whatever draws the map.

```sh
npm install @nativue/maps
```

Then rebuild the app (`npm run ios`, `npm run android`): its native code is linked when the app is
built.

```vue
<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { MapView, Marker, Polyline, type MapViewMethods } from '@nativue/maps'

const map = useTemplateRef<MapViewMethods>('map')
const store = { latitude: -23.5614, longitude: -46.6559 }
</script>

<template>
  <MapView
    ref="map"
    class="flex-1"
    :initial-camera="{ center: store, zoom: 13 }"
    clustering
    @marker-press="({ id }) => open(id)"
  >
    <Marker id="store" :coordinate="store" title="Our store" color="#10B39B" />
    <Marker :coordinate="store" anchor="bottom">
      <View class="rounded-full bg-emerald-500 px-2 py-1">
        <Text class="text-white">R$ 120</Text>
      </View>
    </Marker>
    <Polyline :coordinates="route" stroke-color="#2563EB" :stroke-width="4" />
  </MapView>
</template>
```

## Providers

A provider draws the maps. Apple Maps (MapKit, no key) comes with this package and draws them on
iOS by default. Other providers are packages of their own, so an app only gets the SDKs it installs:
[@nativue/maps-maplibre](../maps-maplibre/README.md) (iOS and Android, no key). Name the package in
`nativue.config.ts`, for each platform it draws on.

```ts
import maps from '@nativue/maps/plugin'

export default defineConfig({
  plugins: [maps({ provider: { ios: 'apple', android: '@nativue/maps-maplibre' } })],
})
```

Android has no default: without a provider, maps there stay empty and log why. A provider that
isn't installed stops `prebuild`, saying what to install. Changing providers changes only the config: screens and imports stay as they are. A
provider's own options (a style, a key) go in its own plugin.

What each provider supports. Using a prop a provider can't do warns in development, and nothing
else happens:

| Feature                                        | Apple (iOS)                                    | [MapLibre](../maps-maplibre/README.md) (iOS, Android) |
| ---------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------- |
| key                                            | none                                           | none with OpenFreeMap, the default style              |
| markers, Vue content, lines, polygons, circles | ✓                                              | ✓                                                     |
| `mapType`                                      | ✓                                              | — (a satellite style instead)                         |
| `mapStyle`                                     | —                                              | ✓, any style's URL                                    |
| clustering                                     | ✓, MapKit's: markers whose views overlap       | ✓                                                     |
| `clustering.radius`, `clustering.minPoints`    | —                                              | ✓                                                     |
| `attributionPosition`                          | — (Apple's "Legal" link is always bottom left) | ✓                                                     |
| gestures, compass, user location               | ✓                                              | ✓                                                     |

## `<MapView>`

| Prop                                                            |                                                                                          |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `initialCamera`                                                 | `{ center, zoom?, bearing?, pitch? }`, where the map starts; later changes don't move it |
| `mapStyle`                                                      | a style's URL, for providers that draw styles                                            |
| `mapType`                                                       | `'standard'`, `'satellite'` or `'hybrid'`                                                |
| `scrollEnabled`, `zoomEnabled`, `rotateEnabled`, `pitchEnabled` | the gestures, `true` by default                                                          |
| `showsCompass`                                                  | `true` by default; shows when the map is rotated                                         |
| `showsUserLocation`, `followsUserLocation`                      | the user's dot, and the camera following it                                              |
| `clustering`                                                    | `true` or `{ radius, minPoints, color, textColor, size }`: below                         |
| `attributionPosition`                                           | `'topLeft'`, `'topRight'`, `'bottomLeft'` or `'bottomRight'`                             |

`zoom` is 0 for the whole world in 512 points, and each level doubles it (about 15 for streets).
`bearing` is degrees clockwise from north; `pitch` degrees from looking straight down. Coordinates
are `{ latitude, longitude }`, as `@nativue/location` gives them.

| Event                                  | Payload                                                                                                         |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `mapReady`                             | `{ provider }`, when the map has drawn: `'apple'` or the provider package's name                                |
| `press`, `longPress`                   | `{ coordinate }`, off markers                                                                                   |
| `markerPress`                          | `{ id, coordinate }`: the marker's `id` prop                                                                    |
| `clusterPress`                         | `{ markers, coordinate, preventDefault() }`                                                                     |
| `regionChange`, `regionChangeComplete` | `{ center, zoom, bearing, pitch, bounds: { northEast, southWest } }`: while the camera moves, and when it stops |
| `userLocationChange`                   | `{ coordinate, accuracy, heading }`                                                                             |

A ref to it has:

| Method                                                   |                                                                                                           |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `animateCamera(camera, { duration? })`                   | moves to what's given of `{ center, zoom, bearing, pitch }`, keeping the rest; 500 ms by default          |
| `fitToCoordinates(coordinates, { padding?, animated? })` | shows them all, north up and flat; `padding` is points, or `{ top, right, bottom, left }` (32 by default) |
| `getCamera()`                                            | `{ center, zoom, bearing, pitch }`                                                                        |

### The user's location

The map doesn't ask for the permission: install [@nativue/location](../location/README.md) and ask
with it first. In development, the map warns when `showsUserLocation` is on without it:

```ts
import { Location } from '@nativue/location'

const { granted } = await Location.requestPermission()
```

The iOS prompt's text goes in `location({ whenInUsePermission })` ([@nativue/location](../location/README.md)).

## Children

| Component    | Props                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| `<Marker>`   | `coordinate`, `id`, `title`, `subtitle`, `color` (the pin's), `image`, `anchor`, `cluster`, `zIndex`; `@press` |
| `<Polyline>` | `coordinates`, `strokeColor`, `strokeWidth` (points), `zIndex`                                                 |
| `<Polygon>`  | `coordinates`, `fillColor`, `strokeColor`, `strokeWidth`, `zIndex`                                             |
| `<Circle>`   | `center`, `radius` (meters), `fillColor`, `strokeColor`, `strokeWidth`, `zIndex`                               |

A marker shows the provider's pin, or `image`: a file in the app's resources without its extension
(`{ source: './assets/pin.png', android: { type: 'drawable' } }` in `resources`, then
`image="pin"`), or an http(s) URL.

Children tell the map what they are, and the map sends native only what changed: moving one marker
among hundreds sends one marker.

### Vue content

A marker's slot is its look:

```vue
<Marker :coordinate="place" anchor="bottom" @press="select(place)">
  <View class="rounded-full bg-emerald-500 px-2 py-1">
    <Text class="text-white">R$ {{ place.price }}</Text>
  </View>
</Marker>
```

The content renders as native views, hidden under the map, and is drawn into an image the marker
shows. It's drawn again when what the slot uses changes. So it looks the same with every provider,
stays light with hundreds of markers, and clusters like any marker. The image isn't interactive
inside: the whole marker takes the press. A component inside that changes its own state, an
`<Image>` that loads after it's drawn or an animation isn't drawn again: prefer the marker's `image`
for pictures, and keep the content's state in the slot's scope.

Showing live views over the map was the other way. It's interactive, but each marker is a view the
map moves on every frame, heavier with many markers, different with each provider, and it can't go
into a native cluster.

`anchor` is the point of the image that sits on the coordinate: `'bottom'` (the default, its bottom
center, like a pin), `'center'`, or `{ x, y }` as fractions of its width and height.

## Clustering

```vue
<MapView :clustering="{ radius: 60, color: '#0E9F84' }" @cluster-press="onClusterPress">
  <Marker v-for="store in stores" :key="store.id" :id="store.id" :coordinate="store.coordinate" />

  <template #cluster="{ count }">
    <View class="h-10 w-10 items-center justify-center rounded-full bg-emerald-600">
      <Text class="font-bold text-white">{{ count }}</Text>
    </View>
  </template>
</MapView>
```

Markers close together on screen join into a cluster as the map zooms out, with each provider's
native clustering. A cluster shows its count in a circle, by default: `color`, `textColor` and `size`
(points) change it, and the `#cluster` slot replaces it, drawn like a marker's content. `radius`
(points, 50 by default) and `minPoints` (2) set when markers join.

Pressing a cluster zooms in until it splits; `clusterPress` gets its markers first, and
`preventDefault()` keeps the map where it is. `:cluster="false"` keeps a marker out of clusters.

## Attribution

Maps show their data's attribution, and no prop hides it: `attributionPosition` only moves it,
where the provider can. A provider that draws OpenStreetMap data keeps "© OpenStreetMap
contributors" visible, as its license requires.

## Planned

- Google Maps, as `@nativue/maps-google`
- offline maps
- heatmaps
