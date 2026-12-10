<!-- A page of the top tabs demo: a row of chips that scrolls sideways, then a list. -->
<script setup lang="ts">
import { computed, StyleSheet } from 'vue'
import Page from '@/components/Page.vue'
import { colors, radius, spacing } from '@/lib/theme'

const props = defineProps<{ label: string }>()

const rows = Array.from({ length: 30 }, (_, index) => `${props.label} ${index + 1}`)
const chips = Array.from({ length: 12 }, (_, index) => `Tag ${index + 1}`)

const styles = computed(() =>
  StyleSheet.create({
    chips: { flexDirection: 'row', gap: spacing.small },
    chip: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radius.large,
      backgroundColor: colors.surface,
    },
    row: { paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.separator },
    text: { fontSize: 17, color: colors.text },
  }),
)
</script>

<template>
  <Page>
    <ScrollView horizontal :shows-horizontal-scroll-indicator="false">
      <View :style="styles.chips">
        <View v-for="chip in chips" :key="chip" :style="styles.chip">
          <Text :style="styles.text">{{ chip }}</Text>
        </View>
      </View>
    </ScrollView>
    <View>
      <View v-for="row in rows" :key="row" :style="styles.row">
        <Text :style="styles.text">{{ row }}</Text>
      </View>
    </View>
  </Page>
</template>
