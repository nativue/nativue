<script setup lang="ts">
import { computed, StyleSheet, useTemplateRef, type SectionListMethods } from 'vue'
import { Stack } from '@nativue/core/router'
import { colors, radius, spacing } from '@/lib/theme'

const NAMES = [
  'Ada',
  'Alan',
  'Alice',
  'Ana',
  'Beatriz',
  'Bruno',
  'Carla',
  'Carlos',
  'Clara',
  'Daniel',
  'Diego',
  'Eduardo',
  'Elisa',
  'Fernanda',
  'Felipe',
  'Gabriel',
  'Grace',
  'Helena',
  'Hugo',
  'Igor',
  'Isabela',
  'João',
  'Julia',
  'Karen',
  'Leonardo',
  'Linus',
  'Lucas',
  'Luiza',
  'Marcos',
  'Maria',
  'Mateus',
  'Nina',
  'Otávio',
  'Paula',
  'Pedro',
  'Rafael',
  'Renata',
  'Sofia',
  'Tiago',
  'Valentina',
  'Vitor',
  'Yasmin',
]

/** The names by their first letter: a section per letter. */
const sections = computed(() => {
  const letters = [...new Set(NAMES.map((name) => name[0]))]

  return letters.map((letter) => ({
    letter,
    data: NAMES.filter((name) => name.startsWith(letter)).map((name) => ({ name })),
  }))
})

const list = useTemplateRef<SectionListMethods>('list')

const styles = computed(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    letters: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      paddingHorizontal: spacing.medium,
      paddingVertical: spacing.small,
    },
    letter: { fontSize: 15, fontWeight: '600', color: colors.green, paddingHorizontal: 4 },
    header: {
      paddingHorizontal: spacing.medium,
      paddingVertical: 6,
      backgroundColor: colors.background,
    },
    headerText: { fontSize: 13, fontWeight: '700', color: colors.secondaryText },
    row: {
      marginHorizontal: spacing.medium,
      marginBottom: 6,
      paddingHorizontal: spacing.medium,
      paddingVertical: 14,
      borderRadius: radius.small,
      backgroundColor: colors.surface,
    },
    rowText: { fontSize: 17, color: colors.text },
    footer: { paddingVertical: 14, textAlign: 'center', fontSize: 13, color: colors.secondaryText },
  }),
)
</script>

<template>
  <View :style="styles.screen">
    <Stack.Screen :options="{ title: 'Section list' }" />

    <View :style="styles.letters">
      <Pressable
        v-for="(section, sectionIndex) in sections"
        :key="section.letter"
        @press="list?.scrollToLocation({ sectionIndex })"
      >
        <Text :style="styles.letter">{{ section.letter }}</Text>
      </Pressable>
    </View>

    <SectionList
      ref="list"
      :sections="sections"
      :key-extractor="(contact) => contact.name"
      :style="{ flex: 1 }"
    >
      <template #section-header="{ section }">
        <View :style="styles.header">
          <Text :style="styles.headerText">{{ section.letter }}</Text>
        </View>
      </template>
      <template #item="{ item }">
        <View :style="styles.row">
          <Text :style="styles.rowText">{{ item.name }}</Text>
        </View>
      </template>
      <template #footer>
        <Text :style="styles.footer">{{ NAMES.length }} contacts</Text>
      </template>
    </SectionList>
  </View>
</template>
