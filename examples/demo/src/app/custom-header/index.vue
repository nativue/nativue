<script setup lang="ts">
import { Stack, useRouter } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'

const router = useRouter()
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Shared header' }" />

    <Section title="Header slot">
      <Text>
        Every screen of src/app/custom-header gets the header of its layout's #header slot.
      </Text>
      <PrimaryButton title="Push a details screen" @press="router.push('/custom-header/details')" />
    </Section>
  </Page>
</template>
