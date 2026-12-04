# @nativue/symbols

Each platform's own icons in a nativue app: an [SF Symbol](https://developer.apple.com/sf-symbols/) on
iOS, a [Material Symbol](https://fonts.google.com/icons) on Android. The app looks native on both
without drawing a single icon.

```sh
npm install @nativue/symbols
npm run ios        # or npm run android: the package has native code
```

## In a screen

```vue
<script setup lang="ts">
import { SystemIcon } from '@nativue/symbols'
</script>

<template>
  <SystemIcon :name="{ ios: 'bell', android: 'notifications' }" :size="20" color="#0E9F84" />
</template>
```

| Prop     | Type                           | Default          |                                                                                             |
| -------- | ------------------------------ | ---------------- | ------------------------------------------------------------------------------------------- |
| `name`   | `{ ios, android }` or a string | required         | each platform's name, from the SF Symbols app and fonts.google.com/icons; a string for both |
| `size`   | number                         | `24`             | points, square                                                                              |
| `color`  | a color                        | the text's color |                                                                                             |
| `weight` | `'ultralight'` … `'black'`     | `'regular'`      | as `fontWeight`'s names; Material Symbols stop at bold                                      |
| `fill`   | boolean                        | `false`          | Android's filled form; on iOS, name it: `heart.fill`                                        |

The icon is hidden from screen readers: name what it's in, e.g. `aria-label` on its `Pressable`.

Names are typed: `ios` takes SF Symbols' (`SFSymbol`), `android` Material Symbols' (`MaterialSymbol`),
and a single string one both have (`SharedSymbol`, e.g. `'star'`). A shared name can be a different
icon on each platform (`bubble` is a speech bubble on iOS, not on Android): check both. An SF Symbol newer than the
phone's iOS, or a Material Symbol an Android release font left out, shows nothing and warns in the
console (`nativue logs`).

## Tab bars and headers

```ts
import { systemIcon } from '@nativue/symbols'

tabBarIcon: systemIcon({ ios: 'house', android: 'home' })
headerRight: [
  {
    title: 'Share',
    icon: systemIcon({ ios: 'square.and.arrow.up', android: 'share' }),
    onPress: share,
  },
]
```

`systemIcon(name, { fill, weight })`: the options are Android's, as iOS's bars size and weigh symbols
themselves.

## The Android font

Android has no icons of its own: the package's plugin, applied once it's installed, adds Google's
Material Symbols Outlined font to the app. The package ships it in `font/`, downloaded from
[google/material-design-icons](https://github.com/google/material-design-icons/tree/master/variablefont)
at the commit in `font/source.json`, with each file's SHA-256.

- Debug builds get the whole font, about 10 MB, so any icon shows on save.
- Release builds get a copy with only the icons the app's code names, a few KB: the production bundle
  (`bundleRelease` runs it) writes it to `android/app/src/release/assets`, over the whole one.

For that, write each Android name whole, in quotes: `android: 'home'`, or
`favorited ? 'favorite' : 'heart_broken'`. A name built from parts (`` `${kind}_alert` ``) or loaded from
a server isn't found, and shows nothing in release builds. An app naming more than 800 icons keeps the
whole font.

Fill and weight need Android 8 or later; before it, icons show outlined at the regular weight.

The release font goes to the `release` build type. Other build types that aren't debuggable (a
`staging`) keep the whole font. After removing the package, delete
`android/app/src/release/assets/material_symbols.*`: prebuild leaves that folder to the production
bundle.

## Updating the font

Take the commit of Google's latest "Update Symbols" in `variablefont/`, then:

```sh
npm run update-font -w @nativue/symbols -- <full commit sha>
```

It downloads the font and its codepoints at that commit, records their SHA-256 (the tests check
them), and regenerates `src/names.ts`, the names' types. Run it on a Mac with the latest macOS: the SF
Symbols names come from the list macOS keeps for itself. `npm run generate-types -w @nativue/symbols`
regenerates only the types, after a macOS update.
