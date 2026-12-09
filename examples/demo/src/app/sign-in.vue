<!-- Protected the other way: it can only open while signed out, and leaves once signed in. -->
<script setup lang="ts">
import { useRouter } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { session } from '@/lib/session'

const router = useRouter()

// The account's guard passes as soon as the session is set: it opens in the same tick.
function signInToAccount() {
  session.value = { name: 'Ana' }
  router.push('/account')
}
</script>

<template>
  <Page>
    <Section title="Sign in" footer="Signing in closes this screen: its guard turned false.">
      <PrimaryButton title="Sign in" @press="session = { name: 'Ana' }" />
      <Button title="Sign in and open the account" @press="signInToAccount" />
    </Section>
  </Page>
</template>
