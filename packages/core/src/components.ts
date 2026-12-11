// Components built in JS on top of native primitives.
import {
  shallowRef,
  computed,
  defineComponent,
  h,
  mergeProps,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
  type Component,
  type PropType,
  type SetupContext,
  type SlotsType,
  type VNode,
} from '@vue/runtime-core'
import {
  Animated,
  animatedEventValues,
  isAnimatedEvent,
  reinterpolate,
  type AnimatedEvent,
  type AnimatedNode,
} from './animated'
import { rowAt, rowOffsets } from './list-window'
import type {
  FlatListMethods,
  LayoutEvent,
  ScrollEvent,
  ScrollViewMethods,
  SectionListMethods,
  Style,
} from './types'

type Listener = ((payload: unknown) => void) | undefined

const MINIMUM_PRESSED_TIME = 130 // ms
// Past any list's length: a sticky row's curve follows the list this far before clamping.
const FAR_AWAY = 1000000

// Vue's template compiler normalizes `:style`, so it can't be a function of the pressed state: the pressed
// look goes in `pressed-style`, merged over `style` while pressed. The slot also receives { pressed },
// and the class its pressed styles (Tailwind's active:). A disabled one ignores touches.
export const Pressable = defineComponent({
  name: 'Pressable',
  inheritAttrs: false,
  props: {
    style: Object as PropType<Style>,
    pressedStyle: Object as PropType<Style>,
    disabled: Boolean,
  },
  slots: Object as SlotsType<{ default: { pressed: boolean } }>,

  setup(props, { attrs, slots }) {
    const pressed = ref(false)
    let pressedAt = 0
    let releaseTimeout: ReturnType<typeof setTimeout> | undefined

    function release() {
      clearTimeout(releaseTimeout)
      pressed.value = false
    }

    // Disabled mid-press, the native view may never send the pressout.
    watch(
      () => props.disabled,
      (disabled) => {
        if (disabled) release()
      },
    )

    function handlePressIn(payload: unknown) {
      clearTimeout(releaseTimeout)
      pressedAt = Date.now()
      pressed.value = true
      ;(attrs.onPressIn as Listener)?.(payload)
    }

    // A quick tap would show the pressed style for less than a frame: keep it for a moment.
    function handlePressOut(payload: unknown) {
      const remainingTime = MINIMUM_PRESSED_TIME - (Date.now() - pressedAt)

      releaseTimeout = setTimeout(release, Math.max(0, remainingTime))
      ;(attrs.onPressOut as Listener)?.(payload)
    }

    onBeforeUnmount(() => clearTimeout(releaseTimeout))

    return () => {
      const style = pressed.value ? { ...props.style, ...props.pressedStyle } : props.style

      return h(
        'PressableView',
        {
          role: 'button',
          'aria-disabled': props.disabled || undefined,
          ...attrs,
          style,
          pressed: pressed.value,
          disabled: props.disabled || undefined, // unset, nothing to send
          onPressIn: handlePressIn,
          onPressOut: handlePressOut,
        },
        slots.default?.({ pressed: pressed.value }),
      )
    }
  },
})

const OFFSCREEN_ROWS_RENDERED = 10
// What a row not yet measured counts as, until some are: then their average.
const ESTIMATED_ROW_LENGTH = 50

// Renders only the rows near the visible area; the rest is empty padding of the same length.
// Slots: #item="{ item, index }", plus #header, #footer and #empty. Vertical by default, sideways with
// `horizontal`. With `item-height` (or `item-width` when horizontal), every row is that long; without
// it, rows size to their content and are measured as they render.
// Limitation: Rows not rendered yet count as the average measured length, so jumping far (dragging the
// scroll indicator) can shift the rows a few points once they're measured; anchor the scroll position
// to the first visible row if that shows.
// Limitation: An Animated.event `:on-scroll` replaces the window's own scroll handler, and a mapped event
// reaches JS only when a scroll starts and ends; report frames to both natively if that's needed.
// Generic: `item` in #item, and keyExtractor's, have the type of `data`'s elements.
export interface FlatListProps<Item> {
  data: Item[]
  horizontal?: boolean
  itemHeight?: number
  itemWidth?: number
  /** The row's key; its index by default. */
  keyExtractor?: (item: Item, index: number) => string | number
  /**
   * Rows that stay at the top once scrolled past (section headers), until the next one pushes them
   * up. Vertical lists only.
   */
  stickyIndices?: number[]
  style?: Style
}

