// File-based routing: every .vue file in src/app is a route.
//   app/index.vue           -> /
//   app/items/[id].vue      -> /items/:id     (useParams().id)
//   app/[...rest].vue       -> catch-all      (params.rest is an array)
//   app/(group)/x.vue       -> /x             (groups organize files without changing the url)
//   app/_layout.vue         -> root layout: <Stack /> (the default when missing)
//   app/(tabs)/_layout.vue  -> nested layout: <Tabs />, <Drawer /> or <Stack />, for the routes in its folder
//   app/+not-found.vue      -> shown when no route matches
//
// Navigation state is a tree: every layout on screen owns a navigator (a stack
// of entries, or a set of tabs), and an entry for a nested layout owns that layout's navigator.
import {
  computed,
  defineComponent,
  h,
  inject,
  nextTick,
  onUnmounted,
  provide,
  reactive,
  shallowReactive,
  shallowRef,
  onMounted,
  toRaw,
  toValue,
  type MaybeRefOrGetter,
  unref,
  watch,
  watchEffect,
  type Component,
  type ComputedRef,
  type InjectionKey,
  type PropType,
  type SlotsType,
  type VNode,
} from '@vue/runtime-core'
import { parseColor, processColor } from './colors'
import {
  Platform,
  provideSafeAreaInsets,
  provideSafeAreaInsetsBelowHeader,
  useColorScheme,
  useSafeAreaInsets,
  useWindowDimensions,
  type EdgeInsets,
} from './appearance'
import { FOCUS_KEY, useIsFocused } from './focus'
import { Animated, type AnimatedNode } from './animated'
import type { LayoutEvent } from './types'
import { Pressable } from './components'
import { setURLNavigation } from './native-events'
import { addDevTools, isDevelopment } from './dev-tools'
import { Linking } from './linking'
import { createApp } from './renderer'

export type Params = Record<string, string | string[]>

/** The app's routes: nativue writes them to src/routes.d.ts from the files in src/app. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AppRoutes {}

/** A route's file pattern: '/items/[id]'. */
export type RoutePattern = keyof AppRoutes & string

type HasRoutes = [RoutePattern] extends [never] ? false : true

// '/items/[id]' -> `/items/${string}`
type PathOf<Pattern extends string> = Pattern extends `${infer Head}[${string}]${infer Tail}`
  ? `${Head}${string}${PathOf<Tail>}`
  : Pattern

type RouteParams<Pattern extends RoutePattern> = AppRoutes[Pattern] & Params

/** What an href's params take: a number turns into its text. */
type HrefParams = Record<string, string | number | (string | number)[]>

type ParamsTakingNumbers<RouteParams> = {
  [Name in keyof RouteParams]: RouteParams[Name] extends string[]
    ? (string | number)[]
    : string | number
}

type HrefObject<Pattern extends RoutePattern> = {
  pathname: Pattern
} & ({} extends AppRoutes[Pattern]
  ? { params?: HrefParams }
  : { params: ParamsTakingNumbers<AppRoutes[Pattern]> & HrefParams })

/**
 * A route: its path (/items/42?tab=reviews), or its file's pattern and params
 * ({ pathname: '/items/[id]', params: { id: '42', tab: 'reviews' } }). Checked against the app's routes.
 */
export type Href = HasRoutes extends true
  ? | PathOf<RoutePattern>
    | `${PathOf<RoutePattern>}?${string}`
    | { [Pattern in RoutePattern]: HrefObject<Pattern> }[RoutePattern]
  : string | { pathname: string; params?: HrefParams }

/** A URL <Link> opens outside the app. */
export type ExternalHref =
  `${'http' | 'https'}://${string}` | `${'mailto' | 'tel' | 'sms'}:${string}`

/**
 * A tab bar or header icon: an SF Symbol's name (iOS only), an image ({ uri }: an imported asset or a url),
 * or one a package draws natively, like @nativue/icons' components.
 */
export type NavigationIcon = string | { uri: string } | DrawnIcon

/** Drawn by the package that registered `drawer` natively (registry.addIconDrawer), e.g. @nativue/svg. */
export interface DrawnIcon {
  drawnIcon: { drawer: string; [data: string]: unknown }
}

// An icon shows instead of the title, which still names it for screen readers.
export interface HeaderItem {
  title?: string
  icon?: NavigationIcon
  onPress?: () => void
}

export interface HeaderSearchBarOptions {
  placeholder?: string
  /** iOS: hides as the content scrolls down; true by default. */
  hideWhenScrolling?: boolean
  onChangeText?: (text: string) => void
  /** The keyboard's search key. */
  onSubmit?: (text: string) => void
  /** Closed: iOS's Cancel, Android's back; onChangeText gets '' first. */
  onCancel?: () => void
}

export interface ScreenOptions {
  title?: string
  headerShown?: boolean
  /** A component drawn instead of the native header, above the screen's content; it gets HeaderProps. */
  header?: Component
  headerLargeTitle?: boolean
  headerBackTitle?: string
  headerTintColor?: string
  headerRight?: HeaderItem[]
  headerLeft?: HeaderItem[]
  /** In the header on iOS; behind a search button on Android. */
  headerSearchBar?: HeaderSearchBarOptions
  presentation?: 'card' | 'modal' | 'formSheet' | 'fullScreenModal'
  /** How the screen comes in and goes out. 'default': the platform's, for its presentation. */
  animation?: 'default' | 'none' | 'fade' | 'slideFromBottom' | 'slideFromRight' | 'slideFromLeft'
  /**
   * A formSheet's heights, as fractions of its full height (0.5 for half): it opens at the smallest and is
   * dragged between them. [1] by default.
   */
  sheetDetents?: number[]
  /**
   * iOS: swiping back from this screen (from the edge, and from the content on iOS 26+), and swiping its
   * modal down; true by default. Android's system back always goes back.
   */
  gestureEnabled?: boolean
  // <Tabs> only
  tabBarLabel?: string
  tabBarIcon?: NavigationIcon
  /** <TopTabs>: the icons above the labels ('top', the default) or before them ('start'). */
  tabBarIconPosition?: 'top' | 'start'
  tabBarBadge?: string | number
  tabBarActiveTintColor?: string // the whole bar's: set it in <Tabs :screen-options>
  tabBarInactiveTintColor?: string
  tabBarBackgroundColor?: string // iOS 26+ keeps its glass bar: iOS 18 and Android only
  lazy?: boolean
  // <Drawer> only; the position, width, swipe and colors are the whole drawer's: set them in
  // <Drawer :screen-options>
  drawerLabel?: string
  /** As tabBarIcon, or another component, which draws itself. */
  drawerIcon?: NavigationIcon | Component
  drawerPosition?: 'left' | 'right'
  drawerWidth?: number
  drawerSwipeEnabled?: boolean
  drawerActiveTintColor?: string
  drawerInactiveTintColor?: string
  drawerActiveBackgroundColor?: string
  drawerBackgroundColor?: string
  /** Over the content while the drawer is open; 'transparent' to not dim it. */
  drawerOverlayColor?: string
}

type Segment = { type: 'static' | 'param' | 'catchAll'; name: string }
type NavigationMode = 'push' | 'navigate' | 'replace'

interface LayoutNode {
  type: 'layout'
  directory: string
  component: Component | null
  name: string
  parent: LayoutNode | null
}

interface PageNode {
  type: 'page'
  name: string
  /** Its file under src/app, without .vue: '(tabs)/explore/[id]'. */
  path: string
  segments: Segment[]
  component: Component
  layouts: LayoutNode[]
}

type RouteNode = LayoutNode | PageNode

interface Target {
  href: string
  params: Params
}

interface Route {
  chain: RouteNode[]
  target: Target
}

interface PendingRoute extends Route {
  mode: NavigationMode
}

interface Entry {
  key: number
  node: RouteNode
  href: string
  params: Params
  pageOptions: ScreenOptions
  navigator: Navigator | null
  pendingRoutes: PendingRoute[]
  removalGuards?: RemovalGuard[]
  /** The href it opened at, which router.setParams doesn't change: navigating there finds it. */
  openedHref: string
  searchText?: string
  // The last headerSearchBar: options that drop it still clear the search they left.
  searchBar?: HeaderSearchBarOptions
}

/** usePreventRemove's: while `isPrevented()`, leaving the screen calls `onPrevented` instead. */
interface RemovalGuard {
  isPrevented: () => boolean
  onPrevented: (event: PreventedRemoveEvent) => void
}

/** What usePreventRemove's callback gets: `leave()` goes on and leaves the screen. */
export interface PreventedRemoveEvent {
  leave: () => void
}

interface Navigator {
  /** Set by its component: false for a route its <X.Protected> keeps out now. */
  isAllowed?: (node: RouteNode) => boolean
  open(chain: RouteNode[], target: Target, mode: NavigationMode): void
  back(): boolean
  canGoBack(): boolean
  dismissAll(): void
}

interface StackNavigator extends Navigator {
  entries: Entry[]
  /** Takes the entry and those above it off, asking a screen that prevents its removal first. */
  removeFrom(entry: Entry): void
  /** For a screen native already took away, or one a <Redirect> replaces: no asking. */
  forceRemove(entry: Entry): void
}

interface TabsNavigator extends Navigator {
  tabs: Entry[]
  state: { activeIndex: number }
}

interface DrawerNavigator extends TabsNavigator {
  drawer: { isOpen: boolean }
}

/** What a <Drawer>'s content (its #drawerContent slot or drawer-content prop) gets. */
export interface DrawerContentProps {
  items: { name: string; label: string; options: ScreenOptions; focused: boolean }[]
  activeIndex: number
  /** Opens the item and closes the drawer. */
  select: (index: number) => void
  close: () => void
}

interface DrawerMenus {
  readonly left?: DrawerControls
  readonly right?: DrawerControls
}

/** useDrawer(): the enclosing <Drawer>, or the one with that id. */
export interface DrawerControls {
  readonly isOpen: boolean
  open: () => void
  close: () => void
  toggle: () => void
}

/** What a custom tab bar (<Tabs>' #tabBar slot) gets: the tabs in their order, and how to switch. */
export interface TabBarSlotProps {
  tabs: { name: string; label: string; options: ScreenOptions; focused: boolean }[]
  activeIndex: number
  select: (index: number) => void
}

