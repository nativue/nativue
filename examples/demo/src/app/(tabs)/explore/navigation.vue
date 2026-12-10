<script setup lang="ts">
import { computed, ref, StyleSheet } from 'vue'
import {
  Link,
  Stack,
  useFocusEffect,
  useParams,
  usePathname,
  useRouter,
  useSegments,
} from '@nativue/core/router'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { session } from '@/lib/session'
import { colors } from '@/lib/theme'

const router = useRouter()

const ANIMATIONS = ['fade', 'slideFromBottom', 'slideFromLeft', 'none']
const focusCount = ref(0)
const params = useParams<{ visits?: string }>()
const pathname = usePathname()
const segments = useSegments()

// Runs every time this screen comes back on top: after a pop, a modal, a tab switch.
useFocusEffect(() => {
  focusCount.value++
})

const styles = computed(() =>
  StyleSheet.create({
    counter: { fontSize: 48, fontWeight: '800', color: colors.green, textAlign: 'center' },
    code: { fontSize: 15, fontWeight: '600', color: colors.text },
    link: { paddingVertical: 8 },
    linkText: { fontSize: 17, color: colors.blue },
  }),
)
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Navigation' }" />

    <Section
      title="Stack"
      footer="Screens are pushed on the platform's native navigation stack. Swipe from the left edge to go back, with a header or without."
    >
      <PrimaryButton title="Push a screen" @press="router.push('/explore/navigation/1')" />
      <Button
        title="Push a screen without a header"
        @press="router.push('/explore/navigation/1?header=off')"
      />
      <Button
        title="Push a screen with a custom header"
        @press="router.push('/explore/navigation/1?header=custom')"
      />
      <Button title="Open a stack with a shared header" @press="router.push('/custom-header')" />
    </Section>

    <Section title="Transitions" footer="The animation option: how a screen comes in and goes out.">
      <Button
        v-for="animation in ANIMATIONS"
        :key="animation"
        :title="`Push with ${animation}`"
        @press="router.push(`/explore/navigation/1?animation=${animation}`)"
      />
    </Section>

    <Section
      title="Unsaved changes"
      footer="usePreventRemove: leaving a screen with changes asks first, whichever way you leave."
    >
      <Button title="Edit a note" @press="router.push('/explore/edit-note')" />
    </Section>

    <Section
      title="Modal"
      footer="Routes with presentation: 'modal', and 'formSheet' with sheetDetents, in the root layout."
    >
      <PrimaryButton
        title="Open the modal route"
        :tint="colors.ink"
        @press="router.push('/modal')"
      />
      <Button title="Open a half-height sheet" @press="router.push('/sheet')" />
    </Section>

    <Section title="Deep links" footer="The same path works as a URL from anywhere on the device.">
      <Text :style="styles.code">nativue://explore/gestures</Text>
      <Button title="Navigate to it" @press="router.navigate('/explore/gestures')" />
      <Link href="https://nativue.dev" :style="styles.link">
        <Text :style="styles.linkText">A Link to a website opens it outside the app</Text>
      </Link>
    </Section>

    <Section
      title="Focus"
      footer="Counted with useFocusEffect: push, pop or switch tabs to bump it."
    >
      <Text :style="styles.counter">{{ focusCount }}</Text>
    </Section>

    <Section title="Tabs">
      <Button title="Switch to the Welcome tab" @press="router.navigate('/')" />
      <Button title="Open top tabs" @press="router.push('/explore/top-tabs')" />
    </Section>

    <Section title="Custom tab bar" footer="A bar drawn in Vue: <Tabs :tab-bar>.">
      <Button title="Open custom tabs" @press="router.push('/custom-tabs')" />
    </Section>

    <Section
      title="Protected routes"
      footer="Account opens only while signed in, Sign in only while signed out: each closes when its guard turns false."
    >
      <Text>{{ session ? `Signed in as ${session.name}` : 'Signed out' }}</Text>
      <Button title="Open the account" @press="router.push('/account')" />
      <Button title="Sign in" @press="router.push('/sign-in')" />
      <Button title="Open an old link" @press="router.push('/old-link')" />
    </Section>

    <Section title="Drawer" footer="Items switched from a panel that slides in from the edge.">
      <Button title="Open a drawer" @press="router.push('/drawer')" />
    </Section>

    <Section
      title="Route"
      footer="usePathname and useSegments follow the route; router.setParams changes this screen's params in place."
    >
      <Text :style="styles.code">
        {{ pathname }}{{ params.visits ? `?visits=${params.visits}` : '' }}
      </Text>
      <Text :style="styles.code">{{ segments.join(' / ') }}</Text>
      <Button
        title="Count a visit with setParams"
        @press="router.setParams({ visits: String(Number(params.visits ?? 0) + 1) })"
      />
      <Button
        v-if="params.visits"
        title="Reset the visits"
        @press="router.setParams({ visits: undefined })"
      />
    </Section>
  </Page>
</template>
