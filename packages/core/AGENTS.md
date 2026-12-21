# nativue: guide for coding agents

This app is built with nativue: Vue 3 single-file components rendered as real native views on iOS and
Android. It is not a web app. There is no DOM, no browser and no CSS, so web habits produce code that
doesn't work. Full docs: https://github.com/nativue/nativue/tree/main/docs

## What doesn't exist

- HTML elements (`<div>`, `<span>`, `<p>`, `<img>`, `<button>`, `<input>`, `<ul>`...): use the
  components below.
- CSS: `<style>` blocks, class names from a stylesheet, `px`/`rem`/`em` units, `:hover`, media queries.
  A `.vue` file's `<style>` block is left out of the build.
- Browser globals: `window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `alert`.
  Use `AsyncStorage` for storage.
- Vue Router and `main.ts`: routing is file-based (below), and nativue creates the app.

## Components

Global, with no import: `View`, `Text`, `Image`, `ImageBackground`, `Pressable`, `Button`, `TextInput`,
`Switch`, `ScrollView`, `FlatList`, `SectionList`, `Swipeable`, `Modal`, `ActivityIndicator`, `SafeAreaView`,
`KeyboardAvoidingView`, `StatusBar`.

- Charts and drawings: `<svg>` as on the web, with `@nativue/svg` installed (`@nativue/icons` brings
  it): shapes, `text`/`tspan`/`textPath`, gradients and `pattern`s in `defs` (`fill="url(#id)"`),
  `clipPath`, `mask`, `use`/`symbol`, `marker`, `image`, drop shadows and blur filters, and `@press`
  on an element. Also as components to import: `import { Svg, Path, Text as SvgText } from
'@nativue/svg'` (rename `Text` and `Image`, which are nativue's). Without the package, `<svg>`
  shows nothing. An imported `.svg` file is a component (`import Logo from '@/assets/logo.svg'`, with
  `/// <reference types="@nativue/svg/client" />` in `src/env.d.ts`), and a `<style>` inside an `<svg>`
  styles its elements by tag, class and id.

- `<SafeAreaView>` pads every edge by the system bars and notch; `:edges="['top']"` pads only those,
  so a tab's list can run under the tab bar.
- Text must be inside a `<Text>`, never directly in a `<View>`.
- Taps: `<Pressable @press="save">` (also `@long-press`, and `v-slot="{ pressed }"`), or
  `<Button title="Save" @press="save" />`. There is no `@click`.
- Inputs: `<TextInput v-model="name" placeholder="Name" @submit-editing="save" />`. Its placeholder's
  color takes the `placeholder-text-color` prop (`placeholder-text-color="#8a8f98"`), not a `style`.
  Forms: set `auto-complete` (`email`, `current-password`, `new-password`...) and
  `return-key-type="next"`, whose `@submit-editing` focuses the next field through its ref
  (`useTemplateRef<TextInputMethods>('password')`, then `password.value?.focus()`); the ref's `clear()`
  empties the field and its v-model, e.g. after sending a message.
- Images: `import logo from '@/assets/logo.png'` then `<Image :source="logo" />`; remote ones as
  `:source="{ uri: url }"`. A remote image has no size until it loads: give it a width and height
  where the layout shouldn't jump, like a list's rows.
- Long lists: `<FlatList :data="items" :key-extractor="(item) => item.id">` with a
  `<template #item="{ item }">` slot, not `v-for` in a `ScrollView`.
  A ref (`ScrollViewMethods`) scrolls from code: `scrollTo({ y: 0 })`, `scrollToEnd()`; a `FlatList`'s
  (`FlatListMethods`) also `scrollToIndex({ index })`.
  `:sticky-indices="[0]"` keeps those rows at the top once scrolled past. `Animated.event` on
  `@scroll` maps `x`, `y`, and `visibleTop` (`y` below the bars on iOS, for a header under them).
- Grouped lists: `<SectionList :sections="[{ title, data: [...] }]">` with `#section-header="{ section }"` and
  `#item="{ item, section }"` slots; headers stay on top while their section scrolls; a ref
  (`SectionListMethods`) has `scrollToLocation({ sectionIndex, itemIndex? })`.

## Styling

- `style` takes an object with CSS properties in camelCase and numbers in points, no units:
  `:style="{ padding: 16, borderRadius: 12, backgroundColor: '#ffffff' }"`. Arrays merge, later wins:
  `:style="[styles.card, selected && styles.selected]"`.
