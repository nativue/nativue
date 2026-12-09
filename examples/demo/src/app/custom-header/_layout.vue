<!-- A stack whose screens share a header drawn in Vue: the #header slot. -->
<script setup lang="ts">
import { computed, StyleSheet, useSafeAreaInsets } from 'vue'
import { Stack } from '@nativue/core/router'
import { ChevronLeftIcon } from '@nativue/icons/lucide'
import { colors } from '@/lib/theme'

const insets = useSafeAreaInsets()

const styles = computed(() =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingTop: insets.value.top + 16,
      paddingBottom: 16,
      paddingHorizontal: 16,
      backgroundColor: colors.ink,
    },
    title: { flex: 1, fontSize: 22, fontWeight: '800', color: colors.mint },
    close: { fontSize: 17, fontWeight: '600', color: colors.mint },
  }),
)
</script>

<template>
  <Stack>
    <template #header="{ title, canGoBack, back }">
      <View :style="styles.header">
        <Pressable v-if="canGoBack" aria-label="Back" @press="back">
          <ChevronLeftIcon :color="colors.mint" :size="28" />
        </Pressable>
        <Text role="heading" :style="styles.title">{{ title }}</Text>
        <Pressable v-if="!canGoBack" @press="back">
          <Text :style="styles.close">Close</Text>
        </Pressable>
      </View>
    </template>
  </Stack>
</template>