type FlatListSlots<Item> = SlotsType<{
  item: { item: Item; index: number }
  header?: {}
  footer?: {}
  empty?: {}
}>

const defaultKey = (_item: unknown, index: number) => index

/** FlatList as the renderer registers it; apps get the generic type below. */
export const FlatListComponent = defineComponent(
  <Item>(
    props: FlatListProps<Item>,
    { slots, expose, attrs }: SetupContext<{}, FlatListSlots<Item>>,
  ) => {
    const keyOf = (item: Item, index: number) => (props.keyExtractor ?? defaultKey)(item, index)
    const scrollPosition = ref(0)
    const viewportLength = ref(0)
    const headerLength = ref(0)
    const measuredLengths = reactive(new Map<string | number, number>())

    // Along the scroll direction: heights for a vertical list, widths for a horizontal one.
    const fixedLength = computed(() => (props.horizontal ? props.itemWidth : props.itemHeight))
    const lengthOf = ({ width, height }: { width: number; height: number }) =>
      props.horizontal ? width : height

    const offsets = computed(() => {
      const estimatedLength = averageOf(measuredLengths.values()) ?? ESTIMATED_ROW_LENGTH
      const lengths = props.data.map(
        (item, index) =>
          fixedLength.value ?? measuredLengths.get(keyOf(item, index)) ?? estimatedLength,
      )

      return rowOffsets(lengths)
    })

    // Numbers, so scrolling within the same rows doesn't re-render.
    const start = computed(() =>
      Math.max(0, rowAt(offsets.value, scrollPosition.value) - OFFSCREEN_ROWS_RENDERED),
    )
    const end = computed(() => {
      const lastVisibleRow = rowAt(offsets.value, scrollPosition.value + viewportLength.value)

      return Math.min(props.data.length, lastVisibleRow + 1 + OFFSCREEN_ROWS_RENDERED)
    })

    // Bouncing past either edge reports offsets outside the list: clamp them, or the window (and the
    // layout) would change on every frame of the bounce.
    function handleScroll(event: ScrollEvent) {
      const offset = props.horizontal ? event.x : event.y
      const length = lengthOf(event)

      viewportLength.value = length
      scrollPosition.value = Math.min(Math.max(offset - headerLength.value, 0), maxScrollPosition())
    }

    function renderRow(item: Item, offset: number): VNode {
      const index = start.value + offset
      const key = keyOf(item, index)
      const sizing = fixedLength.value
        ? { style: props.horizontal ? { width: fixedLength.value } : { height: fixedLength.value } }
        : { onLayout: (layout: LayoutEvent) => measuredLengths.set(key, lengthOf(layout)) }

      return h('View', { key, ...sizing }, slots.item?.({ item, index }))
    }

    function renderHeader(): VNode | null {
      if (!slots.header) return null

      const onLayout = (layout: LayoutEvent) => (headerLength.value = lengthOf(layout))

      return h('View', { onLayout }, slots.header({}))
    }

    // overflow: 'scroll' tells Yoga the rows may reach past the window's box: otherwise it caps a row
    // that sizes to its content at the space the paddings leave, which is none.
    function windowStyle(): Style {
      const before = offsets.value[start.value]
      const after = offsets.value[props.data.length] - offsets.value[end.value]

      if (props.horizontal) {
        return {
          flexDirection: 'row',
          paddingLeft: before,
          paddingRight: after,
          overflow: 'scroll',
        }
      }

      return { paddingTop: before, paddingBottom: after, overflow: 'scroll' }
    }

    const scrollView = shallowRef<ScrollViewMethods | null>(null)
    const maxScrollPosition = () =>
      Math.max(0, offsets.value[props.data.length] - viewportLength.value)

    const clampedPosition = (position: number) =>
      Math.min(Math.max(position, 0), maxScrollPosition())

    // Without animating, the window moves there first, so the rows render with the scroll, not once its
    // events reach JS. Animated from far away (past a few screens), it jumps to a screen short of it and
    // animates the rest: the rows between aren't rendered.
    function approach(offset: number, animated: boolean, arrive: (animated: boolean) => void) {
      const position = offset - headerLength.value
      const distance = position - scrollPosition.value
      const viewport = viewportLength.value

      if (!animated) {
        scrollPosition.value = clampedPosition(position)
      } else if (Math.abs(distance) > viewport * 3) {
        scrollPosition.value = clampedPosition(position - Math.sign(distance) * viewport)
        scrollView.value?.scrollTo({
          [props.horizontal ? 'x' : 'y']: headerLength.value + scrollPosition.value,
          animated: false,
        })
      }

      arrive(animated)
    }

    function scrollToOffset(offset: number, animated = true) {
      approach(offset, animated, (animates) =>
        scrollView.value?.scrollTo({ [props.horizontal ? 'x' : 'y']: offset, animated: animates }),
      )
    }

    const methods: FlatListMethods = {
      scrollTo(options) {
        const offset = props.horizontal ? options.x : options.y

        if (offset === undefined) scrollView.value?.scrollTo(options)
        else scrollToOffset(offset, options.animated)
      },

      // Past the last row, to the footer.
      scrollToEnd({ animated = true } = {}) {
        approach(headerLength.value + maxScrollPosition(), animated, (animates) =>
          scrollView.value?.scrollToEnd({ animated: animates }),
        )
      },

      // Where the row is, estimated for rows not measured yet, past the header. One past the ends stops
      // at the first or the last row.
      scrollToIndex({ index, animated }) {
        const row = Math.min(Math.max(index, 0), Math.max(props.data.length - 1, 0))

        scrollToOffset(
          headerLength.value + (offsets.value[row] ?? 0) - pinnedLengthOver(row),
          animated,
        )
      },
    }

    expose(methods)

    // The sticky row that would be pinned over this row at the top, so it isn't scrolled under it.
    function pinnedLengthOver(row: number) {
      const indices = props.horizontal ? [] : (props.stickyIndices ?? [])
      const before = indices.filter((index) => index < row)
      const pinned = before[before.length - 1]

      if (pinned === undefined || indices.includes(row)) return 0

      return offsets.value[pinned + 1] - offsets.value[pinned]
    }

    // The rows with a copy over the list: the sticky ones near the screen, and the one pinned at the
    // top. All of them, not just the pinned one and the next, so a fast fling reaching rows before
    // JS hears about it still finds their copies there. The same array while they don't change, so
    // scrolling doesn't render the copies again.
    const copiedRows = computed<number[]>((previous) => {
      const indices = props.stickyIndices ?? []
      const passed = indices.filter((index) => offsets.value[index] <= scrollPosition.value)
      const pinned = passed[passed.length - 1]
      const nearby = indices.filter(
        (index) => index >= start.value && index < end.value && index !== pinned,
      )
      const rows = (pinned === undefined ? nearby : [pinned, ...nearby]).filter(
        (index) => index < props.data.length,
      )
      const unchanged =
        previous?.length === rows.length && rows.every((row, index) => previous[index] === row)

      return unchanged ? previous : rows
    })

    // The scroll offset, followed natively by the copies: moved from JS, they'd trail the list by a
    // frame or more. The app's own, when its Animated.event on @scroll maps `y`.
    let ownScrollOffset: Animated.Value | undefined
    let scrollOffset: Animated.Value | undefined
    let stickyScroll: { appHandler: unknown; event: AnimatedEvent<ScrollEvent> } | undefined
    // A few, reused as copies come and go; each one's ranges change in place as rows are measured.
    let curves: { node: AnimatedNode; ranges: string }[] = []

    function scrollEvent(appHandler: unknown): AnimatedEvent<ScrollEvent> {
      if (!stickyScroll || stickyScroll.appHandler !== appHandler) {
        stickyScroll = { appHandler, event: mappedScrollEvent(appHandler) }
      }

      return stickyScroll.event
    }

    function mappedScrollEvent(appHandler: unknown): AnimatedEvent<ScrollEvent> {
      const appValues = isAnimatedEvent(appHandler) ? animatedEventValues(appHandler) : {}
      const offset = appValues.y ?? (ownScrollOffset ??= new Animated.Value(0))

      if (offset !== scrollOffset) {
        scrollOffset = offset
        curves = []
      }

      return Animated.event<ScrollEvent>(
        { ...appValues, y: offset },
        {
          listener(event) {
            handleScroll(event)

            const appListener = isAnimatedEvent(appHandler) ? appHandler.listener : appHandler

            for (const listener of [appListener].flat()) {
              if (typeof listener === 'function') listener(event)
            }
          },
        },
      )
    }

    // Where a sticky row's copy is drawn for each scroll offset: over the row in the list until it
    // reaches the top, then pinned there until the next sticky row pushes it up.
    function stickyCurve(slot: number, row: number, paddingTop: number) {
      const next = props.stickyIndices?.find((index) => index > row)
      const top = paddingTop + headerLength.value + offsets.value[row]
      const length = offsets.value[row + 1] - offsets.value[row]
      const pushedOutAt =
        next === undefined ? undefined : paddingTop + headerLength.value + offsets.value[next]
      const inputRange = [top - FAR_AWAY, top]
      const outputRange = [FAR_AWAY, 0]

      if (pushedOutAt !== undefined && pushedOutAt > top) {
        if (pushedOutAt - length > top) {
          inputRange.push(pushedOutAt - length)
          outputRange.push(0)
        }

        inputRange.push(pushedOutAt)
        outputRange.push(Math.max(top - pushedOutAt, -length))
      }

      const ranges = `${inputRange}|${outputRange}`
      const curve = curves[slot]
      const curveRanges = { inputRange, outputRange, extrapolate: 'clamp' as const }

      if (curve?.ranges === ranges) return curve.node

      if (curve) {
        reinterpolate(curve.node, scrollOffset!, curveRanges)
        curve.ranges = ranges

        return curve.node
      }

      curves[slot] = { node: scrollOffset!.interpolate(curveRanges), ranges }

      return curves[slot].node
    }

    // Their own component: it renders again when the copied rows change, not on every scroll.
    const StickyRows = defineComponent(() => () => {
      const padding = paddingOf(props.style)

      return copiedRows.value.map((row, slot) =>
        h(
          'View',
          {
            key: row,
            'aria-hidden': true,
            style: {
              position: 'absolute',
              top: 0,
              left: padding.left,
              right: padding.right,
              transform: [{ translateY: stickyCurve(slot, row, padding.top) }],
            },
          },
          slots.item?.({ item: props.data[row], index: row }),
        ),
      )
    })

    return () => {
      const rows = props.data.slice(start.value, end.value).map(renderRow)
      // By the prop being set, not its length: the tree keeps its shape (and the ScrollView its
      // state) as rows come and go.
      const hasStickyRows = !props.horizontal && props.stickyIndices !== undefined
      // The frame takes `class`; the app's @scroll is part of the sticky rows' own.
      const scrollViewAttrs = { ...attrs }

      delete scrollViewAttrs.class
      delete scrollViewAttrs.onScroll

      const [outerStyle, paddingStyle] = splitListStyle(props.style)

      // Other attributes (refreshing, @refresh...) go to the ScrollView.
      const list = h(
        'ScrollView',
        mergeProps(hasStickyRows ? scrollViewAttrs : attrs, {
          ref: scrollView,
          style: hasStickyRows ? [{ flexGrow: 1, flexShrink: 1 }, paddingStyle] : props.style,
          horizontal: props.horizontal,
          onScroll: hasStickyRows ? scrollEvent(attrs.onScroll) : handleScroll,
        }),
        [
          renderHeader(),
          h('View', { style: windowStyle() }, rows),
          props.data.length === 0 ? slots.empty?.({}) : null,
          slots.footer?.({}),
        ],
      )

      // Clipped: a pinned row pushed up stays inside the list, not over what's above it.
      return hasStickyRows
        ? h('View', { class: attrs.class, style: [{ overflow: 'hidden' }, outerStyle] }, [
            list,
            h(StickyRows),
          ])
        : list
    }
  },
  {
    name: 'FlatList',
    inheritAttrs: false,
    // At runtime too: Boolean casting (a bare `horizontal` is true) and what isn't a prop falls through.
    props: {
      data: { type: Array as PropType<unknown[]>, required: true },
      horizontal: Boolean,
      itemHeight: Number,
      itemWidth: Number,
      keyExtractor: Function as PropType<(item: unknown, index: number) => string | number>,
      stickyIndices: Array as PropType<number[]>,
      style: Object as PropType<Style>,
    },
    slots: Object as FlatListSlots<unknown>,
  },
)

