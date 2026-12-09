# APIs

Everything here is imported from `vue`, next to `ref` and `computed`:

```ts
import { AsyncStorage, Dimensions, Keyboard, Platform } from 'vue'
```

## AsyncStorage

Keeps strings across launches, like the web's `localStorage`, behind promises:

```ts
await AsyncStorage.setItem('theme', 'dark')
const theme = await AsyncStorage.getItem('theme') // 'dark', or null when missing
```

|                               |                                               |
| ----------------------------- | --------------------------------------------- |
| `getItem(key)`                | the value, or `null`                          |
| `setItem(key, value)`         | saves it; numbers and booleans become strings |
| `removeItem(key)`             |                                               |
| `getAllKeys()`                | every key                                     |
| `multiGet(keys)`              | `[key, value][]`                              |
| `multiSet([[key, value], …])` |                                               |
| `multiRemove(keys)`           |                                               |
| `clear()`                     | removes everything                            |

Values are kept in memory, so reads are fast, and saved in the background to a SQLite table, only
the keys that changed. For objects, store JSON: `setItem('user', JSON.stringify(user))`.

Every value stays in memory: it's meant for settings and small data. For large datasets or queries,
use [`@nativue/sqlite`](../packages/sqlite/README.md).

## fetch

The web's `fetch`, run by the platform's networking. No import needed:

```ts
const response = await fetch('https://api.example.com/posts', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ title: 'Hello' }),
})

if (!response.ok) throw new Error(`HTTP ${response.status}`)
const post = await response.json()
```

