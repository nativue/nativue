# Navigation

Every `.vue` file in `src/app` is a screen, and its path is its URL. Screens open in native
navigation: UIKit's navigation and tab bars on iOS; Material 3 app bars, bottom navigation and the
system back gesture on Android.

## Routes

| File                     | URL                                                                    |
| ------------------------ | ---------------------------------------------------------------------- |
| `app/index.vue`          | `/`                                                                    |
| `app/settings.vue`       | `/settings`                                                            |
| `app/items/[id].vue`     | `/items/42`, with the param `id`                                       |
| `app/docs/[...rest].vue` | any path under `/docs`; `rest` is an array                             |
| `app/(tabs)/home.vue`    | `/home`: a folder in parentheses groups files without changing the URL |
| `app/+not-found.vue`     | shown when no route matches                                            |
| `app/_layout.vue`        | the layout of the routes in its folder (see below)                     |

Read the params in the screen:

```ts
import { useParams } from '@nativue/core/router'

const { id } = useParams<{ id: string }>()
```

Query strings are params too: `/search?q=shoes` gives `q`, and a key repeated gives an array:
`/search?tag=a&tag=b` gives `tag` as `['a', 'b']`.

## Layouts

A `_layout.vue` decides how the routes in its folder are shown: in a `<Stack>` (screens pushed on top
of each other, with a back button), in `<Tabs>` (a tab bar) or in a `<Drawer>` (a side panel). Without
one, the app's root is a `<Stack>`.

```vue
<!-- app/_layout.vue -->
<script setup lang="ts">
import { Stack } from '@nativue/core/router'
</script>

<template>
  <Stack :screen-options="{ headerLargeTitle: true }">
    <Stack.Screen name="modal" :options="{ presentation: 'modal', title: 'New post' }" />
  </Stack>
</template>
```

```vue
<!-- app/(tabs)/_layout.vue -->
<script setup lang="ts">
import { HouseIcon, SettingsIcon } from '@nativue/icons/lucide'
import { Tabs } from '@nativue/core/router'
</script>

<template>
  <Tabs :screen-options="{ tabBarActiveTintColor: '#0e9f84' }">
    <Tabs.Screen name="index" :options="{ title: 'Home', tabBarIcon: HouseIcon }" />
    <Tabs.Screen name="settings" :options="{ title: 'Settings', tabBarIcon: SettingsIcon }" />
  </Tabs>
</template>
```

Layouts nest: a folder inside a tab can have its own `_layout.vue` with a `<Stack>`, so each tab keeps
its own history.

- `<Stack>` and `<Tabs>` take `screen-options`: options for every screen in them.
- `<Stack.Screen name="…">` and `<Tabs.Screen name="…">` inside them set the options of the route
  with that name (its file name, without `.vue`). In `<Tabs>`, they also set the tabs' order.
- `<Stack.Screen :options>` inside a screen sets that screen's own options, and can change them
  later:

```vue
<!-- app/items/[id].vue -->
<template>
  <Stack.Screen :options="{ title: item.name }" />
  …
</template>
```

## Screen options

