# SafeAreaView

Keeps its content clear of the status bar, the notch, the home indicator and the navigation bar:
it pads itself by those areas, and updates when they change (rotation, a call bar).

```vue
<SafeAreaView :style="{ flex: 1, backgroundColor: '#ffffff' }">
  <Text>Never under the notch.</Text>
</SafeAreaView>
```

Its background still fills the whole area, under the bars. Padding in its style is replaced by the
safe area's: put a `View` with padding inside it.

Screens inside a `Stack` or `Tabs` already start below the header and above the tab bar. For
scrolling content, `content-inset-adjustment-behavior="automatic"` on a
[`ScrollView`](scroll-view.md) lets content scroll under the bars while keeping its edges reachable.

## Some edges

`edges` pads only those: a tab's list that runs under the tab bar, below the status bar. The edges
left out have no padding either.

```vue
<SafeAreaView :edges="['top']" :style="{ flex: 1 }">
  <ScrollView>…</ScrollView>
</SafeAreaView>
```

## The insets as numbers

`useSafeAreaInsets()` (from `vue`) gives the insets of the screen it's used in, in points, live:
`{ top, right, bottom, left }`. Below a header, the top is 0; in a tab, the bottom counts the tab bar
when the screen runs under it. Outside a `Stack` or `Tabs`, they're the window's. Inside a `<Modal>`,
they're its screen's: pad a full-screen modal's content with a `SafeAreaView`.

```vue
<script setup lang="ts">
import { useSafeAreaInsets } from 'vue'

const insets = useSafeAreaInsets()
</script>

<template>
  <Pressable :style="{ position: 'absolute', right: 20, bottom: insets.bottom + 16 }">…</Pressable>
</template>
```

## Props

| Prop    | Type                                         | Description                            |
| ------- | -------------------------------------------- | -------------------------------------- |
| `edges` | `('top' \| 'right' \| 'bottom' \| 'left')[]` | the edges it pads; all four without it |
| `style` | `Style`                                      |                                        |
