<!-- A drawer: its items switch from a panel that slides in from the edge, or from the menu button. -->
<script setup lang="ts">
import { Drawer, useRouter } from '@nativue/core/router'
import { InboxIcon, SettingsIcon, ShieldIcon, StarIcon } from '@nativue/icons/lucide'
import FloatingDrawerContent from '@/components/FloatingDrawerContent.vue'
import { isDrawerFloating } from '@/lib/drawer'
import { session } from '@/lib/session'
import { colors } from '@/lib/theme'

const router = useRouter()

// Close goes back: the drawer first if it's open, then out of this modal.
const screenOptions = {
  headerRight: [{ title: 'Close', onPress: () => router.back() }],
  drawerActiveTintColor: colors.green,
}
</script>

<template>
  <Drawer
    id="main"
    :screen-options="screenOptions"
    :drawer-content="isDrawerFloating ? FloatingDrawerContent : undefined"
  >
    <Drawer.Screen name="index" :options="{ title: 'Inbox', drawerIcon: InboxIcon }" />
    <Drawer.Screen name="starred" :options="{ title: 'Starred', drawerIcon: StarIcon }" />
    <Drawer.Screen name="settings" :options="{ title: 'Settings', drawerIcon: SettingsIcon }" />
    <Drawer.Protected :guard="session">
      <Drawer.Screen name="admin" :options="{ title: 'Admin', drawerIcon: ShieldIcon }" />
    </Drawer.Protected>
  </Drawer>
</template>