type RowSlot<Scope> = (scope: Scope) => VNode[]

// defineComponent settles Item when it's called (to unknown). Typed instead as a generic constructor,
// which templates (vue-tsc) call with the props, inferring Item from `data`.
export const FlatList = FlatListComponent as unknown as new <Item>(props: FlatListProps<Item>) => {
  $props: FlatListProps<Item>
  $slots: {
    item: RowSlot<{ item: Item; index: number }>
    header?: RowSlot<{}>
    footer?: RowSlot<{}>
    empty?: RowSlot<{}>
  }
}

export interface SectionListSection<Item> {
  data: Item[]
  /** Keeps its rows' keys when sections are added or moved; its position otherwise. */
  key?: string | number
}

// A FlatList of sections: each one's header, its items and its footer are rows of one list, windowed
// together. Headers stay at the top while their section scrolls by (`sticky-section-headers`, on by
// default). Generic: `section` in the slots has the type of `sections`' elements, `item` of their data.
/** The type of a section's items. */
type SectionItem<Section> = Section extends { data: (infer Item)[] } ? Item : never

export interface SectionListProps<Section extends SectionListSection<unknown>> {
  sections: Section[]
  keyExtractor?: (item: SectionItem<Section>, index: number) => string | number
  stickySectionHeaders?: boolean
  style?: Style
}