/** <TopTabs>' #tabBar: also the pages' position, following the swipe (1.5: halfway from the 2nd to the 3rd). */
export interface TopTabBarSlotProps extends TabBarSlotProps {
  position: AnimatedNode
}

/** What a custom header (the `header` option) gets. */
export interface HeaderProps {
  title: string
  options: ScreenOptions
  canGoBack: boolean
  back: () => void
}

interface NavigatorOptions {
  optionsByRouteName: Record<string, ScreenOptions>
  declaredNames: string[]
}

const ENTRY_KEY: InjectionKey<Entry | null> = Symbol('page entry')
const LAYOUT_ENTRY_KEY: InjectionKey<Entry> = Symbol('layout entry')
const NAVIGATOR_KEY: InjectionKey<NavigatorOptions> = Symbol('navigator options')
const DRAWER_KEY: InjectionKey<DrawerControls> = Symbol('drawer')
// A stack screen's entry and its stack, for <Redirect> to take that screen out.
const STACK_SCREEN_KEY: InjectionKey<{ entry: Entry; navigator: StackNavigator } | null> =
  Symbol('stack screen')
// The guard of the <X.Protected> around a <X.Screen> declaration.
const PROTECTED_GUARD_KEY: InjectionKey<() => boolean> = Symbol('protected guard')
// The guards of each layout's <X.Protected> declarations, by route name: one per open instance of the
// layout, which all have to pass.
const guardsByLayout = new WeakMap<RouteNode, Record<string, (() => boolean)[]>>()
const DRAWERS_BY_ID_KEY: InjectionKey<Record<string, DrawerControls>> = Symbol('drawers by id')
// The drawers whose menu buttons the first screens below get, by side: only an item's own first screen,
// not a screen pushed or presented over it.
const DRAWER_MENUS_KEY: InjectionKey<DrawerMenus | null> = Symbol('drawer menus')

// ---------- Route tree ----------

const layoutsByDirectory = new Map<string, LayoutNode>()
const pages: PageNode[] = []
let notFoundPage: PageNode | null = null

function segmentFromFileName(name: string): Segment {
  const catchAll = name.match(/^\[\.\.\.(\w+)\]$/)
  if (catchAll) return { type: 'catchAll', name: catchAll[1] }

  const param = name.match(/^\[(\w+)\]$/)
  if (param) return { type: 'param', name: param[1] }

  return { type: 'static', name }
}

function isGroup(name: string): boolean {
  return /^\(.+\)$/.test(name)
}

function relativeName(path: string, directory: string): string {
  return directory ? path.slice(directory.length + 1) : path
}

// Static segments beat params, params beat catch-alls; ties go to the longer path.
function specificity(page: PageNode): number {
  const weights = { static: 3, param: 2, catchAll: 1 }

  return page.segments.reduce((score, segment) => score * 4 + weights[segment.type], 0)
}

// Layouts from the root down to the folder of `path` (a file path without extension).
function layoutsAbove(path: string): LayoutNode[] {
  const directories = ['']
  const parts = path.split('/').slice(0, -1)

  for (const [index] of parts.entries()) directories.push(parts.slice(0, index + 1).join('/'))

  return directories
    .filter((directory) => layoutsByDirectory.has(directory))
    .map((directory) => layoutsByDirectory.get(directory)!)
}

function registerLayout(directory: string, component: Component | null) {
  layoutsByDirectory.set(directory, {
    type: 'layout',
    directory,
    component,
    name: directory,
    parent: null,
  })
}

function registerPage(path: string, component: Component): PageNode {
  const layouts = layoutsAbove(path)
  const segments = path
    .split('/')
    .filter((part) => !isGroup(part))
    .filter((part, index, parts) => !(part === 'index' && index === parts.length - 1))
    .map(segmentFromFileName)

  return {
    type: 'page',
    name: relativeName(path, layouts.at(-1)!.directory),
    path,
    segments,
    component,
    layouts,
  }
}

// '/src/app/(tabs)/index.vue' -> '(tabs)/index'
function routePathOf(filePath: string): string {
  return filePath.replace(/^.*?\/app\//, '').replace(/\.vue$/, '')
}

function buildRouteTree(routeFiles: RouteFiles) {
  const modulesByPath = new Map(
    Object.entries(routeFiles).map(([filePath, module]) => [routePathOf(filePath), module]),
  )
  const paths = [...modulesByPath.keys()]
  const componentOf = (path: string) => modulesByPath.get(path)!.default

  registerLayout('', null) // replaced by app/_layout.vue when it exists

  for (const path of paths.filter((path) => path.endsWith('_layout'))) {
    registerLayout(path.replace(/\/?_layout$/, ''), componentOf(path))
  }

  for (const layout of layoutsByDirectory.values()) {
    if (layout.directory === '') continue

    const parent = layoutsAbove(`${layout.directory}/_layout`).at(-2)!
    layout.parent = parent
    layout.name = relativeName(layout.directory, parent.directory)
  }

  for (const path of paths.filter((path) => !path.endsWith('_layout'))) {
    if (path === '+not-found') notFoundPage = registerPage(path, componentOf(path))
    else pages.push(registerPage(path, componentOf(path)))
  }

  notFoundPage ??= registerPage('+not-found', () => h('Text', null, "This screen doesn't exist."))
  pages.sort((first, second) => specificity(second) - specificity(first))
}

function matchSegments(segments: Segment[], pathParts: string[]): Params | null {
  const params: Params = {}

  for (const [index, segment] of segments.entries()) {
    if (segment.type === 'catchAll') {
      params[segment.name] = pathParts.slice(index).map(decodeURIComponentSafely)

      return pathParts.length > index ? params : null
    }

    const part = pathParts[index]
    if (part === undefined) return null

    if (segment.type === 'param') params[segment.name] = decodeURIComponentSafely(part)
    else if (segment.name !== part) return null
  }

  return segments.length === pathParts.length ? params : null
}

// Links come from other apps too: a malformed escape (%E0%A4) is kept as it is, not thrown.
function decodeURIComponentSafely(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '))
  } catch {
    return text
  }
}

function parseQuery(query = ''): Params {
  const params: Params = {}

  for (const pair of query.split('&').filter(Boolean)) {
    const separatorIndex = pair.includes('=') ? pair.indexOf('=') : pair.length // ?token=abc== keeps its ==
    const key = pair.slice(0, separatorIndex)
    const name = decodeURIComponentSafely(key)
    const value = decodeURIComponentSafely(pair.slice(separatorIndex + 1))
    const existing = params[name]

    // A key repeated is an array: ?tag=a&tag=b.
    params[name] = existing === undefined ? value : [...[existing].flat(), value]
  }

  return params
}

// The chain of nodes from the root layout to the page, plus what the page receives.
function resolveHref(href: string): Route {
  const [path, query] = href.split('?')
  const pathParts = path.split('/').filter(Boolean)

  for (const page of pages) {
    const pathParams = matchSegments(page.segments, pathParts)
    if (pathParams) {
      return {
        chain: [...page.layouts, page],
        target: { href, params: { ...parseQuery(query), ...pathParams } },
      }
    }
  }

  const page = notFoundPage!

  return { chain: [...page.layouts, page], target: { href, params: {} } }
}

function hrefOf(page: PageNode): string {
  return `/${page.segments.map((segment) => segment.name).join('/')}`
}

// Params outside the path, as a query; an array as the same key repeated.
function queryOf(params: Params, pathParamNames: Set<string>): string {
  return Object.entries(params)
    .filter(([key]) => !pathParamNames.has(key))
    .flatMap(([key, value]) => (Array.isArray(value) ? value : [value]).map((item) => [key, item]))
    .map(([key, item]) => `${encodeURIComponent(key)}=${encodeURIComponent(item)}`)
    .join('&')
}

// Routes a layout navigates between: its own pages and the layouts nested right below it.
function childNodesOf(layout: RouteNode): RouteNode[] {
  const childPages = pages.filter((page) => page.layouts.at(-1) === layout)
  const childLayouts = [...layoutsByDirectory.values()].filter((other) => other.parent === layout)
  const childNodes: RouteNode[] = [...childPages, ...childLayouts]

  return childNodes.sort((first, second) => first.name.localeCompare(second.name))
}

// Where a layout starts when opened without a destination: its index page.
function initialRouteOf(layout: LayoutNode): Route {
  const descendants = pages.filter((page) => page.layouts.includes(layout))
  const page =
    descendants.find(
      (candidate) => candidate.layouts.at(-1) === layout && candidate.name === 'index',
    ) ?? descendants[0]

  return {
    chain: [...page.layouts.slice(page.layouts.indexOf(layout) + 1), page],
    target: { href: hrefOf(page), params: {} },
  }
}

// ---------- Navigation state ----------

let nextEntryKey = 1
let rootEntry: Entry

// Shallow: the route's component must not become reactive; pageOptions is replaced as a whole.
// `pendingRoutes` are opened, in order, once a nested layout's component creates its navigator: where
// it starts, then anything opened before it mounted (a lazy tab).
function createEntry(node: RouteNode, pendingChain: RouteNode[], target: Target): Entry {
  return shallowReactive<Entry>({
    key: nextEntryKey++,
    node,
    href: target.href,
    openedHref: target.href,
    params: target.params,
    pageOptions: {},
    navigator: null,
    pendingRoutes: [{ chain: pendingChain, target, mode: 'push' }],
  })
}

function isOpenedAt(entry: Entry, href: string): boolean {
  return entry.href === href || entry.openedHref === href
}

function openBelow(entry: Entry, chain: RouteNode[], target: Target, mode: NavigationMode) {
  if (entry.navigator) entry.navigator.open(chain, target, mode)
  else entry.pendingRoutes.push({ chain, target, mode })
}

function openPendingRoutes(layoutEntry: Entry, navigator: Navigator) {
  for (const { chain, target, mode } of layoutEntry.pendingRoutes)
    navigator.open(chain, target, mode)

  layoutEntry.pendingRoutes = []
}

// The screen that prevents its removal among those leaving, the topmost first, nested navigators' included:
// a modal that's a stack whose form is on its first screen asks too.
function findPreventingGuard(entry: Entry) {
  return entry.removalGuards?.find((removalGuard) => removalGuard.isPrevented())
}

