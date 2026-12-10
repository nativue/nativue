<!-- Tabs across the top: swipe between the pages, or tap a tab. -->
<script setup lang="ts">
import { TopTabs } from '@nativue/core/router'
import { BookmarkIcon, ClockIcon, FlameIcon } from '@nativue/icons/lucide'
import { colors } from '@/lib/theme'
</script>

<template>
  <TopTabs :screen-options="{ tabBarActiveTintColor: colors.green }">
    <TopTabs.Screen name="index" :options="{ title: 'Recent', tabBarIcon: ClockIcon }" />
    <TopTabs.Screen name="popular" :options="{ title: 'Popular', tabBarIcon: FlameIcon }" />
    <TopTabs.Screen name="saved" :options="{ title: 'Saved', tabBarIcon: BookmarkIcon }" />
  </TopTabs>
</template>
