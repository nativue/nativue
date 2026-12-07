<script setup lang="ts">
import { AsyncStorage, computed, onMounted, onUnmounted, ref, StyleSheet } from 'vue'
import { Stack } from '@nativue/core/router'
import FieldRow from '@/components/FieldRow.vue'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { colors, radius } from '@/lib/theme'

const POSTS_URL = 'https://jsonplaceholder.typicode.com/posts?_limit=5'
const VISITS_KEY = 'dataPageVisits'
// Sends 20 bytes, one at a time, over 4 seconds.
const DRIP_URL = 'https://httpbin.org/drip?duration=4&numbytes=20&delay=0'

interface Post {
  id: number
  title: string
}

const posts = ref<Post[]>([])
const loading = ref(false)
const errorMessage = ref('')
const visits = ref(0)
const seconds = ref(0)
const ticking = ref(true)
const streamedText = ref('')
const streaming = ref(false)

let clockId: number | null = null

const styles = computed(() =>
  StyleSheet.create({
    post: { padding: 14, borderRadius: radius.small, backgroundColor: colors.background },
    postTitle: { fontSize: 15, color: colors.text },
    error: { fontSize: 15, color: colors.red },
    value: { fontSize: 17, fontWeight: '700', color: colors.green },
  }),
)

async function loadPosts() {
  loading.value = true
  errorMessage.value = ''

  try {
    const response = await fetch(POSTS_URL)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    posts.value = await response.json()
  } catch (error) {
    errorMessage.value = (error as Error).message
  } finally {
    loading.value = false
  }
}

// response.body: the bytes as they arrive, not all at the end.
async function streamDrip() {
  streaming.value = true
  streamedText.value = ''

  try {
    const response = await fetch(DRIP_URL)
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()

    for (let result = await reader.read(); !result.done; result = await reader.read()) {
      streamedText.value += decoder.decode(result.value, { stream: true })
    }
  } catch (error) {
    streamedText.value = `Error: ${(error as Error).message}`
  } finally {
    streaming.value = false
  }
}

async function countVisit() {
  visits.value = Number((await AsyncStorage.getItem(VISITS_KEY)) ?? 0) + 1
  await AsyncStorage.setItem(VISITS_KEY, visits.value)
}

async function resetVisits() {
  await AsyncStorage.removeItem(VISITS_KEY)
  visits.value = 0
}

function startClock() {
  clockId = setInterval(() => seconds.value++, 1000)
}

function stopClock() {
  clearInterval(clockId)
}

function toggleClock() {
  ticking.value = !ticking.value

  if (ticking.value) startClock()
  else stopClock()
}

onMounted(() => {
  countVisit()
  startClock()
})

onUnmounted(stopClock)
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Data' }" />

    <Section title="fetch" footer="The native networking stack under the hood, the web API on top.">
      <PrimaryButton
        :title="posts.length > 0 ? 'Reload posts' : 'Load posts'"
        :tint="colors.teal"
        @press="loadPosts"
      />
      <ActivityIndicator v-if="loading" />
      <Text v-if="errorMessage" :style="styles.error">Error: {{ errorMessage }}</Text>
      <View v-for="post in posts" :key="post.id" :style="styles.post">
        <Text :style="styles.postTitle">{{ post.title }}</Text>
      </View>
    </Section>

    <Section
      title="Streaming"
      footer="response.body reads the bytes as they arrive: 20 over 4 seconds."
    >
      <PrimaryButton
        title="Stream a response"
        :tint="colors.teal"
        @press="streaming || streamDrip()"
      />
      <Text :style="styles.value">{{ streamedText || ' ' }}</Text>
    </Section>

    <Section
      title="AsyncStorage"
      footer="Kept in memory natively and saved to disk in the background."
    >
      <FieldRow label="Visits to this page" detail="Leave and come back, or relaunch the app">
        <Text :style="styles.value">{{ visits }}</Text>
      </FieldRow>
      <Button title="Reset" @press="resetVisits" />
    </Section>

    <Section title="Timers">
      <FieldRow label="Open for" detail="setInterval">
        <Text :style="styles.value">{{ seconds }} s</Text>
      </FieldRow>
      <Button :title="ticking ? 'Pause' : 'Resume'" @press="toggleClock" />
    </Section>
  </Page>
</template>
