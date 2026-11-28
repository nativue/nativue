import { computed, inject, type ComputedRef, type InjectionKey } from '@vue/runtime-core'

export const FOCUS_KEY: InjectionKey<ComputedRef<boolean>> = Symbol('focus')

const ALWAYS_FOCUSED = computed(() => true)

// Whether this screen is the one on screen: on top of its stack (or the selected tab), inside a
// focused parent. A ref.
export function useIsFocused(): ComputedRef<boolean> {
  return inject(FOCUS_KEY, ALWAYS_FOCUSED)
}
