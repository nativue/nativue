<script setup lang="ts">
import { computed, StyleSheet } from 'vue'
import { Stack } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import { colors } from '@/lib/theme'

const styles = computed(() =>
  StyleSheet.create({
    body: { fontSize: 17, color: colors.secondaryText },
  }),
)
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Details' }" />
    <Text :style="styles.body">
      Pushed from the sheet, it opens inside it: same height, and dragging it moves the sheet.
    </Text>
  </Page>
</template>
