<script setup lang="ts">
import { Alert, Linking, NativeError, Platform, ref, type StatusBarStyle } from 'vue'
import { Stack } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'

const links = [
  { title: 'Website', url: 'https://nativue.dev' },
  { title: 'Phone', url: 'tel:+5511999999999' },
  { title: 'Email', url: 'mailto:hello@nativue.dev?subject=Hi' },
  { title: 'WhatsApp', url: 'https://wa.me/5511999999999' },
  { title: 'An app that isn’t installed', url: 'nativue-missing-app://open' },
]
const styles: StatusBarStyle[] = ['auto', 'light', 'dark']

const linkStatus = ref('')
const statusBarStyle = ref<StatusBarStyle>('auto')
const isStatusBarHidden = ref(false)
const alertResult = ref('')

// Async: Alert.alert waits for it.
async function deletePhoto() {
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 100))
  alertResult.value = 'Deleted'
}

async function showAlert() {
  alertResult.value = ''
  await Alert.alert('Delete the photo?', "It can't be undone.", [
    { text: 'Cancel', style: 'cancel', onPress: () => (alertResult.value = 'Kept') },
    { text: 'Delete', style: 'destructive', onPress: deletePhoto },
  ])
  alertResult.value += ', and the alert is done'
}

async function open(url: string) {
  linkStatus.value = ''

  try {
    await Linking.openURL(url)
  } catch (error) {
    linkStatus.value =
      error instanceof NativeError ? `${error.code}: ${error.message}` : String(error)
  }
}
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'System' }" />
    <StatusBar :style="statusBarStyle" :hidden="isStatusBarHidden" />

    <Section title="Platform">
      <Text class="text-slate-900 dark:text-white">{{ Platform.OS }} {{ Platform.Version }}</Text>
    </Section>

    <Section title="Alert" footer="Alert.alert: the system's alert, with its buttons' styles.">
      <Button title="Show an alert" @press="showAlert" />
      <Text v-if="alertResult" class="text-slate-500">{{ alertResult }}</Text>
    </Section>

    <Section title="Links" footer="Linking.openURL opens the app that handles the URL.">
      <Pressable
        v-for="link in links"
        :key="link.url"
        class="rounded-xl bg-white px-4 py-3 active:bg-slate-200 dark:bg-slate-800 dark:active:bg-slate-700"
        @press="open(link.url)"
      >
        <Text class="font-semibold text-slate-900 dark:text-white">{{ link.title }}</Text>
        <Text class="text-slate-500">{{ link.url }}</Text>
      </Pressable>
      <Text v-if="linkStatus" class="text-slate-500">{{ linkStatus }}</Text>
    </Section>

    <Section
      title="Status bar"
      footer="<StatusBar> applies while its screen is focused: going back restores the previous one."
    >
      <View class="flex-row gap-2">
        <Pressable
          v-for="style in styles"
          :key="style"
          :class="[
            'flex-1 items-center rounded-xl py-3',
            style === statusBarStyle ? 'bg-emerald-600' : 'bg-white dark:bg-slate-800',
          ]"
          @press="statusBarStyle = style"
        >
          <Text
            :class="
              style === statusBarStyle
                ? 'font-semibold text-white'
                : 'text-slate-900 dark:text-white'
            "
          >
            {{ style }}
          </Text>
        </Pressable>
      </View>
      <View
        class="flex-row items-center justify-between rounded-xl bg-white px-4 py-3 dark:bg-slate-800"
      >
        <Text class="text-slate-900 dark:text-white">Hidden</Text>
        <Switch v-model="isStatusBarHidden" />
      </View>
    </Section>
  </Page>
</template>