function findGuardedEntry(leavingEntries: Entry[]): Entry | undefined {
  for (const entry of [...leavingEntries].reverse()) {
    const nested = entry.navigator
    const nestedEntries =
      nested &&
      ('tabs' in nested ? (nested as TabsNavigator).tabs : (nested as StackNavigator).entries)
    const nestedGuardedEntry = nestedEntries && findGuardedEntry(nestedEntries)

    if (nestedGuardedEntry) return nestedGuardedEntry
    if (findPreventingGuard(entry)) return entry
  }

  return undefined
}

function createStackNavigator(layoutEntry: Entry): StackNavigator {
  const entries = shallowReactive<Entry[]>([])

  function removeEntries(leavingEntries: Entry[]) {
    const remainingEntries = entries.filter((entry) => !leavingEntries.includes(entry))

    entries.splice(0, entries.length, ...remainingEntries)
  }

  // Screens leave through here: a screen that prevents its removal (usePreventRemove) is asked first, and
  // its leave() goes on, once. The screens leaving are taken by identity: by the time leave() runs (after
  // an alert, a save), others may have opened or left.
  function leave(
    leavingEntries: Entry[],
    perform: () => void = () => removeEntries(leavingEntries),
  ) {
    const guardedEntry = findGuardedEntry(leavingEntries)

    if (!guardedEntry) return perform()

    let hasLeft = false

    findPreventingGuard(guardedEntry)!.onPrevented({
      leave: () => {
        if (hasLeft) return

        hasLeft = true
        perform()
      },
    })
  }

  // Back to `entry`, then on into its navigator when the route goes deeper.
  function goBackTo(entry: Entry, rest: RouteNode[], target: Target, mode: NavigationMode) {
    const leavingEntries = entries.slice(entries.indexOf(entry) + 1)

    leave(leavingEntries, () => {
      removeEntries(leavingEntries)
      if (rest.length > 0 && entries.includes(entry)) openBelow(entry, rest, target, mode)
      // Found at the href it opened at, after router.setParams: it takes the params asked for again.
      else if (entry.href !== target.href)
        Object.assign(entry, { href: target.href, params: target.params })
    })
  }

  function findOpenEntry(node: RouteNode, rest: RouteNode[], target: Target): Entry | undefined {
    return entries.findLast(
      (entry) => entry.node === node && (rest.length > 0 || isOpenedAt(entry, target.href)),
    )
  }

  const navigator: StackNavigator = {
    entries,

    // `chain` starts with the child of this stack's layout; `mode` is push, navigate or replace.
    open(chain, target, mode) {
      const [node, ...rest] = chain

      if (navigator.isAllowed?.(node) === false) return

      if (mode === 'navigate') {
        const openEntry = findOpenEntry(node, rest, target)

        if (openEntry) return goBackTo(openEntry, rest, target, mode)
      }

      const top = entries.at(-1)
      if (top && top.node === node && rest.length > 0) return openBelow(top, rest, target, mode)

      // Replacing the top screen with a route already below it goes back to that one, and replaces on in
      // the navigator below it.
      if (mode === 'replace' && top) {
        return leave([top], () => {
          removeEntries([top])

          const openEntry = findOpenEntry(node, rest, target)

          if (openEntry) goBackTo(openEntry, rest, target, mode)
          else entries.push(createEntry(node, rest, target))
        })
      }

      entries.push(createEntry(node, rest, target))
    },

    // The deepest stack goes back first, like the back button of nested navigators.
    back() {
      if (entries.at(-1)?.navigator?.back()) return true
      if (entries.length <= 1) return false

      leave([entries.at(-1)!])

      return true
    },

    canGoBack() {
      return Boolean(entries.at(-1)?.navigator?.canGoBack()) || entries.length > 1
    },

    removeFrom(entry) {
      const index = entries.indexOf(entry)

      if (index !== -1) leave(entries.slice(index))
    },

    forceRemove(entry) {
      removeEntries([entry])
    },

    dismissAll() {
      leave(entries.slice(1))
    },
  }

  openPendingRoutes(layoutEntry, navigator)

  return navigator
}

function createTabsNavigator(layoutEntry: Entry): TabsNavigator {
  const tabs = childNodesOf(layoutEntry.node).map((node) => {
    if (node.type === 'page') return createEntry(node, [], { href: hrefOf(node), params: {} })

    const { chain, target } = initialRouteOf(node)

    return createEntry(node, chain, target)
  })
  const state = shallowReactive({ activeIndex: 0 })

  const navigator: TabsNavigator = {
    tabs,
    state,

    open(chain, target, mode) {
      const [node, ...rest] = chain
      const index = tabs.findIndex((tab) => tab.node === node)
      if (index === -1 || navigator.isAllowed?.(node) === false) return

      state.activeIndex = index

      if (rest.length > 0) openBelow(tabs[index], rest, target, mode)
      else
        Object.assign(tabs[index], {
          href: target.href,
          openedHref: target.href,
          params: target.params,
        })
    },

    back() {
      return tabs[state.activeIndex].navigator?.back() ?? false
    },

    canGoBack() {
      return tabs[state.activeIndex].navigator?.canGoBack() ?? false
    },

    dismissAll() {
      tabs[state.activeIndex].navigator?.dismissAll()
    },
  }

  openPendingRoutes(layoutEntry, navigator)

  return navigator
}

// A drawer switches between its items as tabs do; open, it's what going back closes first, and opening an
// item closes it.
function createDrawerNavigator(layoutEntry: Entry): DrawerNavigator {
  const navigator = createTabsNavigator(layoutEntry)
  const drawer = shallowReactive({ isOpen: false })
  const { open, back, canGoBack } = navigator

  return Object.assign(navigator, {
    drawer,

    open(chain: RouteNode[], target: Target, mode: NavigationMode) {
      if (navigator.isAllowed?.(chain[0]) === false) return

      drawer.isOpen = false
      open(chain, target, mode)
    },

    back() {
      if (!drawer.isOpen) return back()

      drawer.isOpen = false

      return true
    },

    canGoBack: () => drawer.isOpen || canGoBack(),
  })
}

function go(href: string, mode: NavigationMode) {
  const { chain, target } = resolveHref(href)

  if (isRouteAllowed(chain)) return openBelow(rootEntry, chain.slice(1), target, mode)

  // A guard changed in this tick reaches its <X.Protected> with the next render: signing in and opening
  // the account right after works.
  // The guard's change may have removed the screen a replace was for (a sign-in screen): navigate then.
  nextTick(() => {
    if (isRouteAllowed(chain)) {
      openBelow(rootEntry, chain.slice(1), target, mode === 'replace' ? 'navigate' : mode)
    }
  })
}

// The page on screen: down the stacks' tops and the active tabs.
function focusedPageEntry(entry: Entry = rootEntry): Entry {
  const navigator = entry.navigator

  if (!navigator) return entry

  const child =
    'tabs' in navigator
      ? (navigator as TabsNavigator).tabs[(navigator as TabsNavigator).state.activeIndex]
      : (navigator as StackNavigator).entries.at(-1)

  return child ? focusedPageEntry(child) : entry
}

// Merged into the params of the page in focus (not necessarily the caller's); undefined removes one.
// Only the query changes: a path param ([id]) takes navigating to another path.
function setParams(changes: Record<string, string | string[] | undefined>) {
  const entry = focusedPageEntry()

  if (entry.node.type !== 'page') {
    if (isDevelopment) console.warn('router.setParams(): no page is in focus yet.')
    return
  }

  const pathParamNames = new Set(
    entry.node.segments
      .filter((segment) => segment.type !== 'static')
      .map((segment) => segment.name),
  )
  const params: Params = { ...entry.params }

  for (const [key, value] of Object.entries(changes)) {
    if (pathParamNames.has(key)) continue

    if (value === undefined || (Array.isArray(value) && value.length === 0)) delete params[key]
    else params[key] = value
  }

  const query = queryOf(params, pathParamNames)

  entry.params = params
  entry.href = `${entry.href.split('?')[0]}${query ? `?${query}` : ''}`
}

// A pattern's dynamic segments take their params; the other params go in the query.
function hrefString(href: Href): string {
  if (typeof href === 'string') return href

  const { pathname, params: hrefParams = {} } = href as { pathname: string; params?: HrefParams }
  const params: Params = Object.fromEntries(
    Object.entries(hrefParams).map(([name, value]) => [
      name,
      Array.isArray(value) ? value.map(String) : String(value),
    ]),
  )
  const pathParamNames = new Set<string>()
  const path = pathname
    .split('/')
    .map((part) => {
      const name = part.match(/^\[(?:\.\.\.)?(\w+)\]$/)?.[1]
      if (!name) return part

      const value = params[name] ?? ''

      if (isDevelopment && value === '') console.warn(`${pathname}: params.${name} is missing.`)
      pathParamNames.add(name)

      return (Array.isArray(value) ? value : [value]).map(encodeURIComponent).join('/')
    })
    .join('/')
  const query = queryOf(params, pathParamNames)

  return query ? `${path}?${query}` : path
}

export const router = {
  setParams,
  push: (href: Href) => go(hrefString(href), 'push'),
  replace: (href: Href) => go(hrefString(href), 'replace'),
  // Goes back to the route if it's already in a stack, otherwise pushes it.
  navigate: (href: Href) => go(hrefString(href), 'navigate'),
  back: () => Boolean(rootEntry.navigator?.back()),
  canGoBack: () => Boolean(rootEntry.navigator?.canGoBack()),
  dismissAll: () => rootEntry.navigator?.dismissAll(),
}

export function useRouter() {
  return router
}

function injectPageEntry(hookName: string): Entry {
  const entry = inject(ENTRY_KEY, null)
  if (!entry) throw new Error(`${hookName}() works in a page, not in a _layout.vue`)

  return entry
}

// The page's path params and query. Type the ones you expect: useParams<{ id: string }>(). Reactive:
// router.setParams and a tab opened again with other params (router.navigate('/search?q=shoes')) update it.
export function useParams<Route extends Params | RoutePattern = Params>(): ParamsOf<Route> &
  object {
  return paramsOf<ParamsOf<Route> & object>(injectPageEntry('useParams'))
}

/** useParams<'/items/[id]'>() or useParams<{ id: string }>(). */
type ParamsOf<Route> = Route extends RoutePattern ? RouteParams<Route> : Route

