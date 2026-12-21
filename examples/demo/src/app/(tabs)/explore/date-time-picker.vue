<script setup lang="ts">
import { ref } from 'vue'
import { Platform } from '@nativue/core'
import { Stack } from '@nativue/core/router'
import { DateTimePicker, openDateTimePicker } from '@nativue/date-time-picker'
import FieldRow from '@/components/FieldRow.vue'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'

const today = new Date()
const birthday = ref(new Date(1990, 4, 17))
const alarm = ref(new Date(2026, 0, 1, 7, 30))
const meeting = ref(new Date(today.getTime() + 60 * 60 * 1000))
const day = ref(today)
const departure = ref(new Date(2026, 0, 1, 18, 45))
const picked = ref('Nothing picked yet')

async function pickDate() {
  const date = await openDateTimePicker({ value: day.value, mode: 'datetime' })

  if (!date) {
    picked.value = 'Canceled'
    return
  }

  day.value = date
  picked.value = `Picked ${date.toLocaleString()}`
}
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Date and time picker' }" />

    <Section
      title="Fields"
      footer="They follow the device's language and its 24-hour setting. On Android, a tap opens the system's dialog."
    >
      <FieldRow label="Birthday" :detail="birthday.toDateString()">
        <DateTimePicker v-model="birthday" :maximum-date="today" />
      </FieldRow>
      <FieldRow label="Alarm" detail="Every 5 minutes on iOS">
        <DateTimePicker v-model="alarm" mode="time" :minute-interval="5" />
      </FieldRow>
      <FieldRow label="Meeting" detail="From now on">
        <DateTimePicker v-model="meeting" mode="datetime" :minimum-date="today" />
      </FieldRow>
      <FieldRow label="Disabled">
        <DateTimePicker v-model="birthday" disabled />
      </FieldRow>
    </Section>

    <template v-if="Platform.OS === 'ios'">
      <Section title="Calendar">
        <DateTimePicker v-model="day" display="inline" />
      </Section>

      <Section title="Wheels">
        <DateTimePicker v-model="departure" mode="time" display="spinner" />
      </Section>
    </template>

    <Section
      title="From a button"
      footer="openDateTimePicker: the dialogs on Android, a sheet on iOS."
    >
      <Pressable
        class="items-center rounded-xl bg-slate-100 py-3 active:bg-slate-200 dark:bg-slate-800 dark:active:bg-slate-700"
        @press="pickDate"
      >
        <Text class="font-semibold text-slate-900 dark:text-white">Pick a date and time</Text>
      </Pressable>
      <Text class="text-slate-500">{{ picked }}</Text>
    </Section>
  </Page>
</template>
