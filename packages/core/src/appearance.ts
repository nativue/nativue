// The platform the app runs on, the system's light or dark appearance, and the window's size.
import {
  computed,
  inject,
  provide,
  readonly,
  shallowRef,
  type InjectionKey,
  type Ref,
} from '@vue/runtime-core'

export type ColorScheme = 'light' | 'dark'
export type PlatformOS = 'ios' | 'android'
export type WindowSize = { width: number; height: number }
/** In points: how far the system bars, notch and home indicator (and a tab bar, on iOS) reach in. */
export type EdgeInsets = { top: number; right: number; bottom: number; left: number }
type ColorSchemeListener = (colorScheme: ColorScheme) => void

const colorSchemeListeners = new Set<ColorSchemeListener>()
let colorScheme: ColorScheme = __native.colorScheme()
const colorSchemeRef = shallowRef(colorScheme)
const windowSizeRef = shallowRef<WindowSize>(__native.windowSize())
const windowInsetsRef = shallowRef<EdgeInsets>(__native.safeAreaInsets())
const SAFE_AREA_INSETS_KEY: InjectionKey<Readonly<Ref<EdgeInsets>>> = Symbol('safeAreaInsets')

//   Platform.OS === 'ios'
//   Platform.Version   '18.2' on iOS, the API level (35) on Android
//   Platform.select({ ios: 17, android: 16 })
export const Platform = {
  OS: __native.platform(),
  Version: __native.platformVersion(),

  select<Value>(values: { ios?: Value; android?: Value; default?: Value }): Value | undefined {
    return values[Platform.OS] ?? values.default
  },
}

//   Appearance.getColorScheme() -> 'light' | 'dark'
//   const stop = Appearance.addChangeListener((colorScheme) => …)
export const Appearance = {
  getColorScheme(): ColorScheme {
    return colorScheme
  },

  /** Returns a function that removes the listener. */
  addChangeListener(listener: ColorSchemeListener): () => void {
    colorSchemeListeners.add(listener)

    return () => colorSchemeListeners.delete(listener)
  },
}

//   const colorScheme = useColorScheme()   'light' | 'dark', follows the system
export function useColorScheme(): Readonly<Ref<ColorScheme>> {
  return readonly(colorSchemeRef)
}

// Native calls it when the system switches between light and dark.
globalThis.__colorSchemeChanged = (nextColorScheme) => {
  if (nextColorScheme === colorScheme) return

  colorScheme = nextColorScheme
  colorSchemeRef.value = nextColorScheme
  colorSchemeListeners.forEach((listener) => listener(nextColorScheme))
}

// Dimensions.get('window') -> { width, height } in points, right now.
export const Dimensions = {
  get(_dimension: 'window'): WindowSize {
    return windowSizeRef.value
  },
}

//   const window = useWindowDimensions()   { width, height }, follows rotation and split view
export function useWindowDimensions(): Readonly<Ref<WindowSize>> {
  return readonly(windowSizeRef)
}

// Native calls it when the window is resized: rotation, split view.
globalThis.__windowSizeChanged = (windowSize) => {
  windowSizeRef.value = windowSize
}

//   const insets = useSafeAreaInsets()   { top, right, bottom, left }, of the screen it's on, live
export function useSafeAreaInsets(): Readonly<Ref<EdgeInsets>> {
  return inject(SAFE_AREA_INSETS_KEY, readonly(windowInsetsRef))
}

/** For content under a custom header, which pads the top itself: the enclosing insets without it. */
export function provideSafeAreaInsetsBelowHeader(isBelowHeader: () => boolean) {
  const enclosingInsets = useSafeAreaInsets()

  provide(
    SAFE_AREA_INSETS_KEY,
    computed(() =>
      isBelowHeader() ? { ...enclosingInsets.value, top: 0 } : enclosingInsets.value,
    ),
  )
}

/**
 * For a navigator's screen: its content gets the screen's insets, which native reports through the
 * returned function. The enclosing ones, live, until then.
 */
export function provideSafeAreaInsets(): (insets: EdgeInsets) => void {
  const enclosingInsets = useSafeAreaInsets()
  const reportedRef = shallowRef<EdgeInsets | null>(null)

  provide(
    SAFE_AREA_INSETS_KEY,
    computed(() => reportedRef.value ?? enclosingInsets.value),
  )

  return (insets) => updateInsets(reportedRef, insets)
}

function updateInsets(insetsRef: Ref<EdgeInsets | null>, insets: EdgeInsets) {
  const current = insetsRef.value
  const isSame =
    current !== null &&
    (['top', 'right', 'bottom', 'left'] as const).every((edge) => current[edge] === insets[edge])

  if (!isSame) insetsRef.value = insets
}

// Native calls it when the window's safe area changes: rotation, bars shown or hidden.
globalThis.__safeAreaInsetsChanged = (insets) => updateInsets(windowInsetsRef, insets)