| Option                                                 | Type                                                                                        | Description                                                                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`                                                | `string`                                                                                    | the header's title, and the tab's label                                                                                                                             |
| `headerShown`                                          | `boolean`                                                                                   | `false` hides the header                                                                                                                                            |
| `header`                                               | a component                                                                                 | drawn instead of the native header, see [Your own header](#your-own-header)                                                                                         |
| `headerLargeTitle`                                     | `boolean`                                                                                   | iOS's large title, which collapses as the content scrolls                                                                                                           |
| `headerBackTitle`                                      | `string`                                                                                    | the back button's text on the next screen (iOS)                                                                                                                     |
| `headerTintColor`                                      | `string`                                                                                    | the color of the header's buttons                                                                                                                                   |
| `headerRight`, `headerLeft`                            | `HeaderItem[]`                                                                              | buttons in the header, see below                                                                                                                                    |
| `headerSearchBar`                                      | `HeaderSearchBarOptions`                                                                    | a search bar in the header, see below                                                                                                                               |
| `presentation`                                         | `'card' \| 'modal' \| 'formSheet' \| 'fullScreenModal'`                                     | how the screen opens, see below                                                                                                                                     |
| `animation`                                            | `'default' \| 'none' \| 'fade' \| 'slideFromBottom' \| 'slideFromRight' \| 'slideFromLeft'` | how the screen comes in and goes out, see below                                                                                                                     |
| `sheetDetents`                                         | `number[]`                                                                                  | a `'formSheet'`'s heights, fractions of its full height, see below                                                                                                  |
| `gestureEnabled`                                       | `boolean`                                                                                   | iOS: swiping back (from the left edge, and from anywhere on iOS 26+) and a modal's swipe down; on by default, header or not. Android's system back always goes back |
| `tabBarLabel`                                          | `string`                                                                                    | the tab's label, when it differs from `title`                                                                                                                       |
| `tabBarIcon`                                           | an icon, see below                                                                          | the tab's icon                                                                                                                                                      |
| `tabBarIconPosition`                                   | `'top' \| 'start'`                                                                          | `<TopTabs>`: the icons above the labels, or before them                                                                                                             |
| `tabBarBadge`                                          | `string \| number`                                                                          | a badge on the tab                                                                                                                                                  |
| `tabBarActiveTintColor`, `tabBarInactiveTintColor`     | `string`                                                                                    | the tab bar's colors: set them in `<Tabs :screen-options>`                                                                                                          |
| `tabBarBackgroundColor`                                | `string`                                                                                    | the tab bar's background (Android and iOS 18; iOS 26 keeps its glass bar)                                                                                           |
| `lazy`                                                 | `boolean`                                                                                   | in `<Tabs>`: builds the tab only when it's first opened                                                                                                             |
| `drawerLabel`                                          | `string`                                                                                    | the item's label in a `<Drawer>`, when it differs from `title`                                                                                                      |
| `drawerIcon`                                           | as `tabBarIcon`, or another component                                                       | the item's icon in the drawer's default content                                                                                                                     |
| `drawerPosition`                                       | `'left' \| 'right'`                                                                         | the side it slides in from; `'left'` by default                                                                                                                     |
| `drawerWidth`                                          | `number`                                                                                    | the panel's width; up to 320, leaving 56 of the screen                                                                                                              |
| `drawerSwipeEnabled`                                   | `boolean`                                                                                   | `false` turns off opening and closing it with a swipe                                                                                                               |
| `drawerActiveTintColor`, `drawerInactiveTintColor`     | `string`                                                                                    | the default content's colors                                                                                                                                        |
| `drawerActiveBackgroundColor`, `drawerBackgroundColor` | `string`                                                                                    | the open item's highlight and the panel's background                                                                                                                |
| `drawerOverlayColor`                                   | `string`                                                                                    | over the content while it's open; `'transparent'` to not dim it                                                                                                     |

An icon, in `tabBarIcon` or a header button's `icon`, is one of:

- an icon from [`@nativue/icons`](../packages/icons/README.md): `tabBarIcon: HouseIcon`;
- your own shapes, with [`@nativue/svg`](../packages/svg/README.md)'s `svgIcon`:
  `svgIcon([0, 0, 24, 24], [['path', { d: 'M3 12h18' }]])`;
- an image: `{ uri: logo }`, an imported PNG or a url;
- an SF Symbol's name, iOS only: `tabBarIcon: 'house'`;
- each platform's own icon, with [`@nativue/symbols`](../packages/symbols/README.md)'s `systemIcon`:
  `tabBarIcon: systemIcon({ ios: 'house', android: 'home' })`, an SF Symbol on iOS and a Material
  Symbol on Android.

The bar tints them with its colors: only their shape counts.

### Your own tab bar

The `#tabBar` slot of `<Tabs>` replaces the platform's bar (iOS 26's floating glass one included)
with the views you draw. The tabs stay native: each keeps its own history and stays mounted.

````vue
<script setup lang="ts">
import { useSafeAreaInsets } from 'vue'
import { Tabs } from '@nativue/core/router'
import { HouseIcon, InboxIcon } from '@nativue/icons/lucide'

### Your own header

The `header` option draws a component of yours instead of the platform's header, above the screen's
content. It gets the screen's `title`, its `options`, `canGoBack` and `back()`:

