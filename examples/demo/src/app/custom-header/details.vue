<script setup lang="ts">
import { Stack } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Details' }" />

    <Section title="Details">
      <Text>Pushed in the same stack: the header shows a back button now.</Text>
    </Section>
  </Page>
</template>
