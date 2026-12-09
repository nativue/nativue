<!-- The bar of src/app/custom-tabs, drawn in Vue instead of the platform's: <Tabs :tab-bar>. -->
<script setup lang="ts">
import { computed, StyleSheet, useSafeAreaInsets } from 'vue'
import type { TabBarSlotProps } from '@nativue/core/router'
import { colors } from '@/lib/theme'

defineProps<TabBarSlotProps>()

const insets = useSafeAreaInsets()

const styles = computed(() =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.separator,
      paddingBottom: insets.value.bottom,
    },
    tab: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10 },
    label: { fontSize: 12, fontWeight: '600' },
  }),
)

const tintOf = (focused: boolean) => (focused ? colors.green : colors.secondaryText)
</script>

<template>
  <View :style="styles.bar">
    <Pressable
      v-for="(tab, index) in tabs"
      :key="tab.name"
      :style="styles.tab"
      :aria-selected="tab.focused"
      @press="select(index)"
    >
      <component :is="tab.options.tabBarIcon" :color="tintOf(tab.focused)" :size="24" />
      <Text :style="{ ...styles.label, color: tintOf(tab.focused) }">{{ tab.label }}</Text>
    </Pressable>
  </View>
</template>