```vue
<!-- components/MyHeader.vue -->
<script setup lang="ts">
import { useSafeAreaInsets } from 'vue'
import type { HeaderProps } from '@nativue/core/router'

defineProps<HeaderProps>()
const insets = useSafeAreaInsets()
</script>

<template>
  <Tabs>
    <Tabs.Screen name="index" :options="{ title: 'Home', tabBarIcon: HouseIcon }" />
    <Tabs.Screen name="inbox" :options="{ title: 'Inbox', tabBarIcon: InboxIcon }" />

    <template #tabBar="{ tabs, select }">
      <View :style="{ flexDirection: 'row', paddingBottom: insets.bottom }">
        <Pressable
          v-for="(tab, index) in tabs"
          :key="tab.name"
          :aria-selected="tab.focused"
          :style="{ flex: 1, alignItems: 'center', paddingVertical: 10 }"
          @press="select(index)"
        >
          <component :is="tab.options.tabBarIcon" :color="tab.focused ? '#0e9f84' : '#6e6e73'" />
          <Text>{{ tab.label }}</Text>
        </Pressable>
      </View>
    </template>
  </Tabs>
</template>
````

The slot gets `tabs`, in the bar's order, each with its `name`, `label`, `options` (all of the tab's
options, `tabBarIcon` and `tabBarBadge` included) and whether it's `focused`; `activeIndex`; and
`select(index)`, which switches to a tab. On the one already open, it does what the platform's bar
does: back to its first screen, or its list scrolled to the top.
`<component :is="tab.options.tabBarIcon">` draws icon components, like `@nativue/icons`' ones; an SF
Symbol's name or an image needs its own view.
The bar sits below the screens, so it pads itself with `useSafeAreaInsets().bottom`.

A bar of its own file takes those as its props, through the `tab-bar` prop instead of the slot:

```vue
<!-- components/MyTabBar.vue -->
<script setup lang="ts">
import type { TabBarSlotProps } from '@nativue/core/router'

defineProps<TabBarSlotProps>()
</script>
```

```vue
<Tabs :tab-bar="MyTabBar">…</Tabs>
```

  <View :style="{ flexDirection: 'row', paddingTop: insets.top, paddingHorizontal: 16 }">
    <Pressable v-if="canGoBack" aria-label="Back" @press="back">…</Pressable>
    <Text role="heading">{{ title }}</Text>
  </View>
</template>
```

```vue
<Stack :screen-options="{ header: MyHeader }">…</Stack>
```

`canGoBack` says whether this stack has a screen to go back to. `back()` is `router.back()`, which
also closes a modal or leaves a nested stack: show a close button on a stack's first screen when it
opens as a modal.

Set it in `<Stack :screen-options>` for every screen, or in one screen's options. For every screen
of a stack, the `#header` slot of `<Stack>` does the same without a file of its own:

```vue
<Stack>
  <template #header="{ title, canGoBack, back }">
    <View :style="{ paddingTop: insets.top }">…</View>
  </template>
</Stack>
```

A screen's own `header` option wins over the slot. It's part of the
screen, so it slides in and out with it; the swipe back still works. `headerShown: false` hides it.
`headerLargeTitle`, `headerRight` and `headerLeft` are the native header's: draw your own from
`options`.

### Header buttons

```ts
const options = {
  headerRight: [{ title: 'Add', icon: PlusIcon, onPress: () => router.push('/new') }],
}
```

A `HeaderItem` has a `title`, an optional `icon` (shown instead of the title, which still names it
for screen readers) and `onPress`.

### Header search bar

```ts
const query = ref('')
const options = {
  headerSearchBar: {
    placeholder: 'Search items',
    onChangeText: (text: string) => (query.value = text),
  },
}
```

On iOS it's the system's search bar, under the title; it hides as the content scrolls down
(`hideWhenScrolling: false` keeps it). On Android, a search button in the header opens a search field
in its place; back closes it. `onSubmit(text)` runs on the keyboard's search key, and `onCancel()` when
the search closes (iOS's Cancel, Android's back), after `onChangeText('')`.

## Drawer

`<Drawer>` switches between its routes like `<Tabs>`, from a panel that slides in from the side. Each
item keeps its own history, as a tab does.

```vue
<!-- app/(drawer)/_layout.vue -->
<script setup lang="ts">
import { InboxIcon, SettingsIcon } from '@nativue/icons/lucide'
import { Drawer } from '@nativue/core/router'
</script>

<template>
  <Drawer :screen-options="{ drawerActiveTintColor: '#0e9f84' }">
    <Drawer.Screen name="index" :options="{ title: 'Inbox', drawerIcon: InboxIcon }" />
    <Drawer.Screen name="settings" :options="{ title: 'Settings', drawerIcon: SettingsIcon }" />
  </Drawer>
</template>
```

- It opens with a swipe from its edge, or with the menu button the first screen of each item gets on
  its side of the header (unless it has a `headerLeft`, or a `headerRight` for a drawer on the right).
  On a screen that can go back, the edge goes back instead.
