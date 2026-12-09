<!-- usePreventRemove: with unsaved changes, leaving the screen asks first. -->
<script setup lang="ts">
import { Alert, computed, ref, StyleSheet } from 'vue'
import { Stack, usePreventRemove, useRouter } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'
import { colors, radius, spacing } from '@/lib/theme'

const router = useRouter()
const note = ref('')
const savedNote = ref('')
const hasUnsavedChanges = computed(() => note.value !== savedNote.value)

usePreventRemove(hasUnsavedChanges, ({ leave }) => {
  Alert.alert('Discard the changes?', "The note has changes that aren't saved.", [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: leave },
  ])
})

// Saved, nothing is lost: going back doesn't ask.
function save() {
  savedNote.value = note.value
  router.back()
}

const screenOptions = { title: 'Edit note', headerRight: [{ title: 'Save', onPress: save }] }

const styles = computed(() =>
  StyleSheet.create({
    input: {
      minHeight: 120,
      padding: spacing.medium,
      borderRadius: radius.medium,
      backgroundColor: colors.background,
      color: colors.text,
      fontSize: 17,
    },
  }),
)
</script>

<template>
  <Page>
    <Stack.Screen :options="screenOptions" />

    <Section
      title="Note"
      footer="With changes that aren't saved, going back (the button, a swipe, Android's back) asks first."
    >
      <TextInput v-model="note" placeholder="Write something" multiline :style="styles.input" />
    </Section>
  </Page>
</template>
