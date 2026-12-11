<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/logo-horizontal-dark.svg" />
    <img src=".github/logo-horizontal.svg" width="288" alt="nativue" />
  </picture>
</p>

<p align="center">Vue for real native apps on iOS and Android.</p>

nativue renders Vue components as the platform's own views: UIKit on iOS, Android views with
Material 3 on Android. There is no web view. You write the Vue you already know, with single-file
components, `ref`, `computed` and TypeScript, and the app looks and feels native on both platforms.

```vue
<script setup lang="ts">
import { ref } from 'vue'

const count = ref(0)
</script>

<template>
  <SafeAreaView :style="{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }">
    <Text :style="{ fontSize: 32, fontWeight: '700' }">{{ count }}</Text>
    <Button title="Add one" @press="count++" />
  </SafeAreaView>
</template>
```

## What you get

- **Native components:** `View`, `Text`, `Image`, `TextInput`, `ScrollView`, `FlatList`, `Modal`,
  `Switch` and more, laid out with flexbox (Yoga).
- **File-based navigation:** native stacks, tab bars, sheets and modals, with deep links.
- **Animations and gestures** that run natively, without JavaScript on every frame.
- **Styling** with style objects, or Tailwind CSS classes through `@nativue/tailwind`.
- **2,000+ icons** with `@nativue/icons`, drawn natively.
- **Hot reload:** save a file and the app updates, keeping its screens and state, on simulators,
  emulators and phones.
- **Dev tooling:** errors show on a red screen, with the stack mapped to your files.
- **Built for coding agents:** every app ships an `AGENTS.md` with the rules for nativue code, and
  agents check their work in the running app: `nativue logs`, `tree`, `press`, `navigate` and
  `screenshot`.
- **Your own native code:** packages can add native functions and views, in Swift and Kotlin.

## Requirements

- Node.js 20.19 or later
- iOS: a Mac with Xcode. Apps run on iOS 15.1 or later.
- Android: Android Studio. Apps run on Android 7.0 (API 24) or later.

## Create an app

```sh
npm create nativue@latest my-app
cd my-app
npm install
npm run ios        # or: npm run android
```

`npm run ios` and `npm run android` build the app and open it on a simulator or emulator, starting
one if none is running. Then they keep the dev server running: save a file and the app reloads.

To run on a phone, see [Getting started](docs/getting-started.md#run-on-a-phone).

## Documentation

- [Getting started](docs/getting-started.md): create, run, project structure, release builds
- [App config](docs/app-config.md): name, ids, version, icon, splash, permissions, signing
- [Components](docs/components/README.md): every component, its props, events and slots
- [Styling](docs/styling.md): styles, colors, dark mode, pressed and focused states
- [Navigation](docs/navigation.md): routes, stacks, tabs, modals, deep links
- [Animations and gestures](docs/animations.md)
- [APIs](docs/apis.md): storage, fetch, platform, keyboard, dimensions
- [Packages](docs/packages.md): SVG, icons, Tailwind, haptics, clipboard, SQLite, and writing your own with native code
- [Developing nativue](docs/development.md): run the demo app and work on the framework

## Packages

| Package                                                  | What it is                                      |
| -------------------------------------------------------- | ----------------------------------------------- |
| [`@nativue/core`](packages/core)                         | the framework: runtime, native side and CLI     |
| [`create-nativue`](packages/create-nativue)              | `npm create nativue`, creates an app            |
| [`@nativue/svg`](packages/svg)                           | `<svg>` as on the web: charts and drawings      |
| [`@nativue/icons`](packages/icons)                       | icon sets as components                         |
| [`@nativue/symbols`](packages/symbols)                   | SF Symbols on iOS, Material Symbols on Android  |
| [`@nativue/tailwind`](packages/tailwind)                 | Tailwind CSS classes, turned into native styles |
| [`@nativue/audio`](packages/audio)                       | sound playback and recording                    |
| [`@nativue/auth-session`](packages/auth-session)         | OAuth sign-in in the secure browser             |
| [`@nativue/biometrics`](packages/biometrics)             | Face ID, Touch ID and fingerprint               |
| [`@nativue/clipboard`](packages/clipboard)               | copying text to the clipboard                   |
| [`@nativue/crypto`](packages/crypto)                     | UUIDs and SHA-256 hashes                        |
| [`@nativue/date-time-picker`](packages/date-time-picker) | the system's date and time pickers              |
| [`@nativue/device`](packages/device)                     | the app's version and the device's model        |
| [`@nativue/file-system`](packages/file-system)           | read, write, download and upload files          |
| [`@nativue/haptics`](packages/haptics)                   | haptic feedback                                 |
| [`@nativue/image-picker`](packages/image-picker)         | photos and videos from the library or camera    |
| [`@nativue/localization`](packages/localization)         | languages, region, time zone and clock          |
| [`@nativue/location`](packages/location)                 | the device's location, now or as it moves       |
| [`@nativue/maps`](packages/maps)                         | maps, markers, shapes and clusters              |
| [`@nativue/maps-maplibre`](packages/maps-maplibre)       | MapLibre maps, with no key                      |
| [`@nativue/network`](packages/network)                   | online or offline, live                         |
| [`@nativue/notifications`](packages/notifications)       | local notifications                             |
| [`@nativue/secure-store`](packages/secure-store)         | secrets in the Keychain and the Keystore        |
| [`@nativue/share`](packages/share)                       | the system's share sheet                        |
| [`@nativue/sqlite`](packages/sqlite)                     | SQLite databases                                |
| [`@nativue/video`](packages/video)                       | video playback                                  |
| [`@nativue/webview`](packages/webview)                   | web pages inside the app                        |

## Not affiliated

nativue is an independent project. It isn't affiliated with, endorsed or sponsored by Vue.js or its
team, nor by the other projects it builds on, such as Tailwind CSS, Lucide and Hermes. Their names
and logos are trademarks of their owners.

## License

[MIT](LICENSE)