- A tap on the dimmed content, a swipe, going back (Android's back, `router.back()`) or opening an
  item closes it.
- `useDrawer()` in its screens gives `open()`, `close()`, `toggle()` and `isOpen` of the nearest
  drawer. A drawer nested in another, say filters on the right inside the app's drawer on the left,
  reaches the outer one by its `id`: `<Drawer id="main">`, then `useDrawer('main')`. Its screens get
  both menu buttons, each on its drawer's side.
- Its default content lists the items, the open one highlighted, on a panel against its edge.
- The `#drawerContent` slot, or the `drawer-content` prop with a component, draws the whole panel
  instead: its background, margins, rounded corners. Inset from the edges, it floats. It gets
  `items` (`name`, `label`, `options`, `focused`), `activeIndex`, `select(index)`, which opens an
  item and closes the drawer, and `close()`. Pad it with `useSafeAreaInsets()`. Native still slides
  it in and out, `drawerWidth` wide.
- Headers work as in `<Stack>`: the `header` option, or the `#header` slot for every item's. The menu
  button is the native header's: a header of your own opens the drawer with `useDrawer().open()`.

```vue
<Drawer>
  <template #drawerContent="{ items, select }">
    <View :style="{ flex: 1, margin: 12, marginTop: insets.top + 12, borderRadius: 28, backgroundColor: '#0b1220' }">
      <Pressable v-for="(item, index) in items" :key="item.name" @press="select(index)">
        <Text :style="{ color: item.focused ? '#4af2ae' : '#f1f5f9' }">{{ item.label }}</Text>
      </Pressable>
    </View>
  </template>
</Drawer>
```

## Top tabs

Tabs across the top, their pages side by side: swipe between them, or tap a tab. Each file in the folder
is a tab, as in `<Tabs>`:

```vue
<!-- src/app/feed/_layout.vue -->
<script setup lang="ts">
import { TopTabs } from '@nativue/core/router'
</script>

<template>
  <TopTabs>
    <TopTabs.Screen name="index" :options="{ title: 'Recent' }" />
    <TopTabs.Screen name="popular" :options="{ title: 'Popular' }" />
  </TopTabs>
</template>
```

The pages have no header of their own: the screen around the top tabs has it (in a stack, show it with
`<Stack.Screen name="feed" :options="{ headerShown: true, title: 'Feed' }" />`). `router.navigate('/feed/popular')`
switches to a tab, and a list that scrolls sideways inside a page keeps its own swipe.

`tabBarIcon` takes what `<Tabs>`' does (an `@nativue/icons` icon, an image, an SF Symbol's name on iOS),
above a tab's label, or before it with `tabBarIconPosition: 'start'` (in `:screen-options`);
`tabBarActiveTintColor`, `tabBarInactiveTintColor` and `tabBarBackgroundColor` color the bar; `lazy`
mounts a page the first time it shows. To draw the bar yourself, use the `#tabBar` slot (or the `tabBar`
prop): it gets what `<Tabs>`' does, and `position`, an animated value that follows the pages as they're
swiped (1.5 is halfway from the second to the third), for an indicator:

```vue
<TopTabs>
  <template #tabBar="{ tabs, select, position }">
    <MyTopTabBar :tabs="tabs" :position="position" @select="select" />
  </template>
</TopTabs>
```

## Protected routes and redirects

Every navigator protects routes the same way: wrap their declarations in `<Stack.Protected>`,
`<Tabs.Protected>` or `<Drawer.Protected>` with a `guard`. While the guard is falsy (`false`, `null`,
`undefined`), those routes can't be opened: `router.push`, `navigate`, `replace`, a `<Link>` and deep
links do nothing. The guard can be a boolean or any value, like a session that's `null` while signed
out. Opening a route right after changing its guard, in the same function, works.

A protected layout (a folder such as `(app)`) protects every route in it, and nested `Protected`s all
have to pass. A protected screen never mounts, not even for a frame.

What else a falsy guard does depends on the navigator:

| Navigator  | While the guard is falsy                             | When it turns falsy with the route open                                                                                |
| ---------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `<Stack>`  | the route can't be opened                            | its screen leaves; if it was the first one, the stack starts again at the app's first route (or its first allowed one) |
| `<Tabs>`   | its tab isn't in the bar, the custom one included    | the first tab shown opens                                                                                              |
| `<Drawer>` | its item isn't in the panel, the custom one included | the first item shown opens                                                                                             |

A hidden tab or drawer item starts over when it shows again: the next user doesn't find the screens
the last one opened.