function paramsOf<RouteParams extends object>(entry: Entry): RouteParams {
  // Reads through to the entry's current params, which navigation may replace.
  return new Proxy({} as RouteParams, {
    get: (_target, key) => Reflect.get(entry.params, key),
    has: (_target, key) => Reflect.has(entry.params, key),
    ownKeys: () => Reflect.ownKeys(entry.params),
    getOwnPropertyDescriptor: (_target, key) => Reflect.getOwnPropertyDescriptor(entry.params, key),
  })
}

let hasWarnedAboutLocalSearchParams = false

/** @deprecated Renamed useParams. */
export function useLocalSearchParams<RouteParams extends Params = Params>(): RouteParams {
  if (isDevelopment && !hasWarnedAboutLocalSearchParams) {
    hasWarnedAboutLocalSearchParams = true
    console.warn('useLocalSearchParams() is now useParams(), and will be removed.')
  }

  return paramsOf<RouteParams>(injectPageEntry('useLocalSearchParams'))
}

// The page's path, which follows a tab opened again at another path.
export function usePathname(): ComputedRef<string> {
  const entry = injectPageEntry('usePathname')

  return computed(() => entry.href.split('?')[0])
}

// The focused route's file segments, groups included: ['(tabs)', 'explore', '[id]']. In a layout too.
export function useSegments(): ComputedRef<string[]> {
  return computed(() => {
    const { node } = focusedPageEntry()

    if (node.type !== 'page') return []

    const parts = node.path.split('/')

    return parts.at(-1) === 'index' ? parts.slice(0, -1) : parts
  })
}

export { useIsFocused }

// Runs `effect` whenever the screen gains focus; the function it returns runs when it loses focus
// (or unmounts), e.g. to reload data when coming back to a screen.
export function useFocusEffect(effect: () => void | (() => void)) {
  const isFocused = useIsFocused()
  let cleanup: (() => void) | null = null

  function runCleanup() {
    cleanup?.()
    cleanup = null
  }

  watch(
    isFocused,
    (focused) => {
      if (!focused) return runCleanup()

      const result = effect()
      cleanup = typeof result === 'function' ? result : null
    },
    { immediate: true },
  )
  onUnmounted(runCleanup)
}

// In a page: while `isPrevented` holds, leaving the page (going back, the header's back button, a swipe,
// Android's back, a navigation that takes it off its stack) calls `onPrevented` instead, as for unsaved
// changes. Its `leave()` goes on.
export function usePreventRemove(
  isPrevented: MaybeRefOrGetter<boolean>,
  onPrevented: (event: PreventedRemoveEvent) => void,
) {
  const entry = injectPageEntry('usePreventRemove')
  const removalGuard: RemovalGuard = {
    isPrevented: () => Boolean(toValue(isPrevented)),
    onPrevented,
  }

  entry.removalGuards = [...(entry.removalGuards ?? []), removalGuard]
  onUnmounted(() => {
    entry.removalGuards = entry.removalGuards?.filter((other) => other !== removalGuard)
  })
}

// In a <Drawer>'s screens: the nearest drawer, or the one with that id above it (<Drawer id="main">).
export function useDrawer(id?: string): DrawerControls {
  const drawer = id === undefined ? inject(DRAWER_KEY, null) : inject(DRAWERS_BY_ID_KEY, {})[id]

  if (!drawer) {
    throw new Error(
      id === undefined
        ? 'useDrawer() works in the screens of a <Drawer>'
        : `useDrawer('${id}'): no <Drawer id="${id}"> around this screen`,
    )
  }

  return drawer
}

// The first screen of a drawer item gets a menu button on the drawer's side of its header, unless it has
// buttons of its own there.
const MENU_ICON: NavigationIcon =
  Platform.OS === 'ios' ? 'line.3.horizontal' : { drawnIcon: { drawer: 'nativue', name: 'menu' } }

function withDrawerMenu(options: ScreenOptions, menus: DrawerMenus | null): ScreenOptions {
  if (!menus) return options

  const menuButton = (drawer: DrawerControls) => [
    { title: 'Menu', icon: MENU_ICON, onPress: drawer.open },
  ]
  const { left, right } = menus

  return {
    ...options,
    ...(left && !options.headerLeft && { headerLeft: menuButton(left) }),
    ...(right && !options.headerRight && { headerRight: menuButton(right) }),
  }
}

// Focus flows down the navigator tree: a screen is focused when its parent is and it's the active one.
function provideFocus(isActive: () => boolean) {
  const parentFocused = useIsFocused()
  const isFocused = computed(() => parentFocused.value && isActive())

  provide(FOCUS_KEY, isFocused)
}

// nativue://items/42 -> /items/42
function hrefFromURL(url: string): string {
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '/')
}

// ---------- Components ----------

// A modal brings its own header, and screens pushed after it open inside it.
function nativeScreenProps(entry: Entry, options: ScreenOptions, onDismissed?: () => void) {
  const headerItems = (items: HeaderItem[] = []) =>
    items.map(({ title, icon }) => ({ title, ...iconProps(icon) }))

  function pressHeaderItem({ side, index }: { side: 'left' | 'right'; index: number }) {
    const items = side === 'right' ? options.headerRight : options.headerLeft
    items?.[index]?.onPress?.()
  }

  // Natively, a cancel may or may not clear the text first: onChangeText gets each change once.
  function changeSearchText(text: string) {
    if (text === (entry.searchText ?? '')) return

    entry.searchText = text
    entry.searchBar?.onChangeText?.(text)
  }

  const searchBar = options.headerSearchBar

  if (searchBar) entry.searchBar = searchBar

  return {
    title: screenTitle(entry, options),
    // A nested layout brings its own headers; a custom header replaces the native one.
    headerShown: !options.header && isHeaderShown(entry, options),
    hasCustomHeader: Boolean(options.header) && isHeaderShown(entry, options),
    headerLargeTitle: options.headerLargeTitle ?? false,
    stackPresentation:
      !options.presentation || options.presentation === 'card' ? 'push' : options.presentation,
    headerBackTitle: options.headerBackTitle,
    sheetDetents: validSheetDetents(options.sheetDetents),
    animation: options.animation ?? 'default',
    gestureEnabled: options.gestureEnabled ?? true,
    headerTintColor: optionalColor(options.headerTintColor),
    headerRightItems: headerItems(options.headerRight),
    headerLeftItems: headerItems(options.headerLeft),
    headerSearchBar: searchBar && {
      placeholder: searchBar.placeholder,
      hideWhenScrolling: searchBar.hideWhenScrolling ?? true,
    },
    onDismissed,
    onHeaderItemPress: pressHeaderItem,
    onSearchChange: ({ text }: { text: string }) => changeSearchText(text),
    onSearchSubmit: ({ text }: { text: string }) => entry.searchBar?.onSubmit?.(text),
    onSearchCancel: () => {
      changeSearchText('')
      entry.searchBar?.onCancel?.()
    },
  }
}

function validSheetDetents(fractions: number[] = []): number[] {
  const validFractions = [...new Set(fractions.map((fraction) => Math.min(fraction, 1)))].filter(
    (fraction) => fraction > 0,
  )

  return validFractions.length > 0 ? validFractions : [1]
}

function isHeaderShown(entry: Entry, options: ScreenOptions): boolean {
  return options.headerShown ?? entry.node.type === 'page'
}

// A nested layout's name ('(tabs)') would show in the root bar while it fades out on a swipe back.
function screenTitle(entry: Entry, options: ScreenOptions): string {
  return options.title ?? (entry.node.type === 'page' ? entry.node.name : '')
}

function mergedOptions(
  entry: Entry,
  screenOptions: ScreenOptions | undefined,
  optionsByRouteName: Record<string, ScreenOptions>,
): ScreenOptions {
  return { ...screenOptions, ...optionsByRouteName[entry.node.name], ...entry.pageOptions }
}

const ENTRY_PROP = { type: Object as PropType<Entry>, required: true } as const

const PageContent = defineComponent({
  props: { entry: ENTRY_PROP },

  setup(props) {
    provide(ENTRY_KEY, props.entry)

    return () => h(props.entry.node.component!)
  },
})

const LayoutContent = defineComponent({
  props: { entry: ENTRY_PROP },

  setup(props) {
    provide(LAYOUT_ENTRY_KEY, props.entry)
    provide(ENTRY_KEY, null) // <Stack.Screen> inside a layout configures routes, not a page

    return (): VNode => h(props.entry.node.component ?? Stack)
  },
})

function screenContent(entry: Entry): VNode {
  return entry.node.type === 'page' ? h(PageContent, { entry }) : h(LayoutContent, { entry })
}

const ContentBelowHeader = defineComponent({
  props: { isBelowHeader: Boolean },

  setup(props, { slots }) {
    provideSafeAreaInsetsBelowHeader(() => props.isBelowHeader)

    return () => slots.default?.()
  },
})

// The screen's content, under its custom header when its options have one. Always in the same
// wrapper, so a header the page sets on mount, or one shown later, doesn't remount the page.
function contentWithHeader(entry: Entry, options: ScreenOptions, canGoBack: boolean): VNode {
  const header = isHeaderShown(entry, options) && options.header ? toRaw(options.header) : null
  const headerProps: HeaderProps = {
    title: screenTitle(entry, options),
    options,
    canGoBack,
    back: router.back,
  }

  // Raw: options set in a layout are reactive, and Vue warns about a proxied component.
  return h('View', { style: { flex: 1 } }, [
    header && h(header, declaredProps(header, headerProps)),
    h(ContentBelowHeader, { isBelowHeader: Boolean(header) }, () => screenContent(entry)),
  ])
}

// Only the props a header declares: the others would fall through to its native root view.
function declaredProps(component: Component, props: HeaderProps): Partial<HeaderProps> {
  const declared = 'props' in component ? component.props : undefined
  if (!declared) return props

  const names = Array.isArray(declared) ? declared : Object.keys(declared)

  return Object.fromEntries(Object.entries(props).filter(([name]) => names.includes(name)))
}

