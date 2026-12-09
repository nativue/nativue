<!-- Protected in the root layout: it can only open while signed in, and leaves on sign out. -->
<script setup lang="ts">
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { session } from '@/lib/session'
</script>

<template>
  <Page>
    <Section title="Account" footer="Signing out closes this screen: its guard turned false.">
      <Text>Signed in as {{ session?.name }}.</Text>
      <PrimaryButton title="Sign out" @press="session = null" />
    </Section>
  </Page>
</template>
