<script setup lang="ts">
import { computed, StyleSheet } from 'vue'
import { useRouter } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import { colors } from '@/lib/theme'

const router = useRouter()

const styles = computed(() =>
  StyleSheet.create({
    body: { fontSize: 17, color: colors.secondaryText },
  }),
)
</script>

<template>
  <Page>
    <Text :style="styles.body">
      A formSheet with sheetDetents [0.5, 1]: it opens at half the screen. Drag its top up to the
      full height, down to half, and further down to close it.
    </Text>
    <PrimaryButton title="Close" :tint="colors.ink" @press="router.back()" />
  </Page>
</template>
