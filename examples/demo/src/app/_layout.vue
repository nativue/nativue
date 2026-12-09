<script setup lang="ts">
import { Stack } from '@nativue/core/router'
import { session } from '@/lib/session'
import { colors } from '@/lib/theme'
</script>

<template>
  <Stack :screen-options="{ headerTintColor: colors.green }">
    <Stack.Screen name="modal" :options="{ presentation: 'modal', title: 'Modal' }" />
    <Stack.Screen
      name="sheet"
      :options="{ presentation: 'formSheet', sheetDetents: [0.5, 1], title: 'Sheet' }"
    />
    <Stack.Screen name="custom-tabs" :options="{ presentation: 'modal' }" />
    <Stack.Screen name="custom-header" :options="{ presentation: 'modal' }" />
    <Stack.Screen name="drawer" :options="{ presentation: 'fullScreenModal' }" />
    <Stack.Protected :guard="session">
      <Stack.Screen name="account" :options="{ presentation: 'modal', title: 'Account' }" />
    </Stack.Protected>
    <Stack.Protected :guard="!session">
      <Stack.Screen name="sign-in" :options="{ presentation: 'modal', title: 'Sign in' }" />
    </Stack.Protected>
  </Stack>
</template>
