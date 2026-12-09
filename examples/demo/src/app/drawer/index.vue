<script setup lang="ts">
import { useDrawer } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'

const drawer = useDrawer()
</script>

<template>
  <Page>
    <Section title="Inbox">
      <Text>
        An item of src/app/drawer. Swipe from the left edge, tap the menu button or use the button
        below to open the drawer.
      </Text>
      <PrimaryButton title="Open the drawer" @press="drawer.open()" />
    </Section>
  </Page>
</template>
