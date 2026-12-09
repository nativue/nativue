<script setup lang="ts">
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'
import { session } from '@/lib/session'

const rows = Array.from({ length: 40 }, (_, index) => `Row ${index + 1}`)
</script>

<template>
  <Page>
    <Section title="Home">
      <Text>
        A tab of src/app/custom-tabs: its bar is a Vue component, given to the layout's Tabs as
        tab-bar. Scroll down and tap Home again: back to the top, as with the native bar.
      </Text>
    </Section>

    <Section title="Session" footer="The Account tab shows only while signed in.">
      <Button v-if="session" title="Sign out" @press="session = null" />
      <Button v-else title="Sign in" @press="session = { name: 'Ana' }" />
    </Section>

    <Section title="Rows">
      <Text v-for="row in rows" :key="row">{{ row }}</Text>
    </Section>
  </Page>
</template>
