import {
  defineComponent,
  onUnmounted,
  shallowReactive,
  watchEffect,
  type ComputedRef,
  type PropType,
} from '@vue/runtime-core'
import { useIsFocused } from './focus'

/** 'light': light icons, for dark backgrounds. 'auto': dark icons in light mode, light ones in dark mode. */
export type StatusBarStyle = 'auto' | 'light' | 'dark'

interface StatusBarEntry {
  props: { style: StatusBarStyle; hidden: boolean }
  isFocused: ComputedRef<boolean>
}

const entries = shallowReactive<StatusBarEntry[]>([])

// The last <StatusBar> mounted on a focused screen wins: a screen's over its layout's. Runs at start
// too, so a reload resets what the previous bundle set.
watchEffect(() => {
  const entry = entries.filter((entry) => entry.isFocused.value).at(-1)

  __native.setStatusBar(entry?.props.style ?? 'auto', entry?.props.hidden ?? false)
})

//   <StatusBar style="light" />   while its screen is focused
//   <StatusBar :hidden="isFullScreen" />
export const StatusBar = defineComponent({
  name: 'StatusBar',
  props: {
    style: { type: String as PropType<StatusBarStyle>, default: 'auto' },
    hidden: { type: Boolean, default: false },
  },

  setup(props) {
    const entry = { props, isFocused: useIsFocused() }

    entries.push(entry)
    onUnmounted(() => entries.splice(entries.indexOf(entry), 1))

    return () => null
  },
})