- `StyleSheet.create({...})` (from `vue`) groups and types a screen's styles.
- Gradients: `backgroundImage: 'linear-gradient(135deg, #4af2ae, #10b39b)'` or `radial-gradient(...)`,
  as in CSS, on a `View`; with Tailwind, `bg-linear-to-r from-emerald-400 to-teal-600`.
- Every view is a flexbox container stacking its children in a **column** by default; `flex: 1` takes
  the space left. Percentages (`'50%'`) work for sizes.
- Text styles (`color`, `fontSize`, `fontWeight`, `fontStyle`, `textAlign`, `textDecorationLine`,
  `textTransform`, `letterSpacing`, `lineHeight`, `lineClamp`) go on the `<Text>` itself: native views
  don't inherit them from their parents.
- Fonts: `fontFamily: 'Anton'` uses a font the app bundles (a `resources` entry with `font: true`, and
  `android: { name: 'anton' }`, the family lowercase with underscores); `fontVariant: ['tabular-nums']`
  gives digits one width, for timers and counts. `<svg>` text takes the same names in `font-family`.
- Pressed and focused states: `pressed-style` on `Pressable`, `focused-style` on `TextInput`.
- Dark mode: `useColorScheme()` (from `vue`) gives `'light'` or `'dark'`, live.
- Platform: `Platform.OS` is `'ios'` or `'android'`; `Platform.Version` is iOS's version (`'18.2'`)
  or Android's API level (`35`); `Platform.select({ ios, android })`.
- Status bar: `<StatusBar style="light" />` (light icons, for dark backgrounds) or `:hidden="true"`
  applies while its screen is focused; without one, the icons follow the color scheme.
- If the app uses `@nativue/tailwind` (see `nativue.config.ts`), Tailwind classes work in `class`,
  with the `active:`, `focus:`, `disabled:`, `dark:`, `ios:` and `android:` variants, and
  `placeholder:text-{color}` on a `<TextInput>`.

## Navigation

Every `.vue` file in `src/app` is a screen, and its path is its URL:

| File                  | URL                                                                      |
| --------------------- | ------------------------------------------------------------------------ |
| `app/index.vue`       | `/`                                                                      |
| `app/items/[id].vue`  | `/items/42`, param `id`                                                  |
| `app/(tabs)/home.vue` | `/home`: a folder in parentheses groups without a path                   |
| `app/_layout.vue`     | the layout of its folder: `<Stack>`, `<Tabs>`, `<TopTabs>` or `<Drawer>` |
| `app/+not-found.vue`  | shown when no route matches                                              |

Import navigation from `@nativue/core/router`:

- `<Link href="/items/42">` (a Pressable); `router.push(path)`, `router.navigate(path)`,
  `router.replace(path)`, `router.back()`.
  An href can also be `{ pathname: '/items/[id]', params: { id } }`; a `<Link>` to `https://...` opens
  outside the app. Hrefs are typed from `src/routes.d.ts`, which dev and build write: commit it, and
  type hrefs kept in variables as `Href`. `useParams<'/items/[id]'>()` is typed from the route.
- `useParams<{ id: string }>()` reads params and the query string.
  `router.setParams({ q })` changes the focused screen's query in place; `usePathname()` is a ref;
  `useSegments()` gives the focused route's file segments, not the calling page's.
- `<Stack.Screen :options="{ title: 'Item' }" />` inside a screen sets its header; in a layout,
  `<Stack.Screen name="modal" :options="{ presentation: 'modal' }" />` sets a route's options.
  `gestureEnabled: false` turns off iOS's swipe back from a screen (mid-checkout, say).
  `animation: 'fade'` (or `'none'`, `'slideFromBottom'`, `'slideFromLeft'`) changes how a screen comes in
  and goes out.
  `headerSearchBar: { placeholder, onChangeText }` adds a search bar to the header (behind a search
  button on Android).
  `presentation: 'formSheet'` with `sheetDetents: [0.5, 1]` opens a sheet at half the screen, dragged
  between its heights (fractions of its full height).
- `<Tabs>`' `#tabBar="{ tabs, activeIndex, select }"` slot draws your own tab bar instead of the
  platform's (`tab.name`, `tab.label`, `tab.options`, `tab.focused`; `select(index)`, which on the open
  tab goes back to its first screen or scrolls to the top); pad it with
  `useSafeAreaInsets().bottom`. Or `<Tabs :tab-bar="MyTabBar">`, a component with
  `defineProps<TabBarSlotProps>()`.
- `header: MyHeader` (a screen option) draws a component instead of the native header; it gets
  `HeaderProps` (`title`, `options`, `canGoBack`, `back()`) and pads itself with
  `useSafeAreaInsets().top`. `<Stack>`' `#header="{ title, canGoBack, back }"` slot does it for
  every screen of the stack.
