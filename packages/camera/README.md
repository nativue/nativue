# @nativue/camera

A camera preview in [nativue](https://github.com/nativue/nativue) apps: photos, videos and barcode
scanning, with AVFoundation on iOS and CameraX (with ML Kit for barcodes) on Android.

```sh
npm install @nativue/camera
```

Then rebuild the app (`npm run ios`, `npm run android`): its native code is linked when the app is
built.

```vue
<script setup lang="ts">
import { ref, usePermission, useTemplateRef } from 'vue'
import { Camera, CameraView, type CameraViewMethods } from '@nativue/camera'

const { permission, request } = usePermission(Camera.getPermission, Camera.requestPermission)
const camera = useTemplateRef<CameraViewMethods>('camera')
const photo = ref('')

async function takePicture() {
  const picture = await camera.value!.takePicture() // { uri, width, height }

  photo.value = picture.uri
}
</script>

<template>
  <CameraView v-if="permission?.granted" ref="camera" class="flex-1" facing="back" />
  <Pressable v-else @press="request"><Text>Allow the camera</Text></Pressable>
</template>
```

`<CameraView>` doesn't ask for the permission: render it once it's granted. It's sized by its style
and fills it, cropping the camera's picture; photos are cropped the same way on Android, and keep the
camera's whole picture on iOS.

## Props

| Prop            | Default     |                                                                        |
| --------------- | ----------- | ---------------------------------------------------------------------- |
| `facing`        | `'back'`    | `'back'` or `'front'`                                                  |
| `flash`         | `'off'`     | for photos: `'off'`, `'on'` or `'auto'`                                |
| `torch`         | `false`     | the flashlight, on while it's `true`                                   |
| `zoom`          | `0`         | from `0`, the widest, to `1`, the most it zooms (10× at most on iOS)   |
| `mode`          | `'picture'` | `'picture'` for `takePicture`, `'video'` for `recordVideo`             |
| `active`        | `true`      | `false` stops the camera and keeps the view, for a screen out of sight |
| `barcode-types` | `[]`        | the codes `@barcode-scanned` reports: `'qr'`, `'ean13'`... (see below) |

The camera also stops while the view is off screen (a screen pushed over it) and while the app is in
the background.

## Events

- `@ready`: the preview shows.
- `@mount-error="({ message }) => ..."`: the camera can't start: no camera (an iOS simulator, a
  missing front camera) or the permission isn't granted; on iOS, also when the camera stops with an
  error.
- `@barcode-scanned="(barcode) => ..."`: a code of `barcode-types` is in the preview, again for every
  frame it's in, many times a second: keep the last one, or stop scanning (`:barcode-types="[]"`)
  once you have one.

```ts
interface ScannedBarcode {
  type: BarcodeType // 'qr', 'ean13'...
  data: string // what it holds, as text
  bounds: { x: number; y: number; width: number; height: number } // in the view's points
  cornerPoints: { x: number; y: number }[] // a code at an angle isn't a rectangle
}
```

Barcode types: `aztec`, `codabar` (iOS 15.4+), `code39`, `code93`, `code128`, `datamatrix`, `ean8`,
`ean13`, `itf14`, `pdf417`, `qr`, `upc_a`, `upc_e`. iOS reads a UPC-A as an EAN-13 starting with
`0`: with `upc_a` asked for, it's reported as `upc_a`, without that `0`.

## Methods

A ref to `<CameraView>` has:

- `takePicture()`, in `'picture'` mode: a JPEG in the app's cache, `{ uri, width, height }`, its size
  as shown. Front camera photos are mirrored, as the preview is.
- `recordVideo({ maxDuration, mute })`, in `'video'` mode: resolves `{ uri }` once it stops, with
  `stopRecording()`, after `maxDuration` seconds, or when the view goes away. An MP4 on Android, a
  QuickTime movie on iOS. It records sound when the microphone permission is granted
  (`Camera.requestMicrophonePermission`) and `mute` isn't set.
- `stopRecording()`.

They reject with `ERR_UNAVAILABLE` when the camera isn't running, or is in the other mode. The files
are in the app's cache, which the system may empty: copy what must stay, with
[`@nativue/file-system`](../file-system/README.md).

## Permissions

iOS shows a text when it asks for the camera and the microphone: say what they're for, in
`nativue.config.ts` (Apple's review reads them):

```ts
import camera from '@nativue/camera/plugin'

export default defineConfig({
  plugins: [
    camera({
      cameraPermission: 'Scans the QR code on your ticket',
      microphonePermission: 'Records the sound of your videos',
    }),
  ],
})
```

`microphonePermission: false` leaves Android's microphone permission out, for an app that records no
video sound (or no video).

| Permission                                   | Platform | When                                         |
| -------------------------------------------- | -------- | -------------------------------------------- |
| `NSCameraUsageDescription` (the prompt text) | iOS      | always: `cameraPermission`, or a default     |
| `NSMicrophoneUsageDescription`               | iOS      | always: `microphonePermission`, or a default |
| `CAMERA`                                     | Android  | always                                       |
| `RECORD_AUDIO`                               | Android  | unless `microphonePermission: false`         |

Android declares the camera as not required, so the app still installs on a device without one.

## Size

Android's barcode scanning uses ML Kit's model, bundled in the app (about 2.4 MB), so it
scans offline and without Google Play services.
