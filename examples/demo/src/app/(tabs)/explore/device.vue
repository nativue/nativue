<script setup lang="ts">
import { ref } from 'vue'
import { Stack } from '@nativue/core/router'
import { Crypto } from '@nativue/crypto'
import { Device } from '@nativue/device'
import { Localization } from '@nativue/localization'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'

const settings = ref(Localization.get())
const uuid = ref(Crypto.randomUUID())
const uuidVersion7 = ref(Crypto.randomUUID({ version: 7 }))
const text = ref('nativue')

const rows = [
  ['App', `${Device.appVersion} (${Device.buildNumber})`],
  ['Id', Device.applicationId],
  ['Model', `${Device.manufacturer} ${Device.model}`],
  ['Emulator', Device.isEmulator ? 'yes' : 'no'],
]
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Device' }" />

    <Section title="Device">
      <View v-for="[label, value] in rows" :key="label" class="flex-row justify-between gap-4">
        <Text class="text-slate-500">{{ label }}</Text>
        <Text class="shrink text-slate-900 dark:text-white">{{ value }}</Text>
      </View>
    </Section>

    <Section title="Localization" footer="Read with Localization.get(): it follows the settings.">
      <Text class="text-slate-900 dark:text-white">
        {{ settings.locales.map((locale) => locale.languageTag).join(', ') }}
      </Text>
      <Text class="text-slate-500">
        Region {{ settings.region ?? 'none' }} · {{ settings.timeZone }} ·
        {{ settings.uses24HourClock ? '24-hour' : '12-hour' }} clock
      </Text>
      <Pressable
        class="items-center rounded-xl bg-white py-3 active:bg-slate-200 dark:bg-slate-800 dark:active:bg-slate-700"
        @press="settings = Localization.get()"
      >
        <Text class="font-semibold text-slate-900 dark:text-white">Read again</Text>
      </Pressable>
    </Section>

    <Section title="Crypto">
      <Text class="text-slate-900 dark:text-white">{{ uuid }}</Text>
      <Text class="text-slate-900 dark:text-white">{{ uuidVersion7 }}</Text>
      <Pressable
        class="items-center rounded-xl bg-white py-3 active:bg-slate-200 dark:bg-slate-800 dark:active:bg-slate-700"
        @press="
          () => {
            uuid = Crypto.randomUUID()
            uuidVersion7 = Crypto.randomUUID({ version: 7 })
          }
        "
      >
        <Text class="font-semibold text-slate-900 dark:text-white">New UUIDs (v4, v7)</Text>
      </Pressable>
      <TextInput
        v-model="text"
        class="rounded-xl bg-white px-4 py-3 text-slate-900 dark:bg-slate-800 dark:text-white"
      />
      <Text class="text-slate-500">SHA-256: {{ Crypto.sha256(text) }}</Text>
    </Section>
  </Page>
</template>
