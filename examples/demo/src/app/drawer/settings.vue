<script setup lang="ts">
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'
import { isDrawerFloating } from '@/lib/drawer'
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
  </Page>
</template>
