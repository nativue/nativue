<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { Stack } from '@nativue/core/router'
import { Location } from '@nativue/location'
import {
  Circle,
  MapView,
  Marker,
  Polygon,
  Polyline,
  type Coordinate,
  type MapType,
  type MapViewMethods,
} from '@nativue/maps'

const BUTTON_CLASS =
  'items-center rounded-lg bg-white px-3 py-2 active:bg-slate-200 dark:bg-slate-800 dark:active:bg-slate-700'
const BUTTON_TEXT_CLASS = 'text-sm font-semibold text-slate-900 dark:text-white'
const STYLES = [
  'https://tiles.openfreemap.org/styles/liberty',
  'https://tiles.openfreemap.org/styles/positron',
  'https://tiles.openfreemap.org/styles/dark',
]
const MAP_TYPES: MapType[] = ['standard', 'satellite', 'hybrid']

const PAULISTA = { latitude: -23.5614, longitude: -46.6559 }
const IBIRAPUERA: Coordinate[] = [
  { latitude: -23.5826, longitude: -46.6611 },
  { latitude: -23.5826, longitude: -46.6494 },
  { latitude: -23.5937, longitude: -46.6494 },
  { latitude: -23.5937, longitude: -46.6611 },
]
const ROUTE: Coordinate[] = [
  { latitude: -23.5505, longitude: -46.6333 },
  { latitude: -23.5558, longitude: -46.6396 },
  { latitude: -23.5614, longitude: -46.6559 },
  { latitude: -23.5719, longitude: -46.6644 },
  { latitude: -23.5875, longitude: -46.6576 },
]
const PRICES = [
  { coordinate: { latitude: -23.5489, longitude: -46.6388 }, price: 120 },
  { coordinate: { latitude: -23.5672, longitude: -46.6487 }, price: 85 },
  { coordinate: { latitude: -23.5751, longitude: -46.6705 }, price: 240 },
]

// The same 400 places on every run: a small linear congruential generator.
const SCATTERED = (() => {
  let seed = 7

  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647

  return Array.from({ length: 400 }, (_, index) => ({
    id: index,
    coordinate: {
      latitude: -23.55 + (random() - 0.5) * 0.3,
      longitude: -46.63 + (random() - 0.5) * 0.3,
    },
  }))
})()

const map = useTemplateRef<MapViewMethods>('map')
const styleIndex = ref(0)
const mapTypeIndex = ref(0)
const isClustering = ref(true)
const followsUser = ref(false)
const selectedPrice = ref<number | null>(null)
const log = ref('Press the map, a marker or a cluster')
const zoom = ref('')
// What draws the map, from mapReady: Apple Maps has map types, MapLibre styles.
const provider = ref('')
const isApple = computed(() => provider.value === 'apple')
const clustering = computed(() => (isClustering.value ? { radius: 60, color: '#0E9F84' } : false))

function report(text: string) {
  log.value = text
}

function format({ latitude, longitude }: Coordinate) {
  return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
}

async function toggleFollow() {
  if (!followsUser.value) {
    const { granted } = await Location.requestPermission()
    if (!granted) return report('No location permission')
  }

  followsUser.value = !followsUser.value
}

function flyToPaulista() {
  map.value?.animateCamera(
    { center: PAULISTA, zoom: 15, bearing: 30, pitch: 45 },
    { duration: 1500 },
  )
}

function fitRoute() {
  map.value?.fitToCoordinates(ROUTE, { padding: 48 })
}

async function readCamera() {
  const camera = await map.value!.getCamera()

  report(
    `Camera: ${format(camera.center)} zoom ${camera.zoom.toFixed(1)} bearing ${Math.round(camera.bearing)}`,
  )
}
</script>

