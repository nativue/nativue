# @nativue/localization

The user's languages, region, time zone and clock setting, in a
[nativue](https://github.com/nativue/nativue) app.

```sh
npm install @nativue/localization
```

Then rebuild the app (`npm run ios`, `npm run android`): its native code is linked when the app is
built.

```ts
import { Localization } from '@nativue/localization'

const { locales, region, timeZone, uses24HourClock } = Localization.get()

locales[0].languageCode // 'pt': pick the app's translations
region // 'BR': formats, currency and units
timeZone // 'America/Sao_Paulo'
uses24HourClock // true: 14:00 rather than 2:00 PM
```

`get()` reads the settings each time: the time zone changes when the user travels, and on Android
the language can change while the app runs. Read again when the app comes back to the front
(`addNativeListener('app.state', ...)`) if you keep them.

## The settings

| Field             |                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------- |
| `locales`         | the user's languages, preferred first: `{ languageTag, languageCode, regionCode }` |
| `region`          | the region in the system's settings (`'BR'`), or `null`                            |
| `timeZone`        | the IANA time zone: `'America/Sao_Paulo'`                                          |
| `uses24HourClock` | the system's clock setting                                                         |

`languageTag` is BCP 47 (`'pt-BR'`, `'zh-Hans-CN'`); `regionCode` is `null` when the language has
none (`'en'`).

## Permissions

None.
