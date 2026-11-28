import {
  camelize,
  computed,
  defineComponent,
  getCurrentInstance,
  h,
  inject,
  onUnmounted,
  processColor,
  provide,
  ref,
  requireNativeFunction,
  shallowReactive,
  watch,
  watchEffect,
  type InjectionKey,
  type PropType,
} from '@nativue/core'
import {
  anchorPoint,
  diffItems,
  type AnchorOption,
  type Coordinate,
  type MapItem,
  type MarkerItem,
  type SentItems,
} from './children'
import {
  clusterMembers,
  coordinatesToSeparate,
  nativeClustering,
  usedClusteringOptions,
  type ClusteringOptions,
} from './clustering'

export type { Anchor, AnchorOption, Coordinate } from './children'
export type { ClusteringOptions } from './clustering'

declare const process: { env: { NODE_ENV?: string } }

export interface Camera {
  center: Coordinate
  /** 0 shows the whole world in 512 points; each level doubles it. */
  zoom: number
  /** Degrees clockwise from north at the top. */
  bearing: number
  /** Degrees from looking straight down. */
  pitch: number
}

export interface MapRegion extends Camera {
  bounds: { northEast: Coordinate; southWest: Coordinate }
}

export type MapType = 'standard' | 'satellite' | 'hybrid'

export type AttributionPosition = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'

export interface EdgePadding {
  top: number
  right: number
  bottom: number
  left: number
}

export interface MapPressEvent {
  coordinate: Coordinate
}

export interface MarkerPressEvent {
  /** The marker's `id` prop. */
  id: string | number | undefined
  coordinate: Coordinate
}

export interface ClusterPressEvent {
  markers: MarkerPressEvent[]
  coordinate: Coordinate
  /** Stops the map zooming in until the cluster splits. */
  preventDefault(): void
}

export interface UserLocation {
  coordinate: Coordinate
  /** Meters. */
  accuracy: number
  /** Degrees from north, when the device knows. */
  heading: number | null
}

/** The methods a ref to <MapView> has. */
export interface MapViewMethods {
  /** Moves the camera to what's given, keeping the rest. duration: milliseconds, 500 by default. */
  animateCamera(camera: Partial<Camera>, options?: { duration?: number }): Promise<void>
  /** Shows every coordinate, north up and flat, with padding (points, 32 by default) inside the map's edges. */
  fitToCoordinates(
    coordinates: Coordinate[],
    options?: { padding?: number | Partial<EdgePadding>; animated?: boolean },
  ): Promise<void>
  getCamera(): Promise<Camera>
}

interface Registration {
  /** What draws the map: 'apple' or the provider package's name. */
  provider: string
  /** The props the map provider can't do. */
  unsupported: string[]
  /** The package nativue.config.ts names, when it registered no provider; '' when it names none. */
  missingProvider: string | null
}

interface MarkerMeta {
  userId: string | number | undefined
  onPress: (event: MarkerPressEvent) => void
}

interface MapContext {
  items: Map<string, MapItem>
  markers: Map<string, MarkerMeta>
}

const MAP: InjectionKey<MapContext> = Symbol('MapView')

const nativeAnimateCamera =
  requireNativeFunction<
    (mapId: number, camera: Partial<Camera>, duration: number) => Promise<void>
  >('maps.animateCamera')
const nativeFitToCoordinates =
  requireNativeFunction<
    (
      mapId: number,
      coordinates: Coordinate[],
      padding: EdgePadding,
      animated: boolean,
    ) => Promise<void>
  >('maps.fitToCoordinates')
const nativeGetCamera = requireNativeFunction<(mapId: number) => Promise<Camera>>('maps.getCamera')
const nativeRelease = requireNativeFunction<(mapId: number) => void>('maps.release')
const hasLocationPermission = requireNativeFunction<() => boolean>('maps.hasLocationPermission')

// A reload's new JavaScript has no maps yet: those of the one before never unmounted.
requireNativeFunction<() => void>('maps.releaseAll')()

// Drawn into an image, never seen: under the map, outside its edges.
const CONTENT_STYLE = { position: 'absolute', left: '100%', top: 0 }
const isDevelopment = process.env.NODE_ENV !== 'production'

