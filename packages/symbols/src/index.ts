// The platform's own icons, named for each: an SF Symbol on iOS, a Material Symbol on Android.
import { defineComponent, h, Platform, type PropType } from '@nativue/core'
import type { DrawnIcon } from '@nativue/core/router'
import type { MaterialSymbol } from './material-symbols'

export type { MaterialSymbol }

/** One name for both, or each platform's: `{ ios: 'house', android: 'home' }`. */
export type SystemIconName = string | { ios: string; android: MaterialSymbol }

/** As fontWeight's names; Material Symbols go from 100 to 700, so heavy and black are bold there. */
export type SystemIconWeight =
  'ultralight' | 'thin' | 'light' | 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy' | 'black'

export interface SystemIconOptions {
  /** Android: the filled form. iOS names it instead: 'heart.fill'. */
  fill?: boolean
  weight?: SystemIconWeight
}

function platformName(name: SystemIconName): string {
  return typeof name === 'string' ? name : name[Platform.OS]
}

/**
 * An icon in a screen, `size` points square. Hidden from screen readers: what it's in names it
 * (`aria-label` on a Pressable). Android draws it from a font holding every icon in debug builds and, in
 * release builds, only the icons named whole in quotes in the app's code.
 */
export const SystemIcon = defineComponent({
  name: 'SystemIcon',
  props: {
    name: { type: [String, Object] as PropType<SystemIconName>, required: true },
    size: { type: Number, default: 24 },
    /** The text's color when unset. */
    color: String,
    fill: Boolean,
    weight: { type: String as PropType<SystemIconWeight>, default: 'regular' },
  },

  setup(props) {
    return () =>
      h('SystemIcon', {
        name: platformName(props.name),
        size: props.size,
        // The renderer turns a `color` prop into native's number itself.
        color: props.color ?? null,
        fill: props.fill,
        weight: props.weight,
        style: { width: props.size, height: props.size },
        'aria-hidden': true,
      })
  },
})

/**
 * A tab bar or header icon: `tabBarIcon: systemIcon({ ios: 'house', android: 'home' })`. The options are
 * Android's: iOS's bars size and weigh their symbols themselves.
 */
export function systemIcon(
  name: SystemIconName,
  options: SystemIconOptions = {},
): string | DrawnIcon {
  if (Platform.OS === 'ios') return platformName(name)

  return {
    drawnIcon: {
      drawer: 'materialSymbol',
      name: platformName(name),
      fill: options.fill ?? false,
      weight: options.weight ?? 'regular',
    },
  }
}
