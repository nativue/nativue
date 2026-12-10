# @nativue/audio

Sound playback and microphone recording in [nativue](https://github.com/nativue/nativue) apps:
AVPlayer and AVAudioRecorder on iOS, Media3 (ExoPlayer) and MediaRecorder on Android.

```sh
npm install @nativue/audio
```

Then rebuild the app (`npm run ios`, `npm run android`): its native code is linked when the app is
built.

```vue
<script setup lang="ts">
import { useAudioPlayer } from '@nativue/audio'
import ding from './ding.mp3'

const player = useAudioPlayer(ding)
</script>

<template>
  <Button title="Ding" @press="player.replay()" />
</template>
```

## Sources

A sound imported into the app's code (`import ding from './ding.mp3'`, for short sounds: the bundle
carries it), an `https://` URL (an MP3, an AAC, a live HLS `.m3u8` stream), or a file on the device
(`file://`, as recordings and `@nativue/file-system` give). `{ uri, headers }` sends headers with
the requests (a token).

For TypeScript to know sound imports, reference the package's types in `src/env.d.ts`:

```ts
/// <reference types="@nativue/audio/client" />
```

## The player

`useAudioPlayer(source, setup?)` makes a player that's released when the component unmounts;
`createAudioPlayer(source)` makes one you `release()` yourself.

| State (reactive, read-only) |                                                                        |
| --------------------------- | ---------------------------------------------------------------------- |
| `playing`                   | whether it's playing                                                   |
| `status`                    | `'idle'`, `'loading'` (opening, buffering), `'readyToPlay'`, `'error'` |
| `error`                     | why it can't play, while `status` is `'error'`                         |
| `duration`                  | in seconds, once the source is ready; 0 for a live stream              |

| Option (read and set)     |                                                                        |
| ------------------------- | ---------------------------------------------------------------------- |
| `currentTime`             | in seconds, updated every `timeUpdateEventInterval`; setting it seeks  |
| `loop`                    | starts over at the end                                                 |
| `muted`                   |                                                                        |
| `volume`                  | from 0 to 1                                                            |
| `playbackRate`            | 1 is normal speed; above 0                                             |
| `timeUpdateEventInterval` | seconds between `currentTime` updates while it plays (1); 0 stops them |

| Method                         |                                                                                                     |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| `play()`, `pause()`            | play from the end starts over                                                                       |
| `replay()`                     | from the start                                                                                      |
| `seekBy(seconds)`              | forward, or back with a negative number                                                             |
| `replace(source)`              | another source; it plays if this one was playing                                                    |
| `addListener(event, listener)` | `playingChange`, `statusChange`, `timeUpdate`, `playToEnd`; returns a function that stops listening |
| `release()`                    | stops it and frees it                                                                               |

## Recording

```vue
<script setup lang="ts">
import { useAudioPlayer, useAudioRecorder } from '@nativue/audio'

const recorder = useAudioRecorder()
const player = useAudioPlayer(null)

async function stop() {
  player.replace(await recorder.stop())
}
</script>

<template>
  <Button v-if="!recorder.isRecording" title="Record" @press="recorder.record()" />
  <Button v-else title="Stop" @press="stop()" />
  <Text>{{ recorder.currentTime.toFixed(1) }} s</Text>
</template>
```

`useAudioRecorder()` makes a recorder that's released when the component unmounts; `new AudioRecorder()`
makes one you `release()` yourself. It records the microphone into an AAC `.m4a` file in the app's
cache folder: move it with `@nativue/file-system` to keep it.

| Member           |                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `isRecording`    | reactive                                                                                     |
| `currentTime`    | reactive: seconds recorded, updated every half second                                        |
| `uri`            | reactive: the last recording's file (`file://`), once stopped                                |
| `await record()` | starts a recording, or resumes a paused one; asks for the microphone first, if not asked yet |
| `pause()`        | until `record()` again, in the same file                                                     |
| `await stop()`   | finishes it: its file, or `null` if nothing was recorded                                     |
| `release()`      | stops it and frees it, keeping its files                                                     |

`record()` rejects with `ERR_PERMISSION_DENIED` without the permission. To show it before
recording, `getRecordingPermission()` and `requestRecordingPermission()` go with `usePermission`.

## The audio mode

```ts
import { setAudioMode } from '@nativue/audio'

setAudioMode({ interruptionMode: 'mixWithOthers', playsInSilentMode: false })
```

| Option              |                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| `playsInSilentMode` | iOS: plays with the ring/silent switch on silent (true by default)                                     |
| `interruptionMode`  | `'doNotMix'` (the default) stops other apps' sound, such as music; `'mixWithOthers'` plays over it     |
| `playsInBackground` | keeps playing (and, on iOS, recording) with the app in the background; false (the default) pauses them |

## The plugin

```ts
// nativue.config.ts
import audio from '@nativue/audio/plugin'

export default defineConfig({
  plugins: [audio({ microphonePermission: 'Records your voice notes', background: true })],
})
```

| Option                 |                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `microphonePermission` | the text iOS shows when it asks for the microphone; `false` leaves Android's microphone permission out |
| `background`           | iOS's audio background mode, for `playsInBackground`                                                   |

Long playback in the background on Android (a music app) needs a media service, not included: the
system may stop the app after a while.
