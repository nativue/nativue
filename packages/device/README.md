# @nativue/device

The app's version and build, and the device's model, in a [nativue](https://github.com/nativue/nativue)
app.

```sh
npm install @nativue/device
```

Then rebuild the app (`npm run ios`, `npm run android`): its native code is linked when the app is
built.

```ts
import { Device } from '@nativue/device'

Device.appVersion // '1.2.0'
Device.buildNumber // '12'
```

The system's version is core's `Platform.Version` (`'18.2'` on iOS, the API level on Android).

## The fields

Read once, when the app starts: they don't change while it runs.

| Field           | iOS                                     | Android                         |
| --------------- | --------------------------------------- | ------------------------------- |
| `appVersion`    | `CFBundleShortVersionString`: `'1.2.0'` | `versionName`: `'1.2.0'`        |
| `buildNumber`   | `CFBundleVersion`: `'12'`               | `versionCode`, as text: `'12'`  |
| `applicationId` | the bundle identifier                   | the application id              |
| `manufacturer`  | `'Apple'`                               | `'Google'`, `'samsung'`...      |
| `model`         | the identifier: `'iPhone17,1'`          | the marketing name: `'Pixel 9'` |
| `isEmulator`    | the simulator                           | Android Studio's emulators      |

`appVersion` and `buildNumber` are `version` and `buildNumber` in `nativue.config.ts`.

iOS has no API for a model's marketing name ("iPhone 16 Pro"): map the identifier yourself if you
show it, for example in a support email.

## Permissions

None.