let lastMapId = 0
let lastItemId = 0

export const MapView = defineComponent({
  name: 'MapView',
  inheritAttrs: false,
  props: {
    /** Where the map starts; later changes don't move it (use animateCamera). */
    initialCamera: Object as PropType<Partial<Camera> & { center: Coordinate }>,
    /** A style's URL, for providers that draw styles. */
    mapStyle: String,
    mapType: String as PropType<MapType>,
    scrollEnabled: { type: Boolean, default: true },
    zoomEnabled: { type: Boolean, default: true },
    rotateEnabled: { type: Boolean, default: true },
    pitchEnabled: { type: Boolean, default: true },
    showsCompass: { type: Boolean, default: true },
    /** Uses @nativue/location's permission: ask for it first, with Location.requestPermission(). */
    showsUserLocation: Boolean,
    followsUserLocation: Boolean,
    clustering: [Boolean, Object] as PropType<boolean | ClusteringOptions>,
    attributionPosition: String as PropType<AttributionPosition>,
  },
  emits: {
    /** provider: what draws it, 'apple' or the provider package's name. */
    mapReady: (_event: { provider: string }) => true,
    press: (_event: MapPressEvent) => true,
    longPress: (_event: MapPressEvent) => true,
    markerPress: (_event: MarkerPressEvent) => true,
    clusterPress: (_event: ClusterPressEvent) => true,
    regionChange: (_region: MapRegion) => true,
    regionChangeComplete: (_region: MapRegion) => true,
    userLocationChange: (_location: UserLocation) => true,
  },
  setup(props, { attrs, emit, expose, slots }) {
    const mapId = ++lastMapId
    const instance = getCurrentInstance()!
    const context: MapContext = { items: shallowReactive(new Map()), markers: new Map() }
    let sent: SentItems = new Map()
    // Counts native has no cluster image for yet: the #cluster slot draws them.
    const clusterCounts = ref<number[]>([])
    let markRegistered = () => {}
    let providerName = ''
    const registered = new Promise<void>((resolve) => (markRegistered = resolve))

    // Sent once: a parent rendering a new literal mustn't move the camera back.
    const initialCamera = props.initialCamera
    // The same object until the options change, so native only hears of real changes.
    const clustering = computed(() => nativeClustering(props.clustering, processColor))

    provide(MAP, context)
    onUnmounted(async () => {
      await registered
      nativeRelease(mapId)
    })

    const methods: MapViewMethods = {
      async animateCamera(camera, { duration = 500 } = {}) {
        await registered

        return nativeAnimateCamera(mapId, camera, duration)
      },

      async fitToCoordinates(coordinates, { padding = 32, animated = true } = {}) {
        if (coordinates.length === 0) return

        await registered

        return nativeFitToCoordinates(mapId, coordinates, edgePadding(padding), animated)
      },

      async getCamera() {
        await registered

        return nativeGetCamera(mapId)
      },
    }

    expose(methods)

    if (isDevelopment) {
      watch(
        () => props.showsUserLocation,
        (showsUserLocation) => showsUserLocation && warnWithoutLocationPermission(),
        { immediate: true },
      )
    }

    const marker = (id: string) => context.items.get(id) as MarkerItem | undefined

    const pressEvent = (id: string): MarkerPressEvent => ({
      id: context.markers.get(id)?.userId,
      coordinate: marker(id)!.coordinate,
    })

    const eventForwarders = {
      onRegistered: ({ provider, unsupported, missingProvider }: Registration) => {
        providerName = provider
        markRegistered()
        if (missingProvider !== null) console.error(missingProviderMessage(missingProvider))
        if (isDevelopment)
          warnUnsupported(usedProps(instance.vnode.props, props.clustering), unsupported)
      },

      onMapready: () => emit('mapReady', { provider: providerName }),

      onMappress: (event: MapPressEvent) => emit('press', event),

      onMaplongpress: (event: MapPressEvent) => emit('longPress', event),

      onMarkerpress: ({ id }: { id: string }) => {
        if (!marker(id)) return

        const event = pressEvent(id)
        context.markers.get(id)?.onPress(event)
        emit('markerPress', event)
      },

      onClusterpress: ({
        markerIds,
        coordinate,
      }: {
        markerIds: string[]
        coordinate: Coordinate
      }) => {
        const members = clusterMembers(markerIds, context.items as Map<string, MarkerItem>)
        let isPrevented = false

        emit('clusterPress', {
          markers: members.map(({ id }) => pressEvent(id)),
          coordinate,
          preventDefault: () => (isPrevented = true),
        })
        if (isPrevented) return

        // The map may be gone by the time it would zoom.
        methods.fitToCoordinates(coordinatesToSeparate(members), { padding: 64 }).catch(() => {})
      },

      onRegionchange: ({ region }: { region: MapRegion }) => emit('regionChange', region),

      onRegionchangecomplete: ({ region }: { region: MapRegion }) =>
        emit('regionChangeComplete', region),

      onUserlocationchange: (location: UserLocation) => emit('userLocationChange', location),

      onClustercounts: ({ counts }: { counts: number[] }) => {
        if (!slots.cluster) return

        // ponytail: every count ever asked for stays drawn; cap it if apps cluster thousands of sizes.
        clusterCounts.value = [...new Set([...clusterCounts.value, ...counts])]
      },
    }

    return () => {
      const { clustering: _clustering, initialCamera: _initialCamera, ...options } = props
      const diff = diffItems(sent, context.items.values())
      const clusterContents = slots.cluster
        ? clusterCounts.value.map((count) =>
            h(
              MarkerContent,
              { key: `cluster-${count}`, clusterCount: count },
              { default: () => slots.cluster!({ count }), _: 1 },
            ),
          )
        : []

      sent = diff.sent

      return h(
        'NativueMap',
        {
          ...attrs,
          ...options,
          ...eventForwarders,
          mapId,
          initialCamera,
          clustering: clustering.value,
          hasClusterContent: Boolean(slots.cluster),
          changes: diff.changes,
        },
        [...(slots.default?.() ?? []), ...clusterContents],
      )
    }
  },
})

