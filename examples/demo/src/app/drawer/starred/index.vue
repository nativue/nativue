<script setup lang="ts">
import { useDrawer } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'

// The nearest drawer is the filters one; the main one is reached by its id.
const filters = useDrawer()
const main = useDrawer('main')
</script>

<template>
  <Page>
    <Section
      title="Starred"
      footer="A drawer inside the main one, on the right: each has its menu button on its side."
    >
      <PrimaryButton title="Filters" @press="filters.open()" />
      <Button title="Open the main drawer" @press="main.open()" />
    </Section>
  </Page>
</template>