// <Stack.Screen> / <Tabs.Screen>: inside a page it sets that page's options; inside <Stack> or <Tabs>
// it configures the route `name` (and, for tabs, their order).
const NavigatorScreen = defineComponent({
  name: 'NavigatorScreen',
  props: { name: String, options: Object as PropType<ScreenOptions> },

  setup(props) {
    const entry = inject(ENTRY_KEY, null)
    const navigatorOptions = inject(NAVIGATOR_KEY)!
    const name = props.name ?? ''
    const guard = inject(PROTECTED_GUARD_KEY, null)
    const guards = guardsByLayout.get(inject(LAYOUT_ENTRY_KEY)!.node)

    if (!entry && guard && guards) {
      guards[name] = [...(guards[name] ?? []), guard]
      onUnmounted(() => (guards[name] = guards[name].filter((other) => other !== guard)))
    }

    if (!entry && !navigatorOptions.declaredNames.includes(name)) {
      navigatorOptions.declaredNames.push(name)
    }

    watchEffect(() => {
      if (entry) entry.pageOptions = props.options ?? {}
      else navigatorOptions.optionsByRouteName[name] = props.options ?? {}
    })

    return () => null
  },
})

// <Stack.Protected :guard> (and <Tabs.Protected>, <Drawer.Protected>): the screens declared in it can't
// be opened while the guard is falsy, and leave when it turns falsy. Nested ones all have to pass.
const ProtectedScreens = defineComponent({
  name: 'Protected',
  // Any value: a ref of a session, null while there's none, works as well as a boolean.
  props: { guard: { required: true } },

  setup(props, { slots }) {
    const enclosingGuard = inject(PROTECTED_GUARD_KEY, () => true)
    // A bare `guard` attribute is ''.
    const isGuardPassed = () => props.guard === '' || Boolean(unref(props.guard))

    provide(PROTECTED_GUARD_KEY, () => enclosingGuard() && isGuardPassed())

    return () => slots.default?.()
  },
})

// Whether a route its layout's <X.Protected> guards can open now. Reactive: renders and watchers that ask
// follow the guard.
function isAllowedIn(layout: RouteNode, node: RouteNode): boolean {
  return guardsByLayout.get(layout)?.[node.name]?.every((guard) => guard()) ?? true
}

// Every step of a route, checked before navigating: a route a layout protects isn't opened at all, so no
// navigator changes its history for it first.
function isRouteAllowed(chain: RouteNode[]): boolean {
  return chain.every((node, index) => index === 0 || isAllowedIn(chain[index - 1], node))
}

// A navigator's guards, registered by its <X.Protected> declarations as they're created (before its
// screens, which come after them).
function useRouteGuards(layout: RouteNode, navigator: Navigator) {
  if (!guardsByLayout.has(layout)) guardsByLayout.set(layout, reactive({}))

  const isAllowed = (node: RouteNode) => isAllowedIn(layout, node)

  navigator.isAllowed = isAllowed

  return isAllowed
}

// The route a stack starts again at when protection removes its first screen: the app's first route if it
// passes through this stack and is allowed, else its index, else its first allowed route without params.
function firstAllowedRoute(
  layout: RouteNode,
  isAllowed: (node: RouteNode) => boolean,
): Route | null {
  const home = resolveHref('/')
  const homeIndex = home.chain.indexOf(layout)
  const homeChild = homeIndex === -1 ? undefined : home.chain[homeIndex + 1]

  if (homeChild && isAllowed(homeChild)) {
    return { chain: home.chain.slice(homeIndex + 1), target: home.target }
  }

  const candidates = childNodesOf(layout).filter(
    (node) =>
      isAllowed(node) &&
      (node.type === 'layout' || node.segments.every((segment) => segment.type === 'static')),
  )
  const node =
    candidates.find((candidate) => candidate.type === 'page' && candidate.name === 'index') ??
    candidates[0]

  if (!node) return null
  if (node.type === 'page') return { chain: [node], target: { href: hrefOf(node), params: {} } }

  const { chain, target } = initialRouteOf(node)

  return { chain: [node, ...chain], target }
}

// For a stack protection empties with no route left to open: better than a blank screen.
function notFoundRoute(): Route {
  return { chain: [notFoundPage!], target: { href: '/+not-found', params: {} } }
}

// A tab or drawer item hidden by its guard starts over when shown again: the next user doesn't find the
// screens the last one opened.
function resetEntry(entry: Entry) {
  if (entry.node.type !== 'layout' || !entry.navigator) return

  const { chain, target } = initialRouteOf(entry.node)

  entry.navigator = null
  entry.pendingRoutes = [{ chain, target, mode: 'push' }]
}

function provideNavigatorOptions(): NavigatorOptions {
  const navigatorOptions = {
    optionsByRouteName: reactive<Record<string, ScreenOptions>>({}),
    declaredNames: reactive<string[]>([]),
  }
  provide(NAVIGATOR_KEY, navigatorOptions)

  return navigatorOptions
}

// Reads the options in its own render, so option changes re-render this screen only, never the
// navigator (re-rendering it re-runs its slot, whose <Stack.Screen> would write the options again).
const OPTIONS_PROPS = {
  screenOptions: Object as PropType<ScreenOptions>,
  optionsByRouteName: { type: Object as PropType<Record<string, ScreenOptions>>, required: true },
} as const

const StackScreen = defineComponent({
  props: {
    entry: ENTRY_PROP,
    navigator: { type: Object as PropType<StackNavigator>, required: true },
    ...OPTIONS_PROPS,
  },

  setup(props) {
    provideFocus(() => props.navigator.entries.at(-1) === props.entry)
    provide(STACK_SCREEN_KEY, { entry: props.entry, navigator: props.navigator })
    const onSafeAreaInsetsChange = provideSafeAreaInsets()
    const isFirstScreen = props.navigator.entries.indexOf(props.entry) === 0
    const drawerMenus = isFirstScreen ? inject(DRAWER_MENUS_KEY, null) : null

    provide(DRAWER_MENUS_KEY, drawerMenus)

    return () => {
      const { entry, navigator } = props

      // Its guard registered after the stack rendered it: gone on the stack's next render.
      if (navigator.isAllowed?.(entry.node) === false) return null

      const options = withDrawerMenu(
        mergedOptions(entry, props.screenOptions, props.optionsByRouteName),
        drawerMenus,
      )

      return h(
        'Screen',
        {
          // On iOS, a screen native reports dismissed is gone already (a swipe, the back button): JS
          // follows. On Android, native asks (back, the header's back button, a sheet's drag).
          ...nativeScreenProps(entry, options, () =>
            Platform.OS === 'ios' ? navigator.forceRemove(entry) : navigator.removeFrom(entry),
          ),
          // Native keeps the screen (no back button pop, no swipe) and asks: leaving goes through the
          // guard, from this screen up (a modal's swipe down reports its first screen).
          preventsRemove: Boolean(findGuardedEntry([entry])),
          onRemovePrevented: () => navigator.removeFrom(entry),
          onSafeAreaInsetsChange,
        },
        [contentWithHeader(entry, options, navigator.entries.indexOf(entry) > 0)],
      )
    }
  },
})

// The #header slot is the header option of every screen of a <Stack> or a <Drawer>. The options with it
// are made once, so a push doesn't hand the other screens new options and re-render them; slots aren't
// reactive, so whether there is one is checked on each render.
function useScreenOptionsWithSlotHeader(
  props: { screenOptions?: ScreenOptions },
  slots: { header?: (props: HeaderProps) => VNode[] },
) {
  const SlotHeader = (headerProps: HeaderProps) => slots.header?.(headerProps)
  const withSlotHeader = computed(() => ({ ...props.screenOptions, header: SlotHeader }))

  return () => (slots.header ? withSlotHeader.value : props.screenOptions)
}

const StackNavigatorComponent = defineComponent({
  name: 'Stack',
  props: { screenOptions: Object as PropType<ScreenOptions> },
  slots: Object as SlotsType<{
    default?: () => VNode[]
    header?: (props: HeaderProps) => VNode[]
  }>,

  setup(props, { slots }) {
    const layoutEntry = inject(LAYOUT_ENTRY_KEY)!
    const navigator = (layoutEntry.navigator ??=
      createStackNavigator(layoutEntry)) as StackNavigator
    const { optionsByRouteName } = provideNavigatorOptions()
    const screenOptions = useScreenOptionsWithSlotHeader(props, slots)
    const isAllowed = useRouteGuards(layoutEntry.node, navigator)

    // Screens whose guard turned false leave; without the first one, the stack starts again under the
    // others.
    function removeProtectedScreens() {
      const { entries } = navigator
      const allowedEntries = entries.filter((entry) => isAllowed(entry.node))

      if (allowedEntries.length === entries.length) return

      const keepsFirstScreen = allowedEntries[0] === entries[0]

      entries.splice(0, entries.length, ...allowedEntries)

      if (keepsFirstScreen) return

      const route = firstAllowedRoute(layoutEntry.node, isAllowed) ?? notFoundRoute()
      const isAlreadyOpen = allowedEntries.some(
        (entry) =>
          entry.node === route.chain[0] &&
          (route.chain.length > 1 || isOpenedAt(entry, route.target.href)),
      )

      if (!isAlreadyOpen) {
        entries.unshift(createEntry(route.chain[0], route.chain.slice(1), route.target))
      }
    }

    watch(() => navigator.entries.map((entry) => isAllowed(entry.node)), removeProtectedScreens, {
      flush: 'post',
    })

    return (): VNode => {
      const declarations = slots.default?.()

      return h('ScreenStack', { style: { flex: 1 } }, [
        declarations,
        ...navigator.entries
          .filter((entry) => isAllowed(entry.node))
          .map((entry): VNode =>
            h(StackScreen, {
              key: entry.key,
              entry,
              navigator,
              screenOptions: screenOptions(),
              optionsByRouteName,
            }),
          ),
      ])
    }
  },
})

// A page tab gets a single-screen stack, for its header; a layout tab brings its own navigator.
// Tab options: title / tabBarLabel, tabBarIcon, tabBarBadge, plus the header ones, and
// lazy: mount the tab's content only when it's first opened (faster startup, a short build on first open).
function tabContent(
  tab: Entry,
  options: ScreenOptions,
  onSafeAreaInsetsChange: (insets: EdgeInsets) => void,
) {
  if (tab.node.type !== 'page') return screenContent(tab)

  return h('ScreenStack', { style: { flex: 1 } }, [
    h('Screen', { ...nativeScreenProps(tab, options), onSafeAreaInsetsChange }, [
      contentWithHeader(tab, options, false),
    ]),
  ])
}

