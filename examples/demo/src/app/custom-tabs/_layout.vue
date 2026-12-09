<script setup lang="ts">
import { Tabs, useRouter } from '@nativue/core/router'
import { HouseIcon, InboxIcon, UserIcon } from '@nativue/icons/lucide'
import CustomTabBar from '@/components/CustomTabBar.vue'
import { session } from '@/lib/session'

const router = useRouter()

const screenOptions = { headerRight: [{ title: 'Close', onPress: () => router.back() }] }
</script>

<template>
  <Tabs :screen-options="screenOptions" :tab-bar="CustomTabBar">
    <Tabs.Screen name="index" :options="{ title: 'Home', tabBarIcon: HouseIcon }" />
    <Tabs.Screen name="inbox" :options="{ title: 'Inbox', tabBarIcon: InboxIcon }" />
    <Tabs.Protected :guard="session">
      <Tabs.Screen name="account" :options="{ title: 'Account', tabBarIcon: UserIcon }" />
    </Tabs.Protected>
  </Tabs>
</template>
