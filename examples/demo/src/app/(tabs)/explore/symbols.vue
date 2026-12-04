<script setup lang="ts">
import { ref } from 'vue'
import { Stack } from '@nativue/core/router'
import {
  SystemIcon,
  systemIcon,
  type SystemIconName,
  type SystemIconWeight,
} from '@nativue/symbols'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'
import { colors } from '@/lib/theme'

const ICONS: { label: string; name: SystemIconName }[] = [
  { label: 'Home', name: { ios: 'house', android: 'home' } },
  { label: 'Search', name: { ios: 'magnifyingglass', android: 'search' } },
  { label: 'Settings', name: { ios: 'gearshape', android: 'settings' } },
  { label: 'Share', name: { ios: 'square.and.arrow.up', android: 'share' } },
  { label: 'Camera', name: { ios: 'camera', android: 'photo_camera' } },
  { label: 'Calendar', name: { ios: 'calendar', android: 'calendar_today' } },
]
const WEIGHTS: SystemIconWeight[] = ['ultralight', 'regular', 'semibold', 'black']

const favorited = ref(false)
const shares = ref(0)
</script>

<template>
  <Page>
    <Stack.Screen
      :options="{
        title: 'System icons',
        headerRight: [
          {
            title: 'Share',
            icon: systemIcon({ ios: 'square.and.arrow.up', android: 'share' }),
            onPress: () => shares++,
          },
        ],
      }"
    />

    <Section
      title="Each platform's own"
      footer="SF Symbols on iOS, Material Symbols on Android: @nativue/symbols. Android release builds keep only the icons the app names."
    >
      <View class="flex-row flex-wrap gap-y-4">
        <View v-for="icon in ICONS" :key="icon.label" class="w-1/3 items-center gap-1">
          <SystemIcon :name="icon.name" :size="28" :color="colors.green" />
          <Text class="text-xs text-slate-500 dark:text-slate-400">{{ icon.label }}</Text>
        </View>
      </View>
    </Section>

    <Section
      title="Filled and weights"
      :footer="`The header's share button: pressed ${shares} times.`"
    >
      <View class="flex-row items-center justify-between">
        <Pressable
          :aria-label="favorited ? 'Remove from favorites' : 'Add to favorites'"
          @press="favorited = !favorited"
        >
          <SystemIcon
            :name="{ ios: favorited ? 'heart.fill' : 'heart', android: 'favorite' }"
            :fill="favorited"
            :size="32"
            :color="favorited ? colors.red : undefined"
          />
        </Pressable>
        <SystemIcon
          v-for="weight in WEIGHTS"
          :key="weight"
          :name="{ ios: 'checkmark', android: 'check' }"
          :weight="weight"
          :size="28"
        />
      </View>
    </Section>
  </Page>
</template>