### A sign-in flow, in a stack

```vue
<!-- app/_layout.vue -->
<script setup lang="ts">
import { Stack } from '@nativue/core/router'
import { session } from '@/lib/session'
</script>

<template>
  <Stack>
    <Stack.Protected :guard="session">
      <Stack.Screen name="(app)" />
    </Stack.Protected>
    <Stack.Protected :guard="!session">
      <Stack.Screen name="sign-in" />
    </Stack.Protected>
  </Stack>
</template>
```

Signing in then swaps the screens: `sign-in` leaves and `(app)` opens, with no navigation code.

### A tab only some users see

```vue
<!-- app/(tabs)/_layout.vue -->
<template>
  <Tabs>
    <Tabs.Screen name="index" :options="{ title: 'Home', tabBarIcon: HouseIcon }" />
    <Tabs.Protected :guard="user?.isAdmin">
      <Tabs.Screen name="admin" :options="{ title: 'Admin', tabBarIcon: ShieldIcon }" />
    </Tabs.Protected>
  </Tabs>
</template>
```

### A drawer item for subscribers

```vue
<!-- app/(drawer)/_layout.vue -->
<template>
  <Drawer>
    <Drawer.Screen name="index" :options="{ title: 'Inbox', drawerIcon: InboxIcon }" />
    <Drawer.Protected :guard="session?.isSubscriber">
      <Drawer.Screen name="reports" :options="{ title: 'Reports', drawerIcon: ChartLineIcon }" />
    </Drawer.Protected>
  </Drawer>
</template>
```

### Redirects

`<Redirect href="/login" />` in a screen goes there in its place each time it's shown: for an old path,
or a screen that needs something first. The first screen of a stack or a tab stays under it, as nothing
can take its place.

## Unsaved changes

`usePreventRemove(isPrevented, onPrevented)` in a screen keeps it from closing while `isPrevented`
(a ref, a computed or a getter) is true. Whichever way the user or the code tries to leave, it calls
`onPrevented` instead, and the screen stays until it calls `leave()`:

- the header's back button, the swipe back and a modal's swipe down (iOS);
- Android's back, the header's back button and a sheet's drag down;
- `router.back()`, and a `navigate`, `replace` or `dismissAll()` that would take it off its stack.

```vue
<script setup lang="ts">
import { Alert, computed, ref } from 'vue'
import { usePreventRemove } from '@nativue/core/router'

const note = ref('')
const savedNote = ref('')
const hasUnsavedChanges = computed(() => note.value !== savedNote.value)

usePreventRemove(hasUnsavedChanges, ({ leave }) => {
  Alert.alert('Discard the changes?', "They aren't saved.", [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: leave },
  ])
})
</script>
```

While it's prevented, a swipe back (or a modal's swipe down) asks as soon as it starts, and the screen
stays put: a swipe can't be asked about halfway. Once saved (`isPrevented` false), leaving doesn't ask. A protected route
whose guard turns false, or a `<Redirect>`, leaves without asking.

## Navigating

From a template, with `<Link>`, which is a [`Pressable`](components/pressable.md):

```vue
<script setup lang="ts">
import { Link } from '@nativue/core/router'
</script>

<template>
  <Link :href="`/items/${item.id}`" :style="styles.row">
    <Text>{{ item.name }}</Text>
  </Link>
</template>
```

| Prop      | Description                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------- |
| `href`    | where to go: a route, or a URL with a scheme (`https:`, `mailto:`, `tel:`), which opens outside the app |
| `push`    | always opens a new screen                                                                               |
| `replace` | swaps the current screen, or goes back to the route if it's below it                                    |

Without `push` or `replace`, a `Link` navigates: it goes back to the route if it's already in the
stack, or opens it otherwise.

From code, with `router` (or `useRouter()`):

```ts
import { router } from '@nativue/core/router'

router.push('/items/42') // opens a new screen
router.navigate('/items/42') // goes back to it if it's in the stack, or opens it
router.replace('/login') // swaps the current screen (or goes back to /login if it's below)
router.back() // closes the current screen, or a modal
router.canGoBack() // whether back() has somewhere to go
router.dismissAll() // back to the first screen of the stack
router.setParams({ q: 'shoes' }) // the focused screen's query, in place; undefined removes one
```

Opening a route in another tab switches to that tab.

`setParams` changes the query of the screen in focus, which may not be the one calling it after an
`await`. A path param (`[id]`) stays: navigate to the other path instead.

