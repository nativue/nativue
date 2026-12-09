<!-- Protected in the drawer: its item shows only while signed in, and leaves on sign out. -->
<script setup lang="ts">
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { session } from '@/lib/session'
</script>

<template>
  <Page>
    <Section title="Admin" footer="Signing out hides this item and opens the first one shown.">
      <PrimaryButton title="Sign out" @press="session = null" />
    </Section>
  </Page>
</template>