<template>
  <View class="flex-1 bg-slate-100 dark:bg-slate-950">
    <Stack.Screen :options="{ title: 'Maps' }" />

    <MapView
      ref="map"
      class="flex-1"
      :initial-camera="{ center: { latitude: -23.5614, longitude: -46.6459 }, zoom: 11 }"
      :map-style="provider && !isApple ? STYLES[styleIndex] : undefined"
      :map-type="isApple ? MAP_TYPES[mapTypeIndex] : undefined"
      :clustering="clustering"
      shows-user-location
      :follows-user-location="followsUser"
      @map-ready="
        (event) => {
          provider = event.provider
          report(`Drawn by ${event.provider}`)
        }
      "
      @press="({ coordinate }) => report(`Press at ${format(coordinate)}`)"
      @long-press="({ coordinate }) => report(`Long press at ${format(coordinate)}`)"
      @marker-press="({ id }) => report(`Marker ${id}`)"
      @cluster-press="({ markers }) => report(`Cluster of ${markers.length}`)"
      @region-change-complete="(region) => (zoom = region.zoom.toFixed(1))"
      @user-location-change="
        ({ coordinate }) => followsUser && report(`You: ${format(coordinate)}`)
      "
    >
      <Marker
        v-for="place in SCATTERED"
        :id="place.id"
        :key="place.id"
        :coordinate="place.coordinate"
        color="#10B39B"
      />

      <Marker
        v-for="(place, index) in PRICES"
        :id="`price-${index}`"
        :key="`price-${index}`"
        :coordinate="place.coordinate"
        :cluster="false"
        :z-index="1"
        @press="selectedPrice = place.price"
      >
        <View
          class="rounded-full px-2 py-1"
          :class="selectedPrice === place.price ? 'bg-slate-900' : 'bg-emerald-500'"
        >
          <Text class="text-sm font-bold text-white">R$ {{ place.price }}</Text>
        </View>
      </Marker>

      <Marker
        id="paulista"
        :coordinate="PAULISTA"
        title="Avenida Paulista"
        subtitle="São Paulo"
        color="#E11D48"
        :cluster="false"
      />
      <Polyline :coordinates="ROUTE" stroke-color="#2563EB" :stroke-width="4" />
      <Polygon
        :coordinates="IBIRAPUERA"
        fill-color="rgba(16, 179, 155, 0.3)"
        stroke-color="#10B39B"
      />
      <Circle
        :center="PAULISTA"
        :radius="800"
        fill-color="rgba(225, 29, 72, 0.15)"
        stroke-color="#E11D48"
        :stroke-width="1"
      />

      <template #cluster="{ count }">
        <View
          class="h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-[#0E9F84]"
        >
          <Text class="text-sm font-bold text-white">{{ count }}</Text>
        </View>
      </template>
    </MapView>

    <SafeAreaView>
      <View class="gap-2 p-3">
        <Text class="text-sm text-slate-700 dark:text-slate-300">{{ log }} · zoom {{ zoom }}</Text>
        <View class="flex-row flex-wrap gap-2">
          <Pressable :class="BUTTON_CLASS" @press="flyToPaulista">
            <Text :class="BUTTON_TEXT_CLASS">Fly to Paulista</Text>
          </Pressable>
          <Pressable :class="BUTTON_CLASS" @press="fitRoute">
            <Text :class="BUTTON_TEXT_CLASS">Fit the route</Text>
          </Pressable>
          <Pressable :class="BUTTON_CLASS" @press="readCamera">
            <Text :class="BUTTON_TEXT_CLASS">Camera</Text>
          </Pressable>
          <Pressable :class="BUTTON_CLASS" @press="isClustering = !isClustering">
            <Text :class="BUTTON_TEXT_CLASS">Clusters {{ isClustering ? 'on' : 'off' }}</Text>
          </Pressable>
          <Pressable :class="BUTTON_CLASS" @press="toggleFollow">
            <Text :class="BUTTON_TEXT_CLASS">
              {{ followsUser ? 'Stop following' : 'Follow me' }}
            </Text>
          </Pressable>
          <Pressable
            v-if="provider && !isApple"
            :class="BUTTON_CLASS"
            @press="styleIndex = (styleIndex + 1) % STYLES.length"
          >
            <Text :class="BUTTON_TEXT_CLASS">Style</Text>
          </Pressable>
          <Pressable
            v-if="isApple"
            :class="BUTTON_CLASS"
            @press="mapTypeIndex = (mapTypeIndex + 1) % MAP_TYPES.length"
          >
            <Text :class="BUTTON_TEXT_CLASS">Type: {{ MAP_TYPES[mapTypeIndex] }}</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  </View>
</template>
