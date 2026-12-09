<!-- A drawer in a drawer: filters on the right, inside the main drawer's Starred item. -->
<script setup lang="ts">
import { Drawer } from '@nativue/core/router'
import { colors } from '@/lib/theme'

const screenOptions = { drawerPosition: 'right', drawerActiveTintColor: colors.green } as const
</script>

<template>
  <Drawer id="filters" :screen-options="screenOptions">
    <Drawer.Screen name="index" :options="{ title: 'Starred', drawerLabel: 'All starred' }" />
    <Drawer.Screen name="recent" :options="{ title: 'Recent', drawerLabel: 'Starred this week' }" />
  </Drawer>
</template>
