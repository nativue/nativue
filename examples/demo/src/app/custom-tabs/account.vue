<!-- Protected in the tabs: its tab shows only while signed in, and leaves on sign out. -->
<script setup lang="ts">
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { session } from '@/lib/session'
</script>

<template>
  <Page>
    <Section title="Account" footer="Signing out hides this tab and opens the first one shown.">
      <PrimaryButton title="Sign out" @press="session = null" />
    </Section>
  </Page>
</template>
