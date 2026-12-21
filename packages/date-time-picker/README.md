# @nativue/date-time-picker

The system's date and time pickers in [nativue](https://github.com/nativue/nativue) apps:
`UIDatePicker` on iOS, the platform's date and time dialogs on Android. Both follow the device's
language, its 24-hour setting and light or dark mode.

```sh
npm install @nativue/date-time-picker
```

Then rebuild the app (`npm run ios`, `npm run android`): its native code is linked when the app is
built.

## `<DateTimePicker>`

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { DateTimePicker } from '@nativue/date-time-picker'

const now = new Date()
const date = ref(now)
</script>

<template>
  <DateTimePicker v-model="date" mode="datetime" :minimum-date="now" />
</template>
```

On iOS it's a `UIDatePicker`. On Android it's a field that shows the value as the device writes it,
a button for the date and one for the time, and a tap opens that part's dialog. The model changes
when the user picks; on Android, when they confirm the dialog.

It sizes itself: `class` and `style` place it (margins, `alignSelf`), and its width when `display`
is `inline` or `spinner`.

| Prop              |                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------- |
| `v-model`         | a `Date`                                                                                                   |
| `mode`            | `'date'` (default), `'time'` or `'datetime'`                                                               |
| `display`         | iOS: `'compact'` (default), a button that opens a calendar or a clock; `'inline'`; `'spinner'`, the wheels |
| `minimum-date`    | a `Date`; on Android, the dialogs bound the date, and a time picked past it comes back at the bound        |
| `maximum-date`    | a `Date`, the same way                                                                                     |
| `minute-interval` | iOS: the minutes it offers, every this many (a divisor of 60)                                              |
| `disabled`        | shown, not changeable                                                                                      |

## `openDateTimePicker`

Asks for a date or a time from code, from a button of your own: the dialogs on Android (for
`'datetime'`, the date's, then the time's), a sheet with Cancel and Done on iOS. It resolves the
`Date` picked, or `null` when the user canceled.

```ts
import { openDateTimePicker } from '@nativue/date-time-picker'

const date = await openDateTimePicker({
  value: new Date(), // where it starts, now by default
  mode: 'date', // 'date', 'time' or 'datetime'
  minimumDate,
  maximumDate,
  minuteInterval: 5, // iOS
})
if (date) save(date)
```
