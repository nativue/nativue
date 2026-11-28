# StatusBar

Sets the status bar's icons, or hides it, while its screen is focused: a screen with a dark photo at
the top asks for light icons, and the previous screen's come back when it's left. It renders nothing.

```vue
<template>
  <StatusBar style="light" />
  <Image :source="cover" :style="{ height: 320 }" />
</template>
```

Without one, the icons follow the screen's color scheme: dark in light mode, light in dark mode.
With several on screen, the last one mounted wins: a screen's over its layout's.

## Props

| Prop     | Type                          | Description                                                                        |
| -------- | ----------------------------- | ---------------------------------------------------------------------------------- |
| `style`  | `'auto' \| 'light' \| 'dark'` | `'light'`: light icons, for dark backgrounds. `'auto'` (default) follows the theme |
| `hidden` | `boolean`                     | hides the status bar; on Android a swipe from the top shows it for a moment        |
