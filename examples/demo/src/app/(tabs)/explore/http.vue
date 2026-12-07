<script setup lang="ts">
import { computed, ref, StyleSheet } from 'vue'
import { Stack } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { colors } from '@/lib/theme'

// httpbingo answers with what it got (method, headers, body, cookies); httpbin's drip sends its bytes
// slowly, for aborts and cancels mid-body.
const ECHO = 'https://httpbingo.org'
const DRIP_URL = 'https://httpbin.org/drip?duration=4&numbytes=8&delay=0'
// Cloudflare's trace says which HTTP version the request came in.
const TRACE_URL = 'https://www.cloudflare.com/cdn-cgi/trace'

interface Result {
  name: string
  passed: boolean
  detail: string
}

const results = ref<Result[]>([])
const running = ref(false)

const styles = computed(() =>
  StyleSheet.create({
    result: { fontSize: 15, color: colors.text },
    failed: { fontSize: 15, color: colors.red },
  }),
)

async function check(name: string, run: () => Promise<string>) {
  try {
    results.value = [...results.value, { name, passed: true, detail: await run() }]
  } catch (error) {
    const { name: errorName, message } = error as Error

    results.value = [...results.value, { name, passed: false, detail: `${errorName}: ${message}` }]
  }
}

async function echo(path: string, init?: RequestInit) {
  return (await fetch(`${ECHO}${path}`, init)).json()
}

async function sentMethod(method: string, body?: string) {
  const echoed = await echo('/anything', { method, body, headers: { 'X-Check': 'yes' } })

  if (echoed.method !== method.toUpperCase()) throw new Error(`sent as ${echoed.method}`)
  if (body !== undefined && echoed.data !== body) throw new Error(`body came as ${echoed.data}`)
  if (!echoed.headers['X-Check']) throw new Error('header missing')

  return `${echoed.method}, header and body`
}

async function rejection(run: () => Promise<unknown>, name: string, message?: string) {
  try {
    await run()
  } catch (error) {
    const { name: errorName, message: errorMessage } = error as Error

    if (errorName !== name || (message && errorMessage !== message)) throw error

    return `${errorName}: ${errorMessage}`
  }

  throw new Error('did not reject')
}

function uploadProgressEvents(): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    let events = 0

    xhr.upload.onprogress = () => events++
    xhr.onload = () =>
      events > 0 ? resolve(`${events} progress events`) : reject(new Error('no progress'))
    xhr.onerror = () => reject(new Error('request failed'))
    xhr.open('POST', `${ECHO}/anything`)
    xhr.send('x'.repeat(300_000))
  })
}

async function runChecks() {
  running.value = true
  results.value = []

  await check('GET', () => sentMethod('get'))
  await check('POST', () => sentMethod('post', '{"a":1}'))
  await check('PUT', () => sentMethod('put', '{"a":2}'))
  await check('PATCH', () => sentMethod('patch', '{"a":3}'))
  await check('DELETE', () => sentMethod('delete'))
  await check('A custom method', () => sentMethod('purge'))
  await check(
    'POST without a body',
    async () => `status ${(await fetch(`${ECHO}/anything`, { method: 'POST' })).status}`,
  )
  await check('HEAD', async () => {
    const response = await fetch(`${ECHO}/get`, { method: 'HEAD' })

    return `status ${response.status}, body ${JSON.stringify(await response.text())}`
  })
  await check('404', async () => {
    const response = await fetch(`${ECHO}/status/404`)

    if (response.ok) throw new Error('ok is true')

    return `status ${response.status}`
  })
  await check(
    '204',
    async () => `body ${JSON.stringify(await (await fetch(`${ECHO}/status/204`)).text())}`,
  )
  await check('Redirect', async () => (await fetch(`${ECHO}/redirect-to?url=%2Fget`)).url)
  await check('DELETE through a 302', async () => {
    const echoed = await echo('/redirect-to?url=%2Fanything&status_code=302', { method: 'DELETE' })

    if (echoed.method !== 'DELETE') throw new Error(`became ${echoed.method}`)

    return 'still DELETE'
  })
  await check('A text body without a type', async () => {
    const xhr = new XMLHttpRequest()
    const echoed = await new Promise<{ form: Record<string, string[]> }>((resolve, reject) => {
      xhr.onload = () => resolve(JSON.parse(xhr.responseText))
      xhr.onerror = () => reject(new Error('request failed'))
      xhr.open('POST', `${ECHO}/anything`)
      xhr.send('name=Ana')
    })

    if (!echoed.form?.name) throw new Error('not read as a form')

    return 'read as a form'
  })
  await check('HTTP/2', async () => {
    const version = (await (await fetch(TRACE_URL)).text()).match(/^http=(.+)$/m)?.[1]

    if (version !== 'http/2' && version !== 'http/3') throw new Error(`came as ${version}`)

    return `came as ${version}`
  })
  await check('gzip', async () => `gzipped: ${(await echo('/gzip')).gzipped}`)
  await check('Cookies kept', async () => {
    const { cookies } = await echo('/cookies/set?nativue=yes')

    if (cookies?.nativue !== 'yes') throw new Error(`cookies ${JSON.stringify(cookies)}`)

    return 'set, then sent back'
  })
  await check("credentials: 'omit'", async () => {
    const { cookies } = await echo('/cookies', { credentials: 'omit' })

    if (cookies?.nativue) throw new Error('the cookie was sent')

    return 'no cookie sent'
  })
  await check('Blob upload', async () => {
    const blob = new Blob(['x'.repeat(5000)], { type: 'text/plain' })

    return `${(await echo('/anything', { method: 'POST', body: blob })).data.length} bytes arrived`
  })
  await check('FormData', async () => {
    const form = new FormData()

    form.append('name', 'Ana')

    return `name ${(await echo('/anything', { method: 'POST', body: form })).form?.name}`
  })
  await check('Upload progress (XHR)', uploadProgressEvents)
  await check('Network error', () =>
    rejection(() => fetch('https://nonexistent.invalid/'), 'TypeError', 'Network request failed'),
  )
  await check('Timeout', () =>
    rejection(() => fetch(`${ECHO}/delay/3`, { signal: AbortSignal.timeout(500) }), 'AbortError'),
  )
  await check('Abort mid-body', async () => {
    const controller = new AbortController()
    const response = await fetch(DRIP_URL, { signal: controller.signal })

    setTimeout(() => controller.abort(), 1000)

    return rejection(() => response.text(), 'AbortError')
  })
  await check('reader.cancel()', async () => {
    const reader = (await fetch(DRIP_URL)).body!.getReader()
    const first = await reader.read()

    await reader.cancel()

    return `${first.value?.length} byte(s) read, then canceled`
  })

  running.value = false
}
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'HTTP' }" />

    <Section
      footer="Real requests, the same on iOS and Android: a change to networking runs these first."
    >
      <PrimaryButton
        :title="running ? 'Running…' : 'Run the checks'"
        :tint="colors.blue"
        @press="running || runChecks()"
      />
    </Section>

    <Section
      v-if="results.length > 0"
      :title="`${results.filter((result) => result.passed).length} of ${results.length} passed`"
    >
      <Text
        v-for="result in results"
        :key="result.name"
        :style="result.passed ? styles.result : styles.failed"
      >
        {{ result.passed ? '✅' : '❌' }} {{ result.name }}: {{ result.detail }}
      </Text>
    </Section>
  </Page>
</template>
