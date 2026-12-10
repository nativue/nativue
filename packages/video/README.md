# @nativue/video

Video playback in [nativue](https://github.com/nativue/nativue) apps, with the system's controls,
fullscreen and picture in picture: AVPlayer on iOS, Media3 (ExoPlayer) on Android.

```sh
npm install @nativue/video
```

Then rebuild the app (`npm run ios`, `npm run android`): its native code is linked when the app is
built.

```vue
<script setup lang="ts">
import { useVideoPlayer, VideoView } from '@nativue/video'

const player = useVideoPlayer('https://example.com/video.mp4', (player) => {
  player.loop = true
  player.play()
})
</script>

<template>
  <VideoView :player="player" :style="{ width: '100%', aspectRatio: 16 / 9 }" />
  <Button
    :title="player.playing ? 'Pause' : 'Play'"
    @press="player.playing ? player.pause() : player.play()"
  />
</template>
```

The player and the view are apart: the player plays (also without a view, for its sound), the view
shows it. Like other native views, `<VideoView>` is sized by its style.

## Sources

An `https://` URL (an MP4, an HLS `.m3u8` stream), or a file on the device (`file://`, as
`@nativue/file-system` and `@nativue/image-picker` give). `{ uri, headers }` sends headers with the
requests (a token). A video imported into the app's code isn't supported: the bundle would carry it
as text.

## The player

`useVideoPlayer(source, setup?)` makes a player that's released when the component unmounts;
`createVideoPlayer(source)` makes one you `release()` yourself.

| State (reactive, read-only) |                                                                        |
| --------------------------- | ---------------------------------------------------------------------- |
| `playing`                   | whether it's playing                                                   |
| `status`                    | `'idle'`, `'loading'` (opening, buffering), `'readyToPlay'`, `'error'` |
| `error`                     | why it can't play, while `status` is `'error'`                         |
| `duration`                  | in seconds, once the source is ready                                   |

| Option (read and set)     |                                                                        |
| ------------------------- | ---------------------------------------------------------------------- |
| `currentTime`             | in seconds, updated every `timeUpdateEventInterval`; setting it seeks  |
| `loop`                    | starts over at the end                                                 |
| `muted`                   | a muted player leaves other apps' sound (music) playing                |
| `volume`                  | from 0 to 1                                                            |
| `playbackRate`            | 1 is normal speed; above 0                                             |
| `timeUpdateEventInterval` | seconds between `currentTime` updates while it plays (1); 0 stops them |

| Method                         |                                                                                                     |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| `play()`, `pause()`            |                                                                                                     |
| `replay()`                     | from the start                                                                                      |
| `seekBy(seconds)`              | forward, or back with a negative number                                                             |
| `replace(source)`              | another source; it plays if this one was playing                                                    |
| `addListener(event, listener)` | `playingChange`, `statusChange`, `timeUpdate`, `playToEnd`; returns a function that stops listening |
| `release()`                    | stops it and frees it                                                                               |

It plays with the ring/silent switch on silent, as a video player's sound should.

## `<VideoView>`

| Prop                     |                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------- |
| `player`                 | the player it shows                                                                |
| `nativeControls`         | the system's controls: play, the timeline, fullscreen (on by default)              |
| `contentFit`             | `'contain'` (whole, the default), `'cover'` (fills, cropped), `'fill'` (stretched) |
| `allowsPictureInPicture` | keeps playing in a corner over other apps; needs the plugin's `pictureInPicture`   |

`@fullscreen-enter` and `@fullscreen-exit` fire when its fullscreen opens and closes. On Android, the
controls' fullscreen button covers the screen, the system bars hidden; back leaves it.

## Picture in picture

```ts
// nativue.config.ts
import video from '@nativue/video/plugin'

export default defineConfig({
  plugins: [video({ pictureInPicture: true })],
})
```

Then `<VideoView allows-picture-in-picture>`:

- iOS: the controls get a picture in picture button, and the video goes on in a corner when the user
  leaves the app. The plugin adds the audio background mode, which this needs; the sound also plays in
  the background.
- Android 8+: the video goes on in a corner when the user leaves the app (home, recents) while it
  plays. Android shrinks the whole app into that window, so the video covers it until the window goes;
  closing the window stops it. Before Android 12, opening another app from this one (a link, the share
  sheet) does it too. The plugin lets the app's activity do picture in picture.

With several such videos playing, the one that started last goes to the window.