/** A row of the flattened list. */
type SectionRow<Item, Section> =
  | { type: 'header' | 'footer'; section: Section; sectionIndex: number }
  | { type: 'item'; item: Item; index: number; section: Section; sectionIndex: number }

/** SectionList as the renderer registers it; apps get the generic type below. */
export const SectionListComponent = defineComponent(
  (
    props: SectionListProps<SectionListSection<unknown>>,
    { slots, expose, attrs }: SetupContext,
  ) => {
    type Row = SectionRow<unknown, SectionListSection<unknown>>

    const rows = computed(() =>
      props.sections.flatMap((section, sectionIndex): Row[] => [
        ...(slots['section-header'] ? [{ type: 'header' as const, section, sectionIndex }] : []),
        ...section.data.map((item, index) => ({
          type: 'item' as const,
          item,
          index,
          section,
          sectionIndex,
        })),
        ...(slots['section-footer'] ? [{ type: 'footer' as const, section, sectionIndex }] : []),
      ]),
    )
    const stickyIndices = computed(() =>
      props.stickySectionHeaders
        ? rows.value.flatMap((row, index) => (row.type === 'header' ? [index] : []))
        : undefined,
    )

    function keyOf(row: Row) {
      const section = row.section.key ?? row.sectionIndex

      // Structured, so keys with dashes in them can't collide.
      if (row.type !== 'item') return JSON.stringify([row.type, section])

      return JSON.stringify([
        'item',
        section,
        props.keyExtractor?.(row.item, row.index) ?? row.index,
      ])
    }

    function renderRow({ item: row }: { item: Row }) {
      if (row.type !== 'item') {
        const slot = row.type === 'header' ? slots['section-header'] : slots['section-footer']

        return slot?.({ section: row.section })
      }

      return slots.item?.({ item: row.item, index: row.index, section: row.section })
    }

    const list = shallowRef<FlatListMethods | null>(null)
    const methods: SectionListMethods = {
      scrollTo: (options) => list.value?.scrollTo(options),

      scrollToEnd: (options) => list.value?.scrollToEnd(options),

      // To that item, or without one, to the section's start: its header, or its first item.
      scrollToLocation({ sectionIndex, itemIndex, animated }) {
        const index = rows.value.findIndex(
          (row) =>
            row.sectionIndex === sectionIndex &&
            (itemIndex === undefined
              ? row.type !== 'footer'
              : row.type === 'item' && row.index === itemIndex),
        )

        if (index >= 0) list.value?.scrollToIndex({ index, animated })
      },
    }

    expose(methods)

    return () =>
      h(
        // Generic: h can't infer its props.
        FlatListComponent as Component,
        mergeProps(attrs, {
          ref: list,
          data: rows.value,
          keyExtractor: keyOf,
          stickyIndices: stickyIndices.value,
          style: props.style,
        }),
        {
          item: renderRow,
          header: slots.header,
          footer: slots.footer,
          empty: slots.empty,
        },
      )
  },
  {
    name: 'SectionList',
    inheritAttrs: false,
    props: {
      sections: { type: Array as PropType<SectionListSection<unknown>[]>, required: true },
      keyExtractor: Function as PropType<(item: unknown, index: number) => string | number>,
      stickySectionHeaders: { type: Boolean, default: true },
      style: Object as PropType<Style>,
    },
  },
)

