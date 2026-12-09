<!-- A header drawn in Vue instead of the platform's: the `header` screen option. -->
<script setup lang="ts">
import { computed, StyleSheet, useSafeAreaInsets } from 'vue'
import type { HeaderProps } from '@nativue/core/router'
import { ChevronLeftIcon } from '@nativue/icons/lucide'
import { colors } from '@/lib/theme'

defineProps<HeaderProps>()

const insets = useSafeAreaInsets()

const styles = computed(() =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingTop: insets.value.top + 8,
      paddingBottom: 16,
      paddingHorizontal: 16,
      backgroundColor: colors.ink,
    },
    back: { padding: 4 },
    title: { fontSize: 22, fontWeight: '800', color: colors.mint },
  }),
)
</script>

<template>
  <View :style="styles.header">
    <StatusBar :style="'light'" />
    <Pressable v-if="canGoBack" aria-label="Back" :style="styles.back" @press="back">
      <ChevronLeftIcon :color="colors.mint" :size="28" />
    </Pressable>
    <Text role="heading" :style="styles.title">{{ title }}</Text>
  </View>
</template>
