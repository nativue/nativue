# TextInput

A single-line text field. Bind it with `v-model`:

```vue
<script setup lang="ts">
import { ref } from 'vue'

const email = ref('')
</script>

<template>
  <TextInput
    v-model="email"
    placeholder="Email"
    keyboard-type="email-address"
    :style="styles.input"
    :focused-style="styles.inputFocused"
    @submit-editing="signIn"
  />
</template>
```

`v-model` takes the web's modifiers:

| Modifier         | The model gets                                                     |
| ---------------- | ------------------------------------------------------------------ |
| `v-model.trim`   | the text without surrounding spaces                                |
| `v-model.number` | a number when the text parses as one (`parseFloat`), else the text |
| `v-model.lazy`   | the text when editing ends (focus leaves or return), not per key   |

## Props

| Prop                     | Type                                                                                                                                                             | Description                                                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v-model`                | `string`                                                                                                                                                         | the text, kept in sync both ways                                                                                                                          |
| `value`                  | `string`                                                                                                                                                         | the text, without `v-model`: pair it with `@change-text`                                                                                                  |
| `placeholder`            | `string`                                                                                                                                                         | shown while empty                                                                                                                                         |
| `placeholder-text-color` | `string`                                                                                                                                                         | the placeholder's color; without it, the system's, light or dark with the phone                                                                           |
| `keyboard-type`          | `'default' \| 'numeric' \| 'decimal-pad' \| 'email-address' \| 'phone-pad' \| 'url'`                                                                             | which keyboard opens                                                                                                                                      |
| `secure-text-entry`      | `boolean`                                                                                                                                                        | hides the text, for passwords                                                                                                                             |
| `auto-capitalize`        | `'none' \| 'sentences' \| 'words' \| 'characters'`                                                                                                               | which letters start capitalized; `sentences` by default, `none` with the `email-address` and `url` keyboards                                              |
| `auto-correct`           | `boolean`                                                                                                                                                        | autocorrection; on by default, off with the `email-address` and `url` keyboards on iOS                                                                    |
| `auto-complete`          | `'off' \| 'email' \| 'name' \| 'given-name' \| 'family-name' \| 'username' \| 'current-password' \| 'new-password' \| 'one-time-code' \| 'tel' \| 'postal-code'` | what the system autofills: a saved password for `current-password`, a strong one for `new-password`; `off` turns it off on Android, iOS may still suggest |
| `return-key-type`        | `'done' \| 'go' \| 'next' \| 'search' \| 'send'`                                                                                                                 | what the return key says; `next` keeps the keyboard up (see [Forms](#forms))                                                                              |
| `disabled`               | `boolean`                                                                                                                                                        | can't be edited                                                                                                                                           |
| `style`                  | `Style`                                                                                                                                                          | box and text styles (`color`, `fontSize`...)                                                                                                              |
| `focused-style`          | `Style`                                                                                                                                                          | merged over `style` while the field has focus                                                                                                             |

## Events

| Event             | Payload  | Fires                                    |
| ----------------- | -------- | ---------------------------------------- |
| `@change-text`    | `string` | on every change, with the new text       |
| `@submit-editing` | `string` | when the keyboard's return key is tapped |
| `@focus`          |          | when the field gains focus               |
| `@blur`           |          | when the field loses focus               |

## Methods

Through a template ref, typed with `TextInputMethods`:

| Method    | Does                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `focus()` | focuses the field, opening the keyboard                                                                                                              |
| `blur()`  | ends editing, closing the keyboard                                                                                                                   |
| `clear()` | empties the field, even mid-typing, and its `v-model` right away (`@change-text` gets `''`); a value set in the same tick wins, reported like typing |

## Forms

`return-key-type="next"` keeps the keyboard up when return is tapped: focus the next field from
`@submit-editing`. The last field's return key closes the keyboard.

```vue
<script setup lang="ts">
import { ref, useTemplateRef, type TextInputMethods } from 'vue'

const email = ref('')
const password = ref('')
const passwordInput = useTemplateRef<TextInputMethods>('passwordInput')
</script>

<template>
  <TextInput
    v-model="email"
    keyboard-type="email-address"
    auto-complete="email"
    return-key-type="next"
    @submit-editing="passwordInput?.focus()"
  />
  <TextInput
    ref="passwordInput"
    v-model="password"
    secure-text-entry
    auto-complete="current-password"
    return-key-type="go"
    @submit-editing="signIn"
  />
</template>
```

## Keyboard

- A tap outside the field, inside a `ScrollView`, closes the keyboard (see
  [`keyboard-should-persist-taps`](scroll-view.md#props)). `Keyboard.dismiss()` closes it from code.
- To keep the field visible above the keyboard, use a `ScrollView` with
  [`automatically-adjust-keyboard-insets`](scroll-view.md#the-keyboard), or a
  [`KeyboardAvoidingView`](keyboard-avoiding-view.md).
- `decimal-pad` takes one decimal separator, `.` or `,`, whichever the keyboard shows in the user's
  language: turn the text into a number with either one, e.g. `Number(text.replace(',', '.'))`.
- With `secure-text-entry` on Android, `phone-pad` becomes a number pad: `+`, `*` and `#` can't be
  typed.

With Tailwind, `focus:` and `disabled:` variants style those states:
`class="border-slate-200 focus:border-brand"`, and `placeholder:` sets the placeholder's color:
`class="placeholder:text-slate-400 dark:placeholder:text-slate-500"`.
