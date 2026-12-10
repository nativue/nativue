# RFC: a JavaScript debugger

**Status:** approved on 2026-12-10, option A for iOS; steps 1, 2 and 4 done.

## Goal

Debug the app's JavaScript from Chrome's DevTools: breakpoints in the `.vue` and `.ts` files (through
the source map), stepping, the scope and the call stack, the console with objects to expand, and
evaluating expressions in the app, on iOS and Android, in development builds only.

Out of scope for now: the network panel, the profiler, React-style component inspectors.

## What exists

- Hermes, linked from Maven Central's `hermes-android` (Android) and an xcframework built from
  `hermes-ios` (iOS, hosted in this repository's releases). Development runs the bundle from source,
  which is what a debugger needs.
- **Android**: Gradle links `hermes-android`'s `debug` variant in Debug builds. It has Hermes's
  debugger and its Chrome DevTools Protocol (CDP) agent: `hermes::cdp::CDPDebugAPI` and `CDPAgent`,
  with their headers in the AAR's prefab.
- **iOS**: the hosted xcframework is the **release** variant: 309 exported symbols and no debugger.
  Maven Central also publishes `hermes-ios-…-hermes-ios-debug.tar.gz`, which has the debugger and the
  CDP agent.
- The dev server is a plain `http` server (`cli/nativue.mjs`): the app downloads the bundle and gets
  reloads and updates over server-sent events. It has no WebSocket server.
- The app's console already goes to the dev server's terminal (`/log`), and red screens are
  symbolicated with the bundle's source map (`/symbolicate`).

## Design

```
Chrome DevTools ⇄ WebSocket ⇄ dev server (relay) ⇄ WebSocket ⇄ app: CDPAgent ⇄ Hermes
```

### 1. In the app (development builds)

- After creating the runtime, the bridge creates a `CDPDebugAPI` for it and a `CDPAgent`. The agent's
  messages go out through a WebSocket the app opens to the dev server (`/inspector/device`), and the
  messages that come in go to `CDPAgent::handleCommand`, from any thread.
- The agent runs its work on the JS thread through `enqueueRuntimeTask`, which posts to the bridge's JS
  queue. While the app is paused at a breakpoint, the JS thread is blocked inside Hermes. The agent
  then reaches it through the debugger's interrupts, so nothing else is needed.
- The dev server ends the bundle with `//# sourceMappingURL=http://localhost:40836/bundle.js.map`, Vite's
  map shifted by the hot prelude's lines: DevTools, on the computer, fetches it and shows the app's files.
  The source URL stays `main.bundle.js`, which red screens symbolicate.
- The agent's state (breakpoints) is kept across a reload with `CDPAgent::getState()`, so breakpoints
  survive a reload.
- `console.*` also goes to DevTools, through `CDPDebugAPI::addConsoleMessage`, besides the terminal.
- Release builds compile none of this (`#if DEBUG` / a CMake define for Debug only).

Transport: OkHttp's WebSocket on Android, which is already a dependency, and `URLSessionWebSocketTask`
on iOS.

### 2. The dev server

- `GET /json/list` and `/json/version`: Chrome's discovery endpoints. There's one target per connected
  app, titled `Demo (iOS)`, `Demo (Android)`, with its `webSocketDebuggerUrl`.
- `/inspector/device`: the apps connect here; `/inspector/debug?device=…`: DevTools connects here. The
  server relays messages both ways, one debugger per app at a time. A second DevTools replaces the
  first. The device's id comes from its name, so a DevTools left open reconnects after a restart.
- It answers what Hermes's agent doesn't: `Debugger.getScriptSource` (the last bundle served) and
  `Network.loadNetworkResource` with `IO.read`, which DevTools uses to fetch the source map.
- Chrome's discovery sends no `Host` header and reads a `Content-Length` body: the server accepts the
  first and sends the second.
- The source map marks every file outside `src/` as ignored (`ignoreList`): stepping skips nativue and
  Vue, and the call stack hides them.
- A new dependency, `ws`, small and dependency-free, for the WebSocket server: Node has a WebSocket
  client but no server.
- `j` in the dev server opens DevTools for the app (a picker when two are connected). The URL to open
  is an open question (below).

### 3. iOS: Debug and Release need different Hermes frameworks

The core is a Swift package with Hermes as a `binaryTarget`, and a binary target can't change with the
build configuration. The options:

| Option                                                                                                                                                                                                                                                                                                                                        | For                                                       | Against                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **A. The Hermes framework moves to the generated app project.** `Package.swift` declares no binary target. Instead, `JavaScriptRuntime` links `hermesvm` by name, and prebuild's Xcode project links and embeds `hermesvm.xcframework` per configuration: `debug/` in Debug, `release/` in Release. The CLI downloads both, once, to a cache. | the right Hermes in every build, Xcode's Archive included | prebuild takes over what SwiftPM did: download, checksum, embed; a local package with `unsafeFlags` for the framework search path |
| **B. The debug Hermes everywhere, and a build phase that puts the release one in the archive.**                                                                                                                                                                                                                                               | small change                                              | re-signing an embedded framework in a script; easy to ship the debug Hermes by mistake                                            |
| **C. Prebuild picks the binary target**: the generated `NativuePlugins/Package.swift` declares `hermesvm` (debug for `dev`, release for `build --release`).                                                                                                                                                                                   | smallest change                                           | an Archive from Xcode after `npm run dev` ships the debug Hermes, which is slower and larger                                      |

Chosen: **A**, without `unsafeFlags`: the package compiles against Hermes's vendored headers and the
app's link resolves its symbols. `cli/hermes-ios.mjs` downloads both builds to
`~/Library/Caches/nativue` and links them from `ios/.nativue/hermes`; the target's build settings pick
the slice by configuration and SDK (`NATIVUE_HERMES_SLICE`), and an "Embed Hermes" phase copies and
signs it. The debug xcframework is the iOS slices of Maven Central's `hermes-ios-…-hermes-ios-debug`,
hosted next to the release one (`hermes-260318099.0.8/hermesvm-debug.xcframework.zip`).

## Open questions

1. **Which DevTools?** Three ways, to try in this order:
   - `chrome://inspect`: Chrome finds the targets through `/json/list` once `localhost:40836` is added
     under "Discover network targets" (a one-time setting). This needs nothing else, and works today.
   - `j` opens Chrome on the frontend Chrome itself uses for remote devices
     (`https://chrome-devtools-frontend.appspot.com/serve_rev/@<revision>/js_app.html?ws=…`). There's no
     setup, but it needs the network, and Chrome may block an https page from opening a `ws://`
     connection to localhost.
   - Serve a DevTools frontend from the dev server (built from `chrome-devtools-frontend`). It works
     offline, but it's a large dependency to ship.
2. **VS Code**: its JavaScript debugger can attach to a CDP target. Whether it works with Hermes's agent
   is to be tried after Chrome.

## Implementation order

1. Done: Android in the app (the debug AAR already has the agent) and the dev server relay.
2. Done: iOS, option A, and the same bridge code in `JavaScriptRuntime.mm`.
3. Next: the `j` shortcut and the frontend question.
4. Done: breakpoints kept across reloads; console messages in DevTools (`console.ts` passes each call's
   values to `CDPDebugAPI::addConsoleMessage`, with the stack).

## Verification

On both simulators, with the demo: a breakpoint in a `.vue` file's handler stops when its button is
pressed; stepping and scopes work; an expression evaluates in the console; a reload keeps the
breakpoint. Release builds: no debugger symbols linked (`nm`), the same size as before.
