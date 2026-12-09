<script setup lang="ts">
import { computed, StyleSheet } from 'vue'
import { useRouter } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import { colors } from '@/lib/theme'

const router = useRouter()

// Enough rows to scroll: at half height, scrolling up grows the sheet first.
const rows = Array.from({ length: 30 }, (_, index) => `Row ${index + 1}`)

const styles = computed(() =>
  StyleSheet.create({
    body: { fontSize: 17, color: colors.secondaryText },
    row: {
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderColor: colors.separator,
    },
    rowText: { fontSize: 17, color: colors.text },
  }),
)
</script>

<template>
  <Page>
    <Text :style="styles.body">
      A formSheet with sheetDetents [0.5, 1]: it opens at half the screen. Drag its top up to the
      full height (or scroll its content up), down to half, and further down to close it.
    </Text>
    <Button title="Push a screen inside" @press="router.push('/sheet-details')" />
    <PrimaryButton title="Close" :tint="colors.ink" @press="router.back()" />
    <View>
      <View v-for="row in rows" :key="row" :style="styles.row">
        <Text :style="styles.rowText">{{ row }}</Text>
      </View>
    </View>
  </Page>
</template>
