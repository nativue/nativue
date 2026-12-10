<script setup lang="ts">
import { Stack } from '@nativue/core/router'
</script>

<template>
  <Stack>
    <Stack.Screen name="top-tabs" :options="{ headerShown: true, title: 'Top tabs' }" />
  </Stack>
</template>
