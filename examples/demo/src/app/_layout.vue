<script setup lang="ts">
import { Stack } from '@nativue/core/router'
import { colors } from '@/lib/theme'
</script>

<template>
  <Stack :screen-options="{ headerTintColor: colors.green }">
    <Stack.Screen name="modal" :options="{ presentation: 'modal', title: 'Modal' }" />
    <Stack.Screen name="custom-tabs" :options="{ presentation: 'modal' }" />
    <Stack.Screen name="custom-header" :options="{ presentation: 'modal' }" />
    <Stack.Screen name="drawer" :options="{ presentation: 'fullScreenModal' }" />
  </Stack>
</template>