// Typed like FlatList: a generic constructor, so templates infer Section from `sections`, and the
// items' type from its data.
export const SectionList = SectionListComponent as unknown as new <
  Section extends SectionListSection<unknown>,
>(
  props: SectionListProps<Section>,
) => {
  $props: SectionListProps<Section>
  $slots: {
    item: RowSlot<{ item: SectionItem<Section>; index: number; section: Section }>
    'section-header'?: RowSlot<{ section: Section }>
    'section-footer'?: RowSlot<{ section: Section }>
    header?: RowSlot<{}>
    footer?: RowSlot<{}>
    empty?: RowSlot<{}>
  }
}

// A sticky list's padding goes to its ScrollView, so it scrolls with the rows as without sticky
// rows; the rest of its style to the frame around it, which holds the copies too.
function splitListStyle(style: Style | undefined): [Style, Style] {
  const entries = Object.entries(style ?? {})
  const isPadding = ([key]: [string, unknown]) => key.startsWith('padding')

  return [
    Object.fromEntries(entries.filter((entry) => !isPadding(entry))),
    Object.fromEntries(entries.filter(isPadding)),
  ]
}

function paddingOf(style: Style | undefined) {
  const side = (...keys: (keyof Style)[]) => {
    const value = keys.map((key) => style?.[key]).find((padding) => padding !== undefined)

    return typeof value === 'number' ? value : 0
  }

  return {
    top: side('paddingTop', 'paddingVertical', 'padding'),
    left: side('paddingLeft', 'paddingHorizontal', 'padding'),
    right: side('paddingRight', 'paddingHorizontal', 'padding'),
  }
}