function optionalColor(color: string | undefined) {
  return color && processColor(color)
}

// An icon as the native side reads it: systemImage, image (a url) or drawnIcon.
function iconProps(icon: NavigationIcon | undefined) {
  if (typeof icon === 'string') return { systemImage: icon }
  if (icon && 'uri' in icon) return { image: icon.uri }

  return { drawnIcon: icon?.drawnIcon }
}

function tabLabel(tab: Entry, options: ScreenOptions): string {
  return options.tabBarLabel ?? options.title ?? tab.node.name
}

const TabScreen = defineComponent({
  props: {
    tab: ENTRY_PROP,
    navigator: { type: Object as PropType<TabsNavigator>, required: true },
    ...OPTIONS_PROPS,
  },

  setup(props) {
    const isActive = () => props.navigator.tabs[props.navigator.state.activeIndex] === props.tab
    let hasBeenActive = false // once mounted, a lazy tab stays mounted

    provideFocus(isActive)
    // The page's screen inside the tab reports them; a layout tab's own navigator provides its screens'.
    const onSafeAreaInsetsChange =
      props.tab.node.type === 'page' ? provideSafeAreaInsets() : () => {}
    const drawerMenus = inject(DRAWER_MENUS_KEY, null)

    // A tab's screens aren't in the stack around the tabs: a <Redirect> there mustn't take that out.
    provide(STACK_SCREEN_KEY, null)

    return () => {
      const { tab } = props

      // Its guard registered after the navigator rendered it: gone on the navigator's next render.
      if (props.navigator.isAllowed?.(tab.node) === false) return null

      const options = withDrawerMenu(
        mergedOptions(tab, props.screenOptions, props.optionsByRouteName),
        tab.node.type === 'page' ? drawerMenus : null,
      )
      const tabBarItem = {
        label: tabLabel(tab, options),
        ...iconProps(options.tabBarIcon),
        badge: options.tabBarBadge,
      }

      hasBeenActive ||= isActive()
      const content =
        !options.lazy || hasBeenActive ? tabContent(tab, options, onSafeAreaInsetsChange) : null

      return h('Screen', { headerShown: false, tabBarItem }, [content])
    }
  },
})

// Tabs (or drawer items) declared with <Tabs.Screen> come first, in that order; the others follow by name.
// Protected ones aren't shown, and an open one gives way to the first shown.
function useOrderedTabs(navigator: TabsNavigator, declaredNames: string[], layout: RouteNode) {
  const isAllowed = useRouteGuards(layout, navigator)
  const orderedTabs = computed(() => {
    const position = (tab: Entry) => {
      const declaredPosition = declaredNames.indexOf(tab.node.name)

      return declaredPosition === -1
        ? declaredNames.length + navigator.tabs.indexOf(tab)
        : declaredPosition
    }

    return [...navigator.tabs]
      .filter((tab) => isAllowed(tab.node))
      .sort((first, second) => position(first) - position(second))
  })

  // The bar's position of the open tab; a hidden one shows the first, until it's switched to.
  const selectedPosition = () =>
    Math.max(0, orderedTabs.value.indexOf(navigator.tabs[navigator.state.activeIndex]))

  function leaveProtectedTabs() {
    const hiddenTabs = navigator.tabs.filter((tab) => !isAllowed(tab.node))
    const activeTab = navigator.tabs[navigator.state.activeIndex]
    const firstShown = orderedTabs.value[0]

    hiddenTabs.forEach(resetEntry)
    if (activeTab && hiddenTabs.includes(activeTab) && firstShown) {
      navigator.state.activeIndex = navigator.tabs.indexOf(firstShown)
    }
  }

  watch(() => navigator.tabs.map((tab) => isAllowed(tab.node)), leaveProtectedTabs, {
    flush: 'post',
  })

  // `index` is the tab's position in the bar; one gone already (a guard just hid it) is ignored.
  function selectTabAt(index: number) {
    const tab = orderedTabs.value[index]

    if (tab) navigator.state.activeIndex = navigator.tabs.indexOf(tab)
  }

  return { orderedTabs, selectedPosition, selectTabAt }
}

// The `tabBar` prop as the #tabBar slot's render function. Made once, so the custom bar doesn't get a
// new render function, and re-render, with every render of its navigator.
function useTabBarComponentRender<SlotProps>(tabBar: () => Component | undefined) {
  return computed(() => {
    const component = tabBar()

    return component && ((barProps: SlotProps) => [h(component, barProps as object)])
  })
}

const TabsNavigatorComponent = defineComponent({
  name: 'Tabs',
  // Attributes go to the TabBar, not the View around it.
  inheritAttrs: false,
  props: {
    screenOptions: Object as PropType<ScreenOptions>,
    // The same as the #tabBar slot: a component that gets the slot's props.
    tabBar: [Object, Function] as PropType<Component>,
  },
  slots: Object as SlotsType<{
    default?: () => VNode[]
    tabBar?: (props: TabBarSlotProps) => VNode[]
  }>,

  setup(props, { attrs, slots }) {
    const layoutEntry = inject(LAYOUT_ENTRY_KEY)!
    const navigator = (layoutEntry.navigator ??= createTabsNavigator(layoutEntry)) as TabsNavigator
    const { optionsByRouteName, declaredNames } = provideNavigatorOptions()

    const { orderedTabs, selectedPosition, selectTabAt } = useOrderedTabs(
      navigator,
      declaredNames,
      layoutEntry.node,
    )

    const tabBarComponentRender = useTabBarComponentRender<TabBarSlotProps>(() => props.tabBar)

    // Tapping the active tab of a custom bar again does what the native bar does: back to the tab's first
    // screen, or its list scrolled to the top.
    const tabBarElement = shallowRef<{ id: number } | null>(null)

    function reselect() {
      if (tabBarElement.value) __native.reselectTab(tabBarElement.value.id)
    }

    // The same tree with a custom bar or without, so switching it on doesn't rebuild the tabs.
    return () => {
      const renderCustomTabBar = slots.tabBar ?? tabBarComponentRender.value
      const declarations = slots.default?.()

      return h('View', { style: { flex: 1 } }, [
        h(
          'TabBar',
          {
            style: { flex: 1 },
            selectedIndex: selectedPosition(),
            activeTintColor: optionalColor(props.screenOptions?.tabBarActiveTintColor),
            inactiveTintColor: optionalColor(props.screenOptions?.tabBarInactiveTintColor),
            barBackgroundColor: optionalColor(props.screenOptions?.tabBarBackgroundColor),
            ref: tabBarElement,
            tabBarHidden: Boolean(renderCustomTabBar),
            onTabChange: ({ index }: { index: number }) => selectTabAt(index),
            ...attrs,
          },
          [
            declarations,
            ...orderedTabs.value.map((tab) =>
              h(TabScreen, {
                key: tab.key,
                tab,
                navigator,
                screenOptions: props.screenOptions,
                optionsByRouteName,
              }),
            ),
          ],
        ),
        renderCustomTabBar &&
          h(CustomTabBar, {
            navigator,
            orderedTabs: orderedTabs.value,
            screenOptions: props.screenOptions,
            optionsByRouteName,
            render: renderCustomTabBar,
            selectTabAt,
            reselect,
          }),
      ])
    }
  },
})

// <Tabs>' #tabBar slot or tabBar prop, in place of the native bar. Its own component, so the options it reads
// re-render only the bar (see OPTIONS_PROPS).
const CustomTabBar = defineComponent({
  props: {
    navigator: { type: Object as PropType<TabsNavigator>, required: true },
    orderedTabs: { type: Array as PropType<Entry[]>, required: true },
    render: { type: Function as PropType<(props: TabBarSlotProps) => VNode[]>, required: true },
    selectTabAt: { type: Function as PropType<(index: number) => void>, required: true },
    reselect: { type: Function as PropType<() => void>, required: true },
    ...OPTIONS_PROPS,
  },

  setup(props) {
    const activeTab = () => props.navigator.tabs[props.navigator.state.activeIndex]

    function select(index: number) {
      const tab = props.orderedTabs[index]

      if (!tab) return
      if (tab === activeTab()) return props.reselect()

      props.selectTabAt(index)
    }

    return () => {
      const tabs = props.orderedTabs.map((tab) => {
        const options = mergedOptions(tab, props.screenOptions, props.optionsByRouteName)

        return {
          name: tab.node.name,
          label: tabLabel(tab, options),
          options,
          focused: tab === activeTab(),
        }
      })

      return props.render({ tabs, activeIndex: props.orderedTabs.indexOf(activeTab()), select })
    }
  },
})

// Any color the renderer takes, as rgba() at that opacity.
function withOpacity(color: string, opacity: number): string {
  const rgba = parseColor(color)
  if (rgba === null) return 'transparent'

  const [red, green, blue, alpha] = [24, 16, 8, 0].map((shift) => (rgba >>> shift) & 0xff)

  return `rgba(${red}, ${green}, ${blue}, ${(alpha / 255) * opacity})`
}

const DEFAULT_DRAWER_COLORS = {
  light: { background: '#ffffff', text: '#1c1c1e', activeTint: '#0a84ff' },
  dark: { background: '#1c1c1e', text: '#f2f2f7', activeTint: '#0a84ff' },
}

function drawerLabel(item: Entry, options: ScreenOptions): string {
  return options.drawerLabel ?? options.title ?? item.node.name
}

// What the drawer shows when its content isn't given: the items, the open one highlighted.
const DefaultDrawerContent = defineComponent({
  props: {
    items: { type: Array as PropType<DrawerContentProps['items']>, required: true },
    select: { type: Function as PropType<(index: number) => void>, required: true },
    screenOptions: Object as PropType<ScreenOptions>,
  },

  setup(props) {
    const insets = useSafeAreaInsets()
    const colorScheme = useColorScheme()

    return () => {
      const defaults = DEFAULT_DRAWER_COLORS[colorScheme.value]
      const activeTint = props.screenOptions?.drawerActiveTintColor ?? defaults.activeTint
      const inactiveTint = props.screenOptions?.drawerInactiveTintColor ?? defaults.text
      const activeBackground =
        props.screenOptions?.drawerActiveBackgroundColor ?? withOpacity(activeTint, 0.12)

      return h(
        'ScrollView',
        { style: { flex: 1 } },
        h(
          'View',
          { style: { paddingTop: insets.value.top + 12, paddingBottom: insets.value.bottom + 12 } },
          props.items.map((item, index) => {
            const color = item.focused ? activeTint : inactiveTint

            return h(
              Pressable as Component,
              {
                key: item.name,
                'aria-selected': item.focused,
                style: {
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  height: 52,
                  paddingHorizontal: 16,
                  marginHorizontal: 12,
                  borderRadius: 26,
                  backgroundColor: item.focused ? activeBackground : 'transparent',
                },
                onPress: () => props.select(index),
              },
              () => [
                optionIcon(item.options.drawerIcon, color, 22),
                h('Text', { style: { fontSize: 15, fontWeight: '600', color } }, item.label),
              ],
            )
          }),
        ),
      )
    }
  },
})

