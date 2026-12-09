<!-- A drawer panel of its own: inset from the edges, rounded, on ink. <Drawer :drawer-content>. -->
<script setup lang="ts">
import { computed, StyleSheet, useSafeAreaInsets } from 'vue'
import type { DrawerContentProps } from '@nativue/core/router'
import { colors } from '@/lib/theme'

defineProps<DrawerContentProps>()

const insets = useSafeAreaInsets()

const styles = computed(() =>
  StyleSheet.create({
    panel: {
      flex: 1,
      marginTop: insets.value.top + 12,
      marginBottom: insets.value.bottom + 12,
      marginLeft: 12,
      padding: 12,
      gap: 4,
      borderRadius: 28,
      backgroundColor: colors.ink,
    },
    title: { padding: 12, fontSize: 22, fontWeight: '800', color: colors.mint },
    item: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 18 },
    label: { fontSize: 17, fontWeight: '600' },
  }),
)
</script>

<template>
  <View :style="styles.panel">
    <Text role="heading" :style="styles.title">nativue</Text>
    <Pressable
      v-for="(item, index) in items"
      :key="item.name"
      :aria-selected="item.focused"
      :style="{ ...styles.item, backgroundColor: item.focused ? colors.mint : 'transparent' }"
      @press="select(index)"
    >
      <Text :style="{ ...styles.label, color: item.focused ? colors.ink : colors.mint }">
        {{ item.label }}
      </Text>
    </Pressable>
  </View>
</template>