- Protected routes, the same in every navigator: `<Stack.Protected :guard="session">`,
  `<Tabs.Protected>` or `<Drawer.Protected>` around `<X.Screen name>` declarations. While the guard
  is falsy those routes can't open (links and deep links neither); a stack's screen leaves when it
  turns falsy, a tab or drawer item is hidden from the bar or panel (custom ones too) and the first
  shown one opens;
  `<Redirect href="/login" />` goes there in place of the screen it's in, when that screen shows.
- `usePreventRemove(hasUnsavedChanges, ({ leave }) => Alert.alert(..., [{ text: 'Discard', onPress:
leave }]))` in a screen: while true, every way out (back button, swipes, Android's back,
  `router.back()`, navigations that pop it) calls it instead; `leave()` goes on.
- `<TopTabs>` (a layout like `<Tabs>`): tabs across the top over pages swiped side by side; the
  screen around it has the header. Its `#tabBar` slot also gets `position`, an animated value for an
  indicator.
- `<Drawer>` (a layout like `<Tabs>`, with `<Drawer.Screen :options="{ title, drawerIcon }">`): items
  switched from a side panel, opened by an edge swipe or the menu button its screens get;
  `useDrawer()` gives `open()`, `close()`, `toggle()`, `isOpen` of the nearest one, `useDrawer('main')`
  the one with `id="main"` around it;
  `#drawerContent="{ items, select, close }"` or `:drawer-content="MyContent"` draws the whole panel
  (margins and rounded corners make it float); `drawerWidth`, `drawerOverlayColor`; `header` /
  `#header` as in `<Stack>`.

## APIs

