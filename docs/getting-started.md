# Getting started

## Requirements

- **Node.js** 20.19 or later
- **iOS:** a Mac with Xcode. Apps run on iOS 15.1 or later.
- **Android:** Android Studio, with an emulator or a phone. Apps run on Android 7.0 (API 24) or
  later. Without `JAVA_HOME`, the build uses the JDK inside Android Studio. Android 7.0 doesn't trust
  Let's Encrypt certificates: HTTPS to servers that use them fails there (7.1.1 and later trust them).

## Create an app

```sh
npm create nativue@latest my-app
cd my-app
npm install
```

The app's bundle id defaults to `com.example.myapp`. Set yours now with
`npm create nativue@latest my-app -- --bundle-id com.company.myapp`, or later in `nativue.config.ts`.

## Run it

```sh
npm run ios        # an iOS simulator
npm run android    # an Android emulator
```

Each one builds the app, opens it on a simulator or emulator (starting one if none is running) and
then runs the dev server. Save a file and the app updates in place: the screen you're on and its
state stay. When a change can't be applied in place (a new file, an edited `main.ts`), the app
reloads and reopens the screens you had open. To reload by hand, press `r` in the dev server's
terminal (every connected app reloads), `Cmd+R` in the iOS simulator or `R` twice in the Android
emulator.

If a dev server is already running, they only build and open the app, and it connects to that
server. `--no-dev` never starts one: `npm run ios -- --no-dev`. In the dev server's terminal, `i` and
`a` do the same: they build the app and open it on the iOS simulator (on a Mac) or the Android
emulator, while the server keeps running. To run the dev server alone:

```sh
npm run dev
```

Changes to JavaScript, Vue files and assets reload right away. After you install a package with
native code, run `npm run ios` or `npm run android` again: native code is linked when the app is
built.

### Run on a phone

Connect the phone with USB, then:

```sh
npm run ios -- --device        # the first iPhone connected
npm run android -- --device    # the first Android phone, with USB debugging on
```

`--device <name or id>` picks a given phone, simulator or emulator, e.g.
`npm run ios -- --device "iPhone 16"`; an unknown one lists what's available.

On iOS, a phone only runs signed apps: sign in to your Apple account in Xcode > Settings > Accounts
once. The app is signed with your development team. If you're in several, set the one to use in
`nativue.config.ts`: `ios: { appleTeamId: 'ABCDE12345' }` (Xcode shows it under Signing &
Capabilities). You can also press Run in Xcode, or in Android
Studio for the `android` folder, with `npm run dev` running.

A debug build finds the dev server by itself. An iPhone reaches it through the computer's local
address on the same Wi-Fi, which is written into the app when it's built: build again after switching
networks. An Android phone on USB reaches it through `adb reverse`, which `--device` sets up.

## Project structure

```
src/
  app/             routes, one file per screen (see Navigation)
  assets/          images and other files
  components/      shared components (optional)
  lib/             everything else: stores, theme, helpers (optional)
  app.ts           sets the app up before it starts: Vue plugins like Pinia (optional)
  tailwind.css     the Tailwind theme, with @nativue/tailwind (optional)
nativue.config.ts  the app: name, ids, version, icon, permissions (see the docs' app config); plugins
ios/               generated from nativue.config.ts: the iOS app (App.xcodeproj); not committed
android/           generated from nativue.config.ts: the Android app; not committed
native/            your own native code, a folder per feature (optional; see packages.md)
AGENTS.md          rules for coding agents; CLAUDE.md points Claude Code at it
```

- `@/` points at `src/` from anywhere: `import { colors } from '@/lib/theme'`.
- Import the runtime from `vue`: `ref`, `computed`, `StyleSheet`, `Animated`, `Platform`...
- Import navigation from `@nativue/core/router`: `Stack`, `Tabs`, `Link`, `router`...
- Components like `View` and `Text` are global: no import needed.
- TypeScript is the default. `tsconfig.json` extends `@nativue/core/tsconfig.base.json`, and
  `npm run typecheck` checks your templates too.
- Images are imported like modules: `import logo from '@/assets/logo.png'`, then
  `<Image :source="logo" />`.
