<script setup lang="ts">
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'
import { isDrawerFloating } from '@/lib/drawer'
import { session } from '@/lib/session'
</script>

<template>
  <Page>
    <Section
      title="Settings"
      footer="The drawer's own content draws the whole panel: here inset, rounded and on ink."
    >
      <View
        :style="{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }"
      >
        <Text>Floating panel</Text>
        <Switch v-model="isDrawerFloating" />
      </View>
    </Section>

    <Section title="Session" footer="The Admin item shows only while signed in.">
      <Button v-if="session" title="Sign out" @press="session = null" />
      <Button v-else title="Sign in" @press="session = { name: 'Ana' }" />
    </Section>
  </Page>
</template>
