# SectionList

A [`FlatList`](flat-list.md) grouped in sections, each with a header (and a footer, if you want one):
contacts by letter, settings by group, messages by day. It renders only the rows near the visible area,
headers included, and a section's header stays at the top of the list while the section scrolls by.

```vue
<script setup lang="ts">
const sections = [
  { letter: 'A', data: [{ name: 'Ada' }, { name: 'Alan' }] },
  { letter: 'B', data: [{ name: 'Bruno' }] },
]
</script>

<template>
  <SectionList :sections="sections" :key-extractor="(contact) => contact.name" :style="{ flex: 1 }">
    <template #section-header="{ section }">
      <Text>{{ section.letter }}</Text>
    </template>
    <template #item="{ item }">
      <Text>{{ item.name }}</Text>
    </template>
  </SectionList>
</template>
```

A section is any object with a `data` array: its other fields (`letter` here) reach the slots, typed.
`item` (and the `key-extractor`'s argument) has the type of `data`'s elements.

A section's `key`, if it has one, keeps its rows' keys when sections are added or moved; without one,
its rows are keyed by its position, and those after an inserted section render again.

## Props

| Prop                     | Type                                | Default   | Description                                                   |
| ------------------------ | ----------------------------------- | --------- | ------------------------------------------------------------- |
| `sections`               | `{ data: Item[] }[]`                | required  | the sections, each with its items                             |
| `key-extractor`          | `(item, index) => string \| number` | the index | a stable key per item within its section                      |
| `sticky-section-headers` | `boolean`                           | `true`    | a section's header stays at the top while the section scrolls |
| `style`                  | `Style`                             |           | the list's own style; give it a bounded size, like `flex: 1`  |

Other attributes go to the underlying [`ScrollView`](scroll-view.md), as on a `FlatList`: `refreshing`
and `@refresh` add pull to refresh.

## Slots

| Slot              | Receives                   | Shows                                       |
| ----------------- | -------------------------- | ------------------------------------------- |
| `#item`           | `{ item, index, section }` | one row; `index` is within its section      |
| `#section-header` | `{ section }`              | above each section's rows                   |
| `#section-footer` | `{ section }`              | below each section's rows                   |
| `#header`         |                            | above the whole list                        |
| `#footer`         |                            | below the whole list                        |
| `#empty`          |                            | instead of the rows, when there are no rows |

A sticky header is drawn over the list: give it a background, or the rows show through.
It pins at the top of the list's own frame: place the list below the navigation bar, not under it with
`content-inset-adjustment-behavior`.
Its `style`'s padding scrolls with the rows; give padding there, not in a `class`, which sizes the
frame around the list.

## Scrolling from code

Its template ref (`SectionListMethods`) has a ScrollView's `scrollTo` and `scrollToEnd`, and
`scrollToLocation({ sectionIndex, itemIndex?, animated? })`, which brings that item, or without
`itemIndex` the section's header, to the top (an item, below its section's pinned header):

```ts
const list = useTemplateRef<SectionListMethods>('list')

list.value?.scrollToLocation({ sectionIndex: 3 }) // the D's
```