/** Draws its slot into an image for native; renders again only when what the slot uses changes. */
const MarkerContent = defineComponent({
  name: 'MarkerContent',
  props: { markerId: String, clusterCount: Number },
  setup(props, { slots }) {
    let renders = 0

    // Each render, a new renderCount: native draws the image again once the views settle.
    return () =>
      h(
        'NativueMapMarkerContent',
        { ...props, renderCount: ++renders, style: CONTENT_STYLE },
        slots.default?.(),
      )
  },
})

const stroke = {
  strokeColor: String,
  /** Points. */
  strokeWidth: { type: Number, default: 2 },
  zIndex: { type: Number, default: 0 },
}

/** Registers the child with its <MapView> while it's mounted; item() is read again as it changes. */
function useMapItem(componentName: string, item: (id: string) => MapItem): string {
  const context = inject(MAP, null)
  const id = String(++lastItemId)

  if (!context) throw new Error(`<${componentName}> goes inside a <MapView>`)

  watchEffect(() => context.items.set(id, item(id)))
  onUnmounted(() => {
    context.items.delete(id)
    context.markers.delete(id)
  })

  return id
}

export const Marker = defineComponent({
  name: 'Marker',
  props: {
    coordinate: { type: Object as PropType<Coordinate>, required: true },
    /** Its own, for onMarkerPress and onClusterPress. */
    id: [String, Number],
    title: String,
    subtitle: String,
    /** The default pin's color. */
    color: String,
    /** A file in the app's resources (nativue.config.ts), without its extension, or an http(s) URL. */
    image: String,
    /** The image's or content's point that sits on the coordinate. 'bottom' by default. */
    anchor: { type: [String, Object] as PropType<AnchorOption>, default: 'bottom' },
    /** false: never goes into a cluster. */
    cluster: { type: Boolean, default: true },
    zIndex: { type: Number, default: 0 },
  },
  emits: { press: (_event: MarkerPressEvent) => true },
  setup(props, { emit, slots }) {
    const id = useMapItem('Marker', (id) => ({
      kind: 'marker',
      id,
      coordinate: { latitude: props.coordinate.latitude, longitude: props.coordinate.longitude },
      title: props.title ?? null,
      subtitle: props.subtitle ?? null,
      color: props.color ? processColor(props.color) : null,
      image: props.image ?? null,
      hasContent: Boolean(slots.default),
      anchor: anchorPoint(props.anchor),
      cluster: props.cluster,
      zIndex: props.zIndex,
    }))

    inject(MAP)!.markers.set(id, {
      get userId() {
        return props.id
      },
      onPress: (event) => emit('press', event),
    })

    return () =>
      slots.default ? h(MarkerContent, { markerId: id }, { default: slots.default, _: 1 }) : null
  },
})