- `npm run format` formats `src` with Prettier, set up in `.prettierrc.json`.
- Coding agents (Claude Code, Codex, Cursor...) read `AGENTS.md`, which points them at
  `node_modules/@nativue/core/AGENTS.md`: how nativue differs from the web, kept current with the
  installed version. Add your app's own rules to `AGENTS.md`.

### Vue plugins

There's no `main.ts`: nativue creates the app from your routes. To install a Vue plugin (Pinia,
TanStack Query, vue-i18n...), export a function from `src/app.ts`. It gets the app before it mounts:

```ts
// src/app.ts
import type { App } from 'vue'
import { createPinia } from 'pinia'
import { VueQueryPlugin } from '@tanstack/vue-query'

export default function setup(app: App) {
  app.use(createPinia())
  app.use(VueQueryPlugin)
}
```

### Look at the app from the terminal

With the dev server running, these commands look at the app and drive it, which is how coding agents
check their work:

| Command                                 | What it does                                                   |
| --------------------------------------- | -------------------------------------------------------------- |
| `npx nativue logs`                      | what the app printed, its red screens and the bundler's errors |
| `npx nativue tree`                      | the screen's views: type, text, label, style, pressable        |
| `npx nativue screenshot ios \| android` | saves the screen as a PNG and prints its path                  |
| `npx nativue navigate /items/42`        | opens a route                                                  |
| `npx nativue press "Save"`              | presses what shows that text, `aria-label` or `<Button>` title |
| `npx nativue reload`                    | reloads every connected app                                    |

With both apps connected, `--platform ios` or `--platform android` picks one for `tree`, `press` and
`navigate`. `screenshot` reads the booted iOS simulator, or the first Android device `adb` sees.

## Debugging

Development builds run a JavaScript debugger that Chrome's DevTools (or Edge's, Brave's) attach to:
breakpoints in your `.vue` and `.ts` files, stepping, the scope, and a console that runs code in the app
and shows its `console.log`s as objects to expand.

1. With the app open, press `j` in the dev server: on macOS, DevTools opens on it in Chrome (or Brave,
   Edge, Arc, Chromium, Vivaldi), one window per app. It also prints the address, to paste into
   Chrome elsewhere.
2. In Sources, `Cmd+P` finds a file of `src`. Click a line number for a breakpoint.

Or from the browser: open `chrome://inspect`, add `localhost:40836` under "Discover network targets"
→ Configure (once), then click **inspect** under the app's name.

Stepping skips nativue's and Vue's code, and the call stack hides it. The stacks of errors in the
console point at your source files, as on the red screen. A DevTools left open reconnects after a
reload, with its breakpoints.

## Errors

In development, an error shows on a red screen with its message and stack, mapped to your source
files. Errors in templates, `setup`, lifecycle hooks and event handlers name the component they came
from. A promise rejected with nothing to catch it (an `async` function nobody awaits) shows too, as
"Unhandled promise rejection", up to 2 s after it: catch it before then. Fix the file and save: the app reloads.

## Release builds

Build the release as you would any native app:

- **iOS:** in Xcode, Product → Archive.
- **Android:** with `android.signing` in `nativue.config.ts` ([app config](app-config.md#signing-android-releases)),
  `cd android && ./gradlew bundleRelease`, or Build → Generate App Bundle in Android Studio.

Raise `buildNumber` in `nativue.config.ts` for every build you upload, and `version` when people
should see a new one. Changes to the config or the app's packages reach `ios/` and `android/` with
`npx nativue prebuild` (`npm run ios`, `android`, `dev` and `build` do it too): run it before the
release build.

A release build bundles the app for production first, on its own: minified and compiled to bytecode
for faster startup. `npm run build` does the same without building the app. In a fresh clone, with no
`ios/` or `android/` yet, `npx nativue prebuild` generates them first. An app with `prebuild: false`
keeps its own projects, which don't do this: run `npm run build` before each of its release builds.

## Next steps

- [Components](components/README.md)
- [Styling](styling.md)
- [Navigation](navigation.md)