### An href as an object

Every href (`router.push`, `navigate`, `replace`, `<Link>`, `<Redirect>`) is a path, or an object with
the route's file pattern and its params, which fill the pattern's segments; the others go in the query.
Values are encoded, numbers turn into text and arrays repeat their key:

```ts
router.push({ pathname: '/items/[id]', params: { id: item.id, tab: 'reviews' } }) // /items/42?tab=reviews
```

### Typed routes

`nativue dev` and `nativue build` write `src/routes.d.ts` from the files in `src/app`: commit it.
TypeScript then checks every href against your routes, and an object's params against its pattern:

```ts
router.push('/items/42') // ok
router.push('/itmes/42') // error: no such route
router.push({ pathname: '/items/[id]' }) // error: params.id is missing

const { id } = useParams<'/items/[id]'>() // id: string
```

Build an href in a variable with the `Href` type: `const href: Href = ...`. Without `src/routes.d.ts`,
hrefs are plain strings.

## Modals and sheets

A route opens as a modal with `presentation`, set in its layout:

```vue
<Stack.Screen name="new-post" :options="{ presentation: 'modal', title: 'New post' }" />
```

| `presentation`      | Opens as                                                                           |
| ------------------- | ---------------------------------------------------------------------------------- |
| `'card'`            | pushed on the stack (the default)                                                  |
| `'modal'`           | a card over the screen, with its own header; screens pushed from it open inside it |
| `'formSheet'`       | a sheet: a native sheet on iOS, a Material bottom sheet on Android                 |
| `'fullScreenModal'` | covers the whole screen                                                            |

A `'formSheet'` stops at the heights in `sheetDetents`, fractions of its full height (`[1]` by default).
It opens at the smallest, and is dragged between them; dragged below the smallest, it closes:

```vue
<Stack.Screen name="filters" :options="{ presentation: 'formSheet', sheetDetents: [0.5, 1] }" />
```

It drags from its header, and from its content too: scrolled up, a sheet that can grow grows first;
dragged down, a list scrolls back to its top first, then the sheet follows. Screens pushed from a sheet
open inside it, at its height.

With more than one height, iOS shows a grabber at its top (Android's sheets always have a handle). Both
draw it over a [custom header](#your-own-header): leave about 24 points free at its top. iOS 15 has
only two heights: any fraction under 1 stops at half the screen.

`router.back()` closes it, as does swiping it down. For a modal driven by a ref, without a route,
use [`<Modal>`](components/modal.md).

## Transitions

`animation` sets how a screen comes in and goes out, pushed or as a modal:

```vue
<Stack.Screen name="onboarding" :options="{ animation: 'fade' }" />
```

`'default'` is the platform's for its presentation: pushed screens slide in from the right, modals
from the bottom. `'none'` switches at once. On a modal, `'fade'` and `'none'` apply; the others slide up. A screen with `'fade'`, `'slideFromBottom'` or `'slideFromLeft'` doesn't swipe back on iOS: its back
button and Android's back still work.

## Focus

```ts
import { useFocusEffect, useIsFocused } from '@nativue/core/router'

// A ref: whether this screen is the one on screen.
const isFocused = useIsFocused()

// Runs whenever the screen gains focus; the returned function runs when it loses it.
useFocusEffect(() => {
  refresh()
  const timer = setInterval(refresh, 5000)

  return () => clearInterval(timer)
})
```

`usePathname()` returns the screen's path as a ref: it follows a tab opened again at another path. `useSegments()` returns the focused route's file segments, groups included, from a
page or a layout:

```ts
const segments = useSegments() // on src/app/(tabs)/items/[id].vue: ['(tabs)', 'items', '[id]']
```

## Deep links

Every app has a URL scheme, from its name: `my-app` opens links like `myapp://items/42`, which
navigate to `/items/42`. Change it with `scheme` in `nativue.config.ts`, then rebuild the app.

Try it on a simulator with `xcrun simctl openurl booted myapp://items/42`, or on an emulator with
`adb shell am start -a android.intent.action.VIEW -d myapp://items/42`.

To handle a URL yourself instead, like a login's redirect, listen with `onOpenURL`: returning true
keeps the router from navigating to it. Add it in `src/app.ts` or the root layout: the URL that
opens the app arrives as soon as it starts.

```ts
import { onOpenURL } from 'vue'

onOpenURL((url) => {
  if (!url.startsWith('myapp://oauth')) return false

  finishLogin(url)

  return true
})
```