export const Polyline = defineComponent({
  name: 'Polyline',
  props: {
    coordinates: { type: Array as PropType<Coordinate[]>, required: true },
    ...stroke,
  },
  setup(props) {
    useMapItem('Polyline', (id) => ({
      kind: 'polyline',
      id,
      coordinates: props.coordinates.map(plainCoordinate),
      strokeColor: color(props.strokeColor),
      strokeWidth: props.strokeWidth,
      zIndex: props.zIndex,
    }))

    return () => null
  },
})

export const Polygon = defineComponent({
  name: 'Polygon',
  props: {
    coordinates: { type: Array as PropType<Coordinate[]>, required: true },
    fillColor: String,
    ...stroke,
  },
  setup(props) {
    useMapItem('Polygon', (id) => ({
      kind: 'polygon',
      id,
      coordinates: props.coordinates.map(plainCoordinate),
      fillColor: color(props.fillColor),
      strokeColor: color(props.strokeColor),
      strokeWidth: props.strokeWidth,
      zIndex: props.zIndex,
    }))

    return () => null
  },
})

export const Circle = defineComponent({
  name: 'Circle',
  props: {
    center: { type: Object as PropType<Coordinate>, required: true },
    /** Meters. */
    radius: { type: Number, required: true },
    fillColor: String,
    ...stroke,
  },
  setup(props) {
    useMapItem('Circle', (id) => ({
      kind: 'circle',
      id,
      center: plainCoordinate(props.center),
      radius: props.radius,
      fillColor: color(props.fillColor),
      strokeColor: color(props.strokeColor),
      strokeWidth: props.strokeWidth,
      zIndex: props.zIndex,
    }))

    return () => null
  },
})

/** Only the two fields: a Position's coords from @nativue/location work as they are. */
function plainCoordinate({ latitude, longitude }: Coordinate): Coordinate {
  return { latitude, longitude }
}

function color(value: string | undefined): number | null {
  return value ? processColor(value) : null
}

function edgePadding(padding: number | Partial<EdgePadding>): EdgePadding {
  if (typeof padding === 'number') {
    return { top: padding, right: padding, bottom: padding, left: padding }
  }

  return { top: 0, right: 0, bottom: 0, left: 0, ...padding }
}

/** The props the app set on <MapView>, as the provider names what it lacks. */
function usedProps(
  vnodeProps: Record<string, unknown> | null,
  clustering: boolean | ClusteringOptions | undefined,
): string[] {
  const names = Object.entries(vnodeProps ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([name]) => camelize(name))

  return [...names, ...usedClusteringOptions(clustering)]
}

function warnUnsupported(used: string[], unsupported: string[]) {
  used
    .filter((prop) => unsupported.includes(prop))
    .forEach((prop) =>
      console.warn(`[nativue] <MapView>: this platform's map provider doesn't support ${prop}`),
    )
}

function missingProviderMessage(packageName: string): string {
  if (packageName === '') {
    return "[nativue] <MapView>: no map provider draws maps on this platform: name a provider package in maps({ provider: { android: '<package>' } }) in nativue.config.ts"
  }

  return `[nativue] <MapView>: ${packageName}, the map provider maps({ provider }) names in nativue.config.ts, registers no map provider`
}

/** Only read: asking is @nativue/location's, which the app installs to show the user's location. */
function warnWithoutLocationPermission() {
  if (hasLocationPermission()) return

  console.warn(
    "[nativue] <MapView showsUserLocation>: the app has no location permission, so the user's location doesn't show. Ask for it with Location.requestPermission() from @nativue/location.",
  )
}