// The drawer's panel: its own component, so the options it reads re-render only the panel.
const DrawerPanel = defineComponent({
  props: {
    navigator: { type: Object as PropType<DrawerNavigator>, required: true },
    orderedTabs: { type: Array as PropType<Entry[]>, required: true },
    render: Function as PropType<(props: DrawerContentProps) => VNode[]>,
    selectAt: { type: Function as PropType<(index: number) => void>, required: true },
    ...OPTIONS_PROPS,
  },

  setup(props) {
    const activeItem = () => props.navigator.tabs[props.navigator.state.activeIndex]
    const close = () => (props.navigator.drawer.isOpen = false)

    return () => {
      const items = props.orderedTabs.map((item) => {
        const options = mergedOptions(item, props.screenOptions, props.optionsByRouteName)

        return {
          name: item.node.name,
          label: drawerLabel(item, options),
          options,
          focused: item === activeItem(),
        }
      })
      const contentProps: DrawerContentProps = {
        items,
        activeIndex: props.orderedTabs.indexOf(activeItem()),
        select: props.selectAt,
        close,
      }

      if (props.render) return props.render(contentProps)

      return h(DefaultDrawerContent, {
        items,
        select: props.selectAt,
        screenOptions: props.screenOptions,
      })
    }
  },
})

// The same object each render, so the items don't get new options and re-render.
const NO_OPTIONS: ScreenOptions = {}

// Reads whether the drawer is open in its own render, so opening it doesn't re-render the <Drawer>, its
// slot and every item: it gets them rendered already.
const DrawerHost = defineComponent({
  inheritAttrs: false,
  props: { drawer: { type: Object as PropType<{ isOpen: boolean }>, required: true } },

  setup(props, { attrs, slots }) {
    return () =>
      h(
        'DrawerLayout',
        {
          ...attrs,
          drawerOpen: props.drawer.isOpen,
          onDrawerChange: ({ open }: { open: boolean }) => (props.drawer.isOpen = open),
        },
        slots.default?.(),
      )
  },
})

// <Drawer>: its items are screens like tabs, switched from a panel that slides in from the side. The
// content stays in a native tab view with its bar hidden, so each item keeps its own history. With an id,
// useDrawer(id) reaches it from screens of drawers nested in it.
const DrawerNavigatorComponent = defineComponent({
  name: 'Drawer',
  // Attributes go to the drawer's native view.
  inheritAttrs: false,
  props: {
    id: String,
    screenOptions: Object as PropType<ScreenOptions>,
    // The same as the #drawerContent slot: a component that gets the slot's props.
    drawerContent: [Object, Function] as PropType<Component>,
  },
  slots: Object as SlotsType<{
    default?: () => VNode[]
    drawerContent?: (props: DrawerContentProps) => VNode[]
    header?: (props: HeaderProps) => VNode[]
  }>,

  setup(props, { attrs, slots }) {
    const layoutEntry = inject(LAYOUT_ENTRY_KEY)!
    // A layout hot reloaded from <Tabs> to <Drawer> had a navigator without a drawer.
    const navigator =
      layoutEntry.navigator && 'drawer' in layoutEntry.navigator
        ? (layoutEntry.navigator as DrawerNavigator)
        : (layoutEntry.navigator = createDrawerNavigator(layoutEntry))
    const { optionsByRouteName, declaredNames } = provideNavigatorOptions()
    const { orderedTabs, selectedPosition, selectTabAt } = useOrderedTabs(
      navigator,
      declaredNames,
      layoutEntry.node,
    )
    const windowSize = useWindowDimensions()
    const colorScheme = useColorScheme()
    const screenOptions = useScreenOptionsWithSlotHeader(props, slots)
    const side = () => (screenOptions()?.drawerPosition === 'right' ? 'right' : 'left')
    const { drawer } = navigator

    const controls: DrawerControls = {
      get isOpen() {
        return drawer.isOpen
      },
      open: () => (drawer.isOpen = true),
      close: () => (drawer.isOpen = false),
      toggle: () => (drawer.isOpen = !drawer.isOpen),
    }
    const drawersById = inject(DRAWERS_BY_ID_KEY, {})
    const enclosingMenus = inject(DRAWER_MENUS_KEY, null)

    provide(DRAWER_KEY, controls)
    provide(DRAWERS_BY_ID_KEY, props.id ? { ...drawersById, [props.id]: controls } : drawersById)
    // A drawer nested in another on the other side: its screens get both menu buttons.
    provide(DRAWER_MENUS_KEY, {
      get left() {
        return side() === 'left' ? controls : enclosingMenus?.left
      },
      get right() {
        return side() === 'right' ? controls : enclosingMenus?.right
      },
    })

    // `index` is the item's position in the drawer.
    function selectAt(index: number) {
      const item = orderedTabs.value[index]

      if (!item) return

      navigator.state.activeIndex = navigator.tabs.indexOf(item)
      drawer.isOpen = false
    }

    // Made once, so the panel doesn't get a new render function, and re-render, with every <Drawer>'s.
    const drawerContentComponentRender = computed(() => {
      const component = props.drawerContent

      return component && ((contentProps: DrawerContentProps) => [h(component, contentProps)])
    })

    return () => {
      const declarations = slots.default?.()

      const options = screenOptions() ?? NO_OPTIONS
      const renderContent = slots.drawerContent ?? drawerContentComponentRender.value
      const width = options.drawerWidth ?? Math.min(320, windowSize.value.width - 56)
      const background =
        options.drawerBackgroundColor ?? DEFAULT_DRAWER_COLORS[colorScheme.value].background
      const children = [
        h(
          'TabBar',
          {
            style: { flex: 1 },
            selectedIndex: selectedPosition(),
            tabBarHidden: true,
          },
          [
            declarations,
            ...orderedTabs.value.map((tab) =>
              h(TabScreen, {
                key: tab.key,
                tab,
                navigator,
                screenOptions: options,
                optionsByRouteName,
              }),
            ),
          ],
        ),
        // The scrim: native fades it with the panel.
        h('View', {
          style: {
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: options.drawerOverlayColor ?? '#00000066',
          },
        }),
        h(
          'View',
          {
            style: {
              position: 'absolute',
              top: 0,
              bottom: 0,
              [side()]: 0,
              width,
              // Your own content draws the whole panel: its background, margins or rounded corners.
              backgroundColor: renderContent ? 'transparent' : background,
            },
          },
          [
            h(DrawerPanel, {
              navigator,
              orderedTabs: orderedTabs.value,
              render: renderContent,
              selectAt,
              screenOptions: options,
              optionsByRouteName,
            }),
          ],
        ),
      ]

      return h(
        DrawerHost,
        {
          drawer,
          style: { flex: 1 },
          drawerPosition: side(),
          drawerSwipeEnabled: options.drawerSwipeEnabled ?? true,
          ...attrs,
        },
        () => children,
      )
    }
  },
})

// A <TopTabs> page: no header of its own (the screen around the top tabs has the header).
const TopTabScreen = defineComponent({
  props: {
    tab: ENTRY_PROP,
    navigator: { type: Object as PropType<TabsNavigator>, required: true },
    ...OPTIONS_PROPS,
  },

  setup(props) {
    const isActive = () => props.navigator.tabs[props.navigator.state.activeIndex] === props.tab
    let hasBeenActive = false // once mounted, a lazy page stays mounted

    provideFocus(isActive)
    const onSafeAreaInsetsChange =
      props.tab.node.type === 'page' ? provideSafeAreaInsets() : () => {}

    provide(STACK_SCREEN_KEY, null)

    return () => {
      if (props.navigator.isAllowed?.(props.tab.node) === false) return null

      const options = mergedOptions(props.tab, props.screenOptions, props.optionsByRouteName)

      hasBeenActive ||= isActive()

      return h('Screen', { headerShown: false, onSafeAreaInsetsChange }, [
        !options.lazy || hasBeenActive ? screenContent(props.tab) : null,
      ])
    }
  },
})

// An icon option in a bar drawn in Vue, as the native bars draw it: an SF Symbol's name (iOS), an image,
// or an @nativue/icons icon. Another component draws itself.
function optionIcon(icon: NavigationIcon | Component | undefined, color: string, size: number) {
  if (!icon) return null
  // An image keeps its own colors.
  if (typeof icon === 'object' && 'uri' in icon) {
    return h('Image', { source: icon, style: { width: size, height: size } })
  }

  const nativeIcon = iconProps(icon as NavigationIcon)

  if (nativeIcon.systemImage || nativeIcon.image || nativeIcon.drawnIcon) {
    return h('NavigationIcon', {
      navigationIcon: nativeIcon,
      iconSize: size,
      iconTint: processColor(color),
      style: { width: size, height: size },
    })
  }

  // Raw: options set in a layout are reactive, and Vue warns about a proxied component.
  return h(toRaw(icon) as Component, { color, size })
}

const DEFAULT_TOP_TAB_COLORS = {
  light: { background: '#ffffff', active: '#0a84ff', inactive: '#6b6b70', separator: '#e5e5ea' },
  dark: { background: '#1c1c1e', active: '#0a84ff', inactive: '#a1a1a6', separator: '#38383a' },
}