Import the runtime from `vue`: `ref`, `computed`, `StyleSheet`, `Animated`, `LayoutAnimation`,
`Platform`, `AsyncStorage`, `Keyboard`, `Dimensions`, `useWindowDimensions`, `useSafeAreaInsets`
(the screen's `{ top, right, bottom, left }`, live, for floating buttons), `useColorScheme`,
`AccessibilityInfo`, `requireNativeFunction`, `addNativeListener`, `onOpenURL`, `AppState`,
`NativeError`, `usePermission`, `openSettings`, `Linking`, `SplashScreen`, `Alert` (`Alert.alert(title,
message, [{ text, style: 'cancel' | 'destructive', onPress }])`, the system's alert).

- `Linking.openURL(url)` opens a link in the app that handles it (`https:`, `tel:`, `mailto:`,
  `https://wa.me/…`); it rejects with `ERR_UNAVAILABLE` when no app does.
- `SplashScreen.preventAutoHide()` in `src/app.ts` or the root layout keeps the splash screen until
  `SplashScreen.hide()`: call `hide()` even when loading fails.

- Native events: `addNativeListener('camera.captured', (payload) => ...)` returns a subscription;
  in a component it's removed on unmount. `addNativeListener('app.state', (state) => ...)` and
  `AppState.current` say whether the app is `'active'` or `'background'`.
- A rejected native call is a `NativeError` with a `code`: `ERR_PERMISSION_DENIED`,
  `ERR_UNAVAILABLE`, `ERR_CANCELED`, `ERR_INVALID_ARGUMENT`.
- `onOpenURL((url) => true)` takes a URL the app was opened with before the router does.
- Permissions: `const { permission, request } = usePermission(Camera.getPermission, Camera.requestPermission)`
  gives `{ status, granted, canAskAgain }`, re-read when the app comes back to the front. When
  `!granted && !canAskAgain`, only `openSettings()` can help: explain why, then offer it.

- `AsyncStorage`: `getItem`, `setItem`, `removeItem`, `getAllKeys`, `multiGet`, `multiSet`,
  `clear`; promise-based, string values. Store objects as JSON. For large data or queries, use
  `@nativue/sqlite`.
- `fetch`, `XMLHttpRequest`, `Blob`, `FileReader`, `URL`, `URLSearchParams`, timers and `console`
  work as on the web, with no import. `fetch` streams: `response.body.getReader()` with
  `TextDecoder` and `{ stream: true }` (Server-Sent Events from an LLM, NDJSON); SDKs that read it
  with `getReader()` or `for await` (the Anthropic SDK) work, `pipeThrough()` needs a polyfill. Release builds leave out `console.log`, `info`, `debug`,
  `trace`, `table`, `dir` and `group` calls; `warn`, `error` and `assert` stay.
- Accessibility: `role` and `aria-*` attributes (`aria-label`, `aria-hidden`...) on any component.

## Checking your work

Check as much as the change needs, no more:

- Always: `npm run typecheck`.
- When the dev server is running (`npm run ios` or `npm run android`, which the user may have open):
  `npx nativue logs` shows what the app printed, its red screens (runtime errors, with their stack in
  your files) and the bundler's errors (a `.vue` file that doesn't compile). Its last 500 messages.
- When the change is about what the screen shows, or something doesn't add up: `npx nativue tree`
  lists the views with their text, `aria-label`, style and what's pressable. Cheap: try it first. It
  has every mounted screen: in a stack, the one on top comes last, after the ones under it; other
  tabs that were opened show too.
- Only when the layout itself is the question (spacing, alignment, overlap) and `tree` can't answer:
  `npx nativue screenshot ios` (or `android`) saves the screen and prints the PNG's path.

To get to a screen and use it: `npx nativue navigate /items/42` opens a route, `npx nativue press
"Save"` presses what says it (its text, `aria-label` or a `<Button>`'s title, or a part of it that only one
has), as a tap would; when it finds nothing, it lists what's pressable. Tab bars and header buttons are native: reach their screens
with `navigate`. `npx nativue reload` reloads the app. With both apps connected, add
`--platform ios` or `--platform android` to `tree`, `press` and `navigate`.

## Project

- `@/` points at `src/`. Shared components go in `src/components`, everything else in `src/lib`.
- Vue plugins (Pinia...) are installed in `src/app.ts`: `export default function setup(app: App)`.
- Tab and header icons (`tabBarIcon`, a header item's `icon`): an `@nativue/icons` component,
  `svgIcon(viewBox, elements)` from `@nativue/svg`, an image `{ uri }`, an SF Symbol name (iOS), or
  `systemIcon({ ios: 'house', android: 'home' })` from `@nativue/symbols`.
- Official packages: `@nativue/svg`, `@nativue/icons` (icon components), `@nativue/symbols`
  (`<SystemIcon :name="{ ios: 'house', android: 'home' }" :size="24" color fill weight />`: an SF Symbol
  on iOS, a Material Symbol on Android, typed `SFSymbol` and `MaterialSymbol`; a single string only for
  a name both have, `SharedSymbol`, which may be a different icon on each; write the names whole in
  quotes, Android release builds keep only those; a missing one shows nothing and warns in the logs), `@nativue/tailwind`, `@nativue/haptics`,
  `@nativue/clipboard` (copy text), `@nativue/notifications` (local notifications), `@nativue/sqlite`,
  `@nativue/image-picker` (`ImagePicker.pick({ limit, mediaTypes })`,
  `openCamera({ mediaTypes, videoMaxDuration, videoQuality })`; call `getPendingResult()` on start, for
  what was picked or taken while Android closed the app),
  `@nativue/secure-store` (secrets: `SecureStore.setItem(key, value)`, `getItem`, `deleteItem`),
  `@nativue/file-system` (`FileSystem.readText`/`writeText`/`download`/`upload` with `file://` URIs from
  `Paths.document` and `Paths.cache`),
  `@nativue/device` (`Device.appVersion`, `buildNumber`, `applicationId`, `manufacturer`, `model`, `isEmulator`),
  `@nativue/localization` (`Localization.get()`: `{ locales: [{ languageTag, languageCode, regionCode }], region, timeZone, uses24HourClock }`),
  `@nativue/crypto` (`Crypto.randomUUID()`, or `{ version: 7 }` for time-ordered database keys; `Crypto.sha256(text)` as hex; both sync),
  `@nativue/network` (`useNetworkState()`: `{ isConnected, isInternetReachable, type, isExpensive }`, live),
  `@nativue/share` (`Share.share({ text, url, files })` opens the system's share sheet),
  `@nativue/audio` (`const player = useAudioPlayer(url or an imported sound)`, `player.play()`; `useAudioRecorder()`
  `.record()`, `await .stop()` gives the file; `setAudioMode({ interruptionMode, playsInBackground })`),
  `@nativue/auth-session` (OAuth: `AuthSession.open(url, 'myapp://oauth')` with `createPKCE()`; keep tokens in secure-store),
  `@nativue/biometrics` (`Biometrics.authenticate({ reason })` resolves `{ success }` or `{ success: false, error }`),
  `@nativue/camera` (`usePermission(Camera.getPermission, Camera.requestPermission)`, then, once granted,
  `<CameraView ref facing="back|front" flash torch :zoom="0..1" mode="picture|video" :barcode-types="['qr']" @barcode-scanned="({ type, data, bounds }) => ..." @mount-error>`
  sized by its style; a ref has `takePicture()` (`{ uri, width, height }`), `recordVideo({ maxDuration })` and `stopRecording()`),
  `@nativue/location` (`usePermission(Location.getPermission, Location.requestPermission)`, then
  `Location.getCurrentPosition({ accuracy })` or `Location.watchPosition(options, onPosition)`; iOS texts and
  `background` in `location({...})` from `@nativue/location/plugin`),
  `@nativue/maps` (`<MapView :initial-camera="{ center, zoom }">` with `<Marker :coordinate>` (or Vue content
  inside it), `<Polyline>`, `<Polygon>`, `<Circle>`; `:clustering="true"` and a `#cluster="{ count }"` slot; a ref has
  `animateCamera`, `fitToCoordinates`, `getCamera`; coordinates are `{ latitude, longitude }`; Apple Maps on iOS,
  Android draws with the provider package named in `maps({ provider: { android } })` from `@nativue/maps/plugin`:
  `@nativue/maps-maplibre`, whose `mapLibre({ style })` sets the style, OpenFreeMap's by default),
  `@nativue/video` (`const player = useVideoPlayer(url, (player) => player.play())`, then
  `<VideoView :player="player">` sized by its style; `player.playing`, `status`, `currentTime` are reactive),
  `@nativue/webview` (`<WebView :source="{ uri }" @message>`, sized by its style; a ref has `goBack`, `reload`,
  `evaluateJavaScript(expression)`, `postMessage(data)`; the page posts with `window.nativueWebView.postMessage`).
  A package with native code needs the app
  rebuilt with `npm run ios` or `npm run android`, not just a reload.
- Notifications: `Notifications.schedule({ title, body, data }, { seconds } | { date } | { hour, minute } | null)`
  after `usePermission(Notifications.getPermission, Notifications.requestPermission)` says granted.
  Handle taps with `Notifications.onResponse` and, on start, `Notifications.getLastResponse()` (the tap
  that opened the app); each tap reaches only one of them.
  A custom sound is a `.wav` listed in `notifications({ sounds: [...] })`, played with
  `schedule({ sound: 'chime.wav' })`; on Android 8+ it's the channel's: `setChannel({ id: 'orders', name, sound })`, then
  `schedule({ ..., sound: 'chime.wav', channelId: 'orders' })`.
- Copying: `const { copied, systemConfirmed } = await Clipboard.copy(text)`; show a "copied" toast
  only when `copied && !systemConfirmed` (Android 13+ shows its own).
- Commands: `npm run ios` / `npm run android` build and open the app, then update it on save
  (template edits keep the component's state; script edits re-create the component);
  `npm run typecheck` checks scripts and templates; release builds (Xcode's Archive, `bundleRelease`) bundle the app for production themselves (run `npx nativue prebuild` first after changing `nativue.config.ts` or packages; with `prebuild: false`, `npm run build`);
  `npm run format` formats with Prettier.
- Native code the app needs (a platform API no package covers) goes in `native/<name>/ios` and
  `native/<name>/android`, as `<Name>Plugin` classes registering functions JavaScript calls with
  `requireNativeFunction`; libraries it uses (Swift packages, Maven) go in `native/<name>/nativue.json`.
  See the docs' "Native code in your app". Rebuild after changing it. On Android, use
  `registry.applicationContext`, and `registry.activity` only when needed, without keeping it. App
  events (push token, notification taps, URLs, activity results) reach plugins implementing
  `AppLifecycleListener` / `NotificationCenterListener` (iOS) or `ActivityListener` (Android).
- An iOS app extension (a widget, a Notification Service, a share extension) goes in
  `native/extensions/<name>/`: plain Swift files, plus a `nativue.json` with its `ios.target` (`type`,
  `bundleIdSuffix`). See the docs' "iOS app extensions". `ios.appGroups` in `nativue.config.ts`
  shares data with it.
- `ios/` and `android/` are generated from `nativue.config.ts` (name, scheme, ids, version,
  buildNumber, icon, splash, `ios.infoPlist`, `ios.entitlements`, `android.permissions`,
  `android.blockedPermissions`, `android.adaptiveIcon`, `android.signing`, `android.gradle`,
  `resources`) by `npx nativue prebuild`, which `dev`, `build` and `run` also run: never edit them,
  nor commit them. Prebuild stops with an error when they were changed by hand. An app with
  `prebuild: false` in `nativue.config.ts` keeps them by hand instead.