`Response`, `Request` and `Headers` are the web's. `fetch` resolves once the headers are in; the body
then reads as `text()`, `json()`, `blob()` or `arrayBuffer()`, which wait for all of it, kept natively
as a [`Blob`](#blob-and-filereader). Or stream it.

### Streaming

`response.body` gives the bytes as they arrive, for a chat with an LLM (Server-Sent Events), NDJSON or
a long download read in chunks. SDKs that read it with `getReader()` or `for await`, like the Anthropic
SDK, work as they are; one that uses `pipeThrough()` or `TextDecoderStream` needs a web streams polyfill.

```ts
const response = await fetch(url, { method: 'POST', headers, body })
const reader = response.body!.getReader()
const decoder = new TextDecoder()

for (let result = await reader.read(); !result.done; result = await reader.read()) {
  // { stream: true } keeps a character split between chunks for the next one.
  append(decoder.decode(result.value, { stream: true }))
}
```

- A body is read once: `body`, or `text()` and the others. `clone()` first to read it twice.
- `reader.cancel()` and the request's `AbortController` stop the download natively.
- Only a body that's read through `response.body` comes into JavaScript chunk by chunk: one read with
  `blob()` or `text()` stays native until then, so a large download doesn't.

### Uploading files

A `FormData` body is sent as `multipart/form-data`. Text fields go as they are; a file is a `Blob` or
`File`, or `{ uri, name, type }` for one on the device (`file:`, `data:`, or an Android `content:` uri):

```ts
const form = new FormData()
form.append('title', 'Trip')
form.append('photo', { uri: photoUri, name: 'photo.jpg', type: 'image/jpeg' })

await fetch('https://api.example.com/photos', { method: 'POST', body: form })
```

Don't set `Content-Type` yourself: it carries the boundary between the parts.

### Cancelling

Pass an `AbortController`'s `signal`. Aborting rejects the request at once with an `AbortError`,
and cancels it natively:

```ts
const controller = new AbortController()
fetch(`https://api.example.com/search?q=${query}`, { signal: controller.signal })
  .then((response) => response.json())
  .then(showResults)
  .catch((error) => {
    if (error.name !== 'AbortError') throw error
  })

controller.abort() // a new query came in
```

## XMLHttpRequest

The web's `XMLHttpRequest`, for what `fetch` doesn't do: upload and download progress, timeouts. Libraries that use it, like axios, work as they do in a browser.

```ts
const xhr = new XMLHttpRequest()
xhr.upload.onprogress = ({ loaded, total }) => (progress.value = loaded / total)
xhr.onload = () => console.log(xhr.status, xhr.responseText)
xhr.open('POST', 'https://api.example.com/photos')
xhr.send(form)
```

- `responseType`: `''` or `'text'`, `'json'`, `'arraybuffer'` or `'blob'`; not `'document'`.
- `onprogress` gets the text as it arrives: `responseText` grows while the response downloads.
- `timeout`, in milliseconds, fires `ontimeout`.
- Any method, custom ones included (`PURGE`, `PROPFIND`), for `XMLHttpRequest` and `fetch` alike.
- Bodies: text, `FormData`, `URLSearchParams` (sent as a form), a `Blob`, an `ArrayBuffer` or typed
  array, or `{ uri }` for a file on the device.
- Cookies are sent and kept on the device, across launches (`withCredentials` is `true` by default;
  `false`, or fetch's `credentials: 'omit'`, neither sends nor keeps them). They're the same cookies
  as the app's web views.
- Files are uploaded from disk as they're sent, so a large video never sits in memory.

`Event`, `ProgressEvent`, `EventTarget`, `AbortController` and `AbortSignal` (with `AbortSignal.timeout`)
are there too.

## Blob and FileReader

The web's `Blob`, `File` and `FileReader`. A Blob's bytes stay in native memory, so a large download
doesn't go through JavaScript unless you read it; they're freed when the Blob is garbage collected.

```ts
const photo = await (await fetch(photoUrl)).blob()
form.append('photo', photo, 'photo.jpg') // uploaded straight from native memory

const reader = new FileReader()
reader.onload = () => console.log(reader.result) // 'data:image/jpeg;base64,...'
reader.readAsDataURL(photo)
```

- `new Blob(parts, { type })` joins strings, `ArrayBuffer`s, typed arrays and other Blobs.
- `size`, `type`, `slice()`, `text()`, `arrayBuffer()` and `stream()`.
- `FileReader` reads as text (UTF-8 only), as a data URL, or as an `ArrayBuffer`.

`stream()` gives the bytes as a `ReadableStream` of 64 KB `Uint8Array`s, each read from native memory
only when you ask for it, so a large file never sits whole in JavaScript:

```ts
for await (const chunk of photo.stream()) {
  hash.update(chunk)
}
```

`ReadableStream` has `getReader()` (`read`, `cancel`, `releaseLock`), `cancel()`, `locked` and
`for await`; not `pipeTo`, `pipeThrough`, `tee` or byte readers.

To show a Blob in an [`Image`](components/image.md), give it an object URL. The URL keeps the Blob alive
until you revoke it:

```ts
const imageUrl = ref(URL.createObjectURL(photo))
onUnmounted(() => URL.revokeObjectURL(imageUrl.value))
```

```vue
<Image :source="{ uri: imageUrl }" :style="{ width: 200, height: 200 }" />
```

## URL and URLSearchParams

The web's `URL` and `URLSearchParams`, to build and read URLs:

```ts
const url = new URL('/search', 'https://api.example.com')
url.searchParams.set('q', 'café com leite')
url.href // 'https://api.example.com/search?q=caf%C3%A9+com+leite'
```

They parse URLs more loosely than a browser: no international domain names (punycode).

## Platform

```ts
Platform.OS // 'ios' | 'android'
Platform.Version // iOS: the system's version, '18.2'; Android: the API level, 35
Platform.select({ ios: 'Settings', android: 'Preferences' }) // the current platform's value
Platform.select({ ios: 17, default: 16 }) // `default` covers the others
```

## Linking

Opens a URL in the app that handles it: the browser, the phone, mail, WhatsApp, Maps.

```ts
import { Linking, NativeError } from 'vue'

await Linking.openURL('https://nativue.dev')
await Linking.openURL('tel:+5511999999999')
await Linking.openURL('mailto:hello@example.com?subject=Hi')
await Linking.openURL('https://wa.me/5511999999999') // WhatsApp, or the browser without it

try {
  await Linking.openURL('whatsapp://send?phone=5511999999999')
} catch (error) {
  // No app takes the URL (WhatsApp isn't installed): error.code is 'ERR_UNAVAILABLE'
}
```

URLs that open the app itself go through [`onOpenURL` and the router](navigation.md#deep-links).

## Alert

`Alert.alert(title, message?, buttons?, options?)` shows the system's alert: `UIAlertController` on iOS,
the system dialog on Android. Without buttons, it has an OK one.

```ts
import { Alert } from 'vue'

Alert.alert('Delete the photo?', "It can't be undone.", [
  { text: 'Cancel', style: 'cancel' },
  { text: 'Delete', style: 'destructive', onPress: deletePhoto },
])
```

| Button field | Description                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------- |
| `text`       | what it says                                                                                |
| `style`      | `'default'`, `'cancel'` (bold on iOS, Android's dismissive button) or `'destructive'` (red) |
| `onPress`    | runs when it's pressed; it can be async                                                     |

On Android, a tap outside the alert or back dismisses it, unless `{ cancelable: false }`: that runs
the cancel button's `onPress`, and the options' `onDismiss`, as does an alert that goes away without a
button (on iOS, when the modal it's over closes). More than three buttons show as a list under the
message.

`Alert.alert` returns a promise that resolves once the alert closes and the pressed button's `onPress`
has finished, an async one included; it rejects with `ERR_UNAVAILABLE` when there's no screen to show
the alert on (the app is closing). An error in `onPress` goes to the error screen, as an event
handler's does: catch it in `onPress` to handle it.

```ts
await Alert.alert('Delete the photo?', undefined, [
  { text: 'Cancel', style: 'cancel' },
  { text: 'Delete', style: 'destructive', onPress: () => api.deletePhoto(id) },
])
router.back() // once the photo is deleted, or the alert cancelled
```

## SplashScreen

The splash screen (`splash` in [`nativue.config.ts`](app-config.md)) stays until the first screen has
rendered. To keep it until the screen has its data, call `preventAutoHide()` before the app renders,
in `src/app.ts` or the root layout's `<script setup>`, then `hide()`:

```ts
import { SplashScreen } from 'vue'

SplashScreen.preventAutoHide()

await loadSession()
SplashScreen.hide()
```

Call `hide()` even when loading fails, or the app stays behind the splash screen. In development,
an error shows over it.

## Appearance

The system's light or dark appearance:

```ts
import { Appearance, useColorScheme } from 'vue'

const colorScheme = useColorScheme() // a ref: 'light' | 'dark', follows the system live

Appearance.getColorScheme() // 'light' | 'dark', right now
const stop = Appearance.addChangeListener((colorScheme) => {
  // …
})
stop() // removes the listener
```

See [Styling](styling.md#dark-mode).

## Keyboard

```ts
Keyboard.dismiss() // closes the keyboard
```

To keep fields visible above the keyboard, see
[`ScrollView`](components/scroll-view.md#the-keyboard) and
[`KeyboardAvoidingView`](components/keyboard-avoiding-view.md).

## AccessibilityInfo

```ts
AccessibilityInfo.isScreenReaderEnabled() // VoiceOver or TalkBack is on
AccessibilityInfo.isReduceMotionEnabled()
AccessibilityInfo.announce('Saved')
```

See [Accessibility](accessibility.md).

## Dimensions

```ts
import { Dimensions, useWindowDimensions } from 'vue'

const { width, height } = Dimensions.get('window') // in points, right now
const window = useWindowDimensions() // a ref: follows rotation and split view
```

`Dimensions.get` reads the size once; use `useWindowDimensions()` in templates and `computed`s so
they update when the window is resized. For layouts, prefer flexbox and percentages.

`useSafeAreaInsets()` gives the safe area's insets of the screen it's in, also as a ref: see
[SafeAreaView](components/safe-area-view.md#the-insets-as-numbers).

## Timers

`setTimeout`, `clearTimeout`, `setInterval` and `clearInterval`, as on the web. No import needed.

## Logging

`console` works as on the web: `log`, `info` (blue in the terminal), `debug` (gray), `warn` (yellow),
`error` (red), `trace` (with the stack), `table`, `group`/`groupCollapsed`/`groupEnd` (indented) and
`assert`. Objects are formatted as in Node, and `%s`, `%d`, `%i`, `%f`, `%o`, `%O` and `%c` work.

While `npm run dev` runs, what the app prints shows in its terminal, each line marked `ios` or
`android`, with stacks pointing at your files. It also goes to Xcode's console and Logcat, with its
level.

### In release builds

A release build leaves out calls to `console.log`, `info`, `debug`, `trace`, `table`,
`dir` and `group`/`groupCollapsed`/`groupEnd`, written as `console.log(...)` or
`globalThis.console.log(...)`: they aren't in the bundle, so they cost nothing and leak nothing. One
reached another way (`const { log } = console`) stays. An argument that does something still runs:
`console.log(cart.save())` still saves. `warn`, `error` and `assert` stay, for problems in the field,
and go to the device's log: on iOS with their text private, on Android readable to anyone with the
device and USB debugging on. Don't log tokens or passwords at those levels either.

Long arrays, objects and strings are cut, as in Node: after 100 items and 10,000 characters.

`time`, `count`, `dir`, `clear` and `profile` (and their pairs) are accepted and do nothing.

## Native functions

Packages with native code, and the app's own in `native/`, expose functions to JavaScript; see
[Writing a package with native code](packages.md#writing-a-package-with-native-code) and
[Native code in your app](packages.md#native-code-in-your-app).

```ts
import { requireNativeFunction } from 'vue'

const isAvailable = requireNativeFunction<() => boolean>('camera.isAvailable')
```