// The tabs in a row, the active one's label in the active color, and an indicator under it that follows
// the pages as they're swiped.
const DefaultTopTabBar = defineComponent({
  props: {
    tabs: { type: Array as PropType<TopTabBarSlotProps['tabs']>, required: true },
    select: { type: Function as PropType<(index: number) => void>, required: true },
    position: { type: Object as PropType<AnimatedNode>, required: true },
    screenOptions: Object as PropType<ScreenOptions>,
  },

  setup(props) {
    const colorScheme = useColorScheme()
    // Without a header above (a layout tab of <Tabs>), it starts below the status bar.
    const insets = useSafeAreaInsets()
    const width = shallowRef(0)
    const tabWidth = computed(() => width.value / Math.max(props.tabs.length, 1))
    // A native node each: one per width the bar takes (a rotation goes back and forth), not per layout.
    const offsetsByTabWidth = new Map<number, AnimatedNode>()
    const indicatorOffset = computed(() => {
      const offset =
        offsetsByTabWidth.get(tabWidth.value) ??
        props.position.interpolate({ inputRange: [0, 1], outputRange: [0, tabWidth.value] })

      offsetsByTabWidth.set(tabWidth.value, offset)

      return offset
    })

    return () => {
      const defaults = DEFAULT_TOP_TAB_COLORS[colorScheme.value]
      const iconsOnTop = props.screenOptions?.tabBarIconPosition !== 'start'
      const hasIconsOnTop = iconsOnTop && props.tabs.some((tab) => tab.options.tabBarIcon)
      const activeTint = props.screenOptions?.tabBarActiveTintColor ?? defaults.active
      const inactiveTint = props.screenOptions?.tabBarInactiveTintColor ?? defaults.inactive

      return h(
        'View',
        {
          role: 'tablist',
          style: {
            flexDirection: 'row',
            height: insets.value.top + (hasIconsOnTop ? 64 : 48),
            paddingTop: insets.value.top,
            backgroundColor: props.screenOptions?.tabBarBackgroundColor ?? defaults.background,
            borderBottomWidth: 1,
            borderColor: defaults.separator,
          },
          onLayout: (layout: LayoutEvent) => (width.value = layout.width),
        },
        [
          ...props.tabs.map((tab, index) =>
            h(
              Pressable as Component,
              {
                key: tab.name,
                role: 'tab',
                'aria-selected': tab.focused,
                style: {
                  flex: 1,
                  flexDirection: iconsOnTop ? 'column' : 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: iconsOnTop ? 4 : 8,
                },
                onPress: () => props.select(index),
              },
              () => {
                const color = tab.focused ? activeTint : inactiveTint

                return [
                  optionIcon(tab.options.tabBarIcon, color, 22),
                  h('Text', { style: { fontSize: 15, fontWeight: '600', color } }, tab.label),
                ]
              },
            ),
          ),
          h('View', {
            style: {
              position: 'absolute',
              left: 0,
              bottom: 0,
              width: tabWidth.value,
              height: 3,
              borderTopLeftRadius: 3,
              borderTopRightRadius: 3,
              backgroundColor: activeTint,
              transform: [{ translateX: indicatorOffset.value }],
            },
          }),
        ],
      )
    }
  },
})

// Tabs across the top, their pages side by side: swiped between, or switched with a tap. Each file in
// the folder is a tab, as in <Tabs>; the screen around it has the header.
const TopTabsNavigatorComponent = defineComponent({
  name: 'TopTabs',
  // Attributes go to the Pager.
  inheritAttrs: false,
  props: {
    screenOptions: Object as PropType<ScreenOptions>,
    // The same as the #tabBar slot: a component that gets the slot's props.
    tabBar: [Object, Function] as PropType<Component>,
  },
  slots: Object as SlotsType<{
    default?: () => VNode[]
    tabBar?: (props: TopTabBarSlotProps) => VNode[]
  }>,

  setup(props, { attrs, slots }) {
    const layoutEntry = inject(LAYOUT_ENTRY_KEY)!
    const navigator = (layoutEntry.navigator ??= createTabsNavigator(layoutEntry)) as TabsNavigator
    const { optionsByRouteName, declaredNames } = provideNavigatorOptions()
    const { orderedTabs, selectedPosition, selectTabAt } = useOrderedTabs(
      navigator,
      declaredNames,
      layoutEntry.node,
    )
    const position = new Animated.Value(selectedPosition())
    // Mapped natively: the indicator follows the swipe without JS.
    const onPagescroll = Animated.event<{ position: number }>({ position })

    const tabBarComponentRender = useTabBarComponentRender<TopTabBarSlotProps>(() => props.tabBar)

    function renderDefaultTabBar(barProps: TopTabBarSlotProps) {
      return [h(DefaultTopTabBar, { ...barProps, screenOptions: props.screenOptions })]
    }

    // One function, so the bar doesn't get a new one, and re-render, with every <TopTabs>' render; it reads
    // the slot each time it's called.
    function renderBar(barProps: TabBarSlotProps) {
      const renderTabBar = slots.tabBar ?? tabBarComponentRender.value ?? renderDefaultTabBar

      return renderTabBar({ ...barProps, position })
    }

    return () => {
      return h('View', { style: { flex: 1 } }, [
        h(CustomTabBar, {
          navigator,
          orderedTabs: orderedTabs.value,
          screenOptions: props.screenOptions,
          optionsByRouteName,
          render: renderBar,
          selectTabAt,
          reselect: () => {},
        }),
        h(
          'Pager',
          {
            // First: the navigator's own handlers can't be replaced.
            ...attrs,
            style: { flex: 1 },
            selectedIndex: selectedPosition(),
            onPageselect: ({ index }: { index: number }) => selectTabAt(index),
            onPagescroll,
          },
          [
            slots.default?.(),
            ...orderedTabs.value.map((tab) =>
              h(TopTabScreen, {
                key: tab.key,
                tab,
                navigator,
                screenOptions: props.screenOptions,
                optionsByRouteName,
              }),
            ),
          ],
        ),
      ])
    }
  },
})

// <Redirect href="/login" />: goes there in place of the screen it's in, each time that screen shows (a
// tab mounted in the background doesn't). The first screen of a stack or a tab stays under it: there's
// nothing to put in its place.
export const Redirect = defineComponent({
  name: 'Redirect',
  props: { href: { type: [String, Object] as PropType<Href>, required: true } },

  setup(props) {
    const isFocused = useIsFocused()
    const stackScreen = inject(STACK_SCREEN_KEY, null)

    function redirect() {
      const isAboveAnother =
        stackScreen && stackScreen.navigator.entries.indexOf(stackScreen.entry) > 0

      if (isAboveAnother) stackScreen.navigator.forceRemove(stackScreen.entry)
      router.navigate(props.href)
    }

    onMounted(() => watch(isFocused, (focused) => focused && redirect(), { immediate: true }))

    return () => null
  },
})

export const Stack = Object.assign(StackNavigatorComponent, {
  Screen: NavigatorScreen,
  Protected: ProtectedScreens,
})
export const Tabs = Object.assign(TabsNavigatorComponent, {
  Screen: NavigatorScreen,
  Protected: ProtectedScreens,
})
export const Drawer = Object.assign(DrawerNavigatorComponent, {
  Screen: NavigatorScreen,
  Protected: ProtectedScreens,
})
export const TopTabs = Object.assign(TopTabsNavigatorComponent, {
  Screen: NavigatorScreen,
  Protected: ProtectedScreens,
})

// Navigates by default (back to the route if it's in a stack); `push` always adds
// a screen, `replace` swaps the current one (or goes back to the route if it's below it).
// A URL with a scheme (https:, mailto:, tel:) opens in the app that handles it.
function isExternal(href: Href | ExternalHref): href is ExternalHref {
  return typeof href === 'string' && /^[a-z][a-z0-9+.-]*:/i.test(href)
}

export const Link = defineComponent({
  name: 'Link',
  props: {
    href: { type: [String, Object] as PropType<Href | ExternalHref>, required: true },
    push: Boolean,
    replace: Boolean,
  },

  setup(props, { attrs, slots }) {
    function navigate() {
      // No app for it (a tel: link on an iPad): nothing opens, as on the web.
      if (isExternal(props.href)) {
        return Linking.openURL(props.href).catch((error: Error) => console.warn(error.message))
      }

      if (props.replace) router.replace(props.href)
      else if (props.push) router.push(props.href)
      else router.navigate(props.href)
    }

    return () => h(Pressable as Component, { ...attrs, onPress: navigate }, slots)
  },
})

type RouteFiles = Record<string, { default: Component }>
type OpenedRoute = [href: string, mode: NavigationMode]

// The routes to open again for the same screens: each stack's screens above its first, and the active
// tab. The tabs in the background start over.
function openedRoutes(entry: Entry): OpenedRoute[] {
  const navigator = entry.navigator
  if (!navigator) return []

  if ('tabs' in navigator) {
    const { tabs, state } = navigator as TabsNavigator
    const activeTab = tabs[state.activeIndex]

    return [[activeTab.href, 'navigate'], ...openedRoutes(activeTab)]
  }

  return (navigator as StackNavigator).entries.flatMap((child, index): OpenedRoute[] => [
    ...(index > 0 ? [[child.href, 'push'] as OpenedRoute] : []),
    ...openedRoutes(child),
  ])
}

function reopenSavedNavigation() {
  const savedRoutes = __native.savedNavigation()
  if (savedRoutes)
    for (const [href, mode] of JSON.parse(savedRoutes) as OpenedRoute[]) go(href, mode)
}

// Only after the mount, so a reload at launch still reopens the URL that opened the app.
function saveNavigation() {
  watchEffect(() => __native.saveNavigation(JSON.stringify(openedRoutes(rootEntry))))
}

// routeFiles: import.meta.glob('/src/app/**/*.vue', { eager: true }), see entry.ts
export function createRouterApp(routeFiles: RouteFiles) {
  buildRouteTree(routeFiles)

  const { chain, target } = resolveHref('/')
  rootEntry = createEntry(layoutsByDirectory.get('')!, chain.slice(1), target)
  if (globalThis.__NATIVUE_HOT__) reopenSavedNavigation()
  if (isDevelopment) addDevTools({ navigate: router.navigate })

  const app = createApp(defineComponent(() => () => h(LayoutContent, { entry: rootEntry })))
  const mount = app.mount

  return Object.assign(app, {
    mount: () => {
      const instance = mount()

      setURLNavigation((url) => go(hrefFromURL(url), 'navigate'))
      if (globalThis.__NATIVUE_HOT__) saveNavigation()

      return instance
    },
  })
}