function averageOf(values: Iterable<number>): number | undefined {
  let sum = 0
  let count = 0
  for (const value of values) {
    sum += value
    count++
  }

  return count === 0 ? undefined : sum / count
}

const FILL_STYLE: Style = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }

// An <Image> behind its children: it fills the box, which `style` sizes. Takes the Image's props; other
// attributes (role, aria-*, @layout...) go to the box.
export const ImageBackground = defineComponent({
  name: 'ImageBackground',
  props: {
    source: { type: [String, Object] as PropType<string | { uri: string }>, required: true },
    resizeMode: String as PropType<'cover' | 'contain' | 'stretch' | 'center'>,
    cache: String as PropType<'disk' | 'memory' | 'none'>,
    alt: String,
    style: Object as PropType<Style>,
  },
  slots: Object as SlotsType<{ default?: {} }>,

  setup(props, { slots }) {
    return () => {
      const { style, ...imageProps } = props

      return h('View', { style }, [
        h('Image', { ...imageProps, style: FILL_STYLE }),
        slots.default?.({}),
      ])
    }
  },
})

const SWIPE_ACTIONS_STYLE: Style = { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row' }
const SWIPE_LEFT_ACTIONS_STYLE: Style = { ...SWIPE_ACTIONS_STYLE, left: 0 }
const SWIPE_RIGHT_ACTIONS_STYLE: Style = { ...SWIPE_ACTIONS_STYLE, right: 0 }
const SWIPE_ROW_STYLE: Style = { flex: 1 }

// A row that slides sideways to reveal actions behind it (like Mail); the drag runs natively.
// #left-actions show when dragging right, #right-actions when dragging left.
//   <Swipeable>
//     <template #right-actions><Pressable @press="remove">...</Pressable></template>
//     row content
//   </Swipeable>
export const Swipeable = defineComponent({
  name: 'Swipeable',
  props: { style: Object as PropType<Style> },
  slots: Object as SlotsType<{ default?: {}; 'left-actions'?: {}; 'right-actions'?: {} }>,

  setup(props, { slots }) {
    return () =>
      h('SwipeableView', { style: props.style }, [
        h('View', { style: SWIPE_LEFT_ACTIONS_STYLE }, slots['left-actions']?.({})),
        h('View', { style: SWIPE_RIGHT_ACTIONS_STYLE }, slots['right-actions']?.({})),
        h('View', { style: SWIPE_ROW_STYLE }, slots.default?.({})),
      ])
  },
})
