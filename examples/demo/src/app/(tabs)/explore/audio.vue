<script setup lang="ts">
import { computed, ref, StyleSheet } from 'vue'
import { Stack } from '@nativue/core/router'
import { useAudioPlayer, useAudioRecorder } from '@nativue/audio'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'
import ding from '@/assets/ding.wav'
import { colors } from '@/lib/theme'

const SONG = 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3'

const dingPlayer = useAudioPlayer(ding)
const songPlayer = useAudioPlayer(SONG)
const recordingPlayer = useAudioPlayer(null)
const recorder = useAudioRecorder()
const recordingError = ref('')

const songProgress = computed(
  () =>
    `${formatTime(songPlayer.currentTime)} / ${formatTime(songPlayer.duration)} · ${songPlayer.status}`,
)

function formatTime(seconds: number) {
  const wholeSeconds = Math.floor(seconds)

  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, '0')}`
}

const recordingState = computed(
  () => `${recorder.isRecording ? 'Recording' : 'Stopped'} · ${recorder.currentTime.toFixed(1)} s`,
)

async function record() {
  recordingError.value = ''

  try {
    await recorder.record()
  } catch (error) {
    recordingError.value = (error as Error).message
  }
}

async function stopRecording() {
  recordingPlayer.replace(await recorder.stop())
}

const styles = computed(() =>
  StyleSheet.create({
    text: { fontSize: 15, color: colors.secondaryText },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  }),
)
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Audio' }" />

    <Section title="Sound" footer="A sound imported into the code: import ding from './ding.wav'.">
      <Button title="Ding" @press="dingPlayer.replay()" />
    </Section>

    <Section title="Stream" footer="An MP3 from the network: its state is reactive.">
      <Text :style="styles.text">{{ songProgress }}</Text>
      <Text v-if="songPlayer.error" :style="styles.text">{{ songPlayer.error }}</Text>
      <View :style="styles.row">
        <Button
          :title="songPlayer.playing ? 'Pause' : 'Play'"
          @press="songPlayer.playing ? songPlayer.pause() : songPlayer.play()"
        />
        <Button title="−10 s" @press="songPlayer.seekBy(-10)" />
        <Button title="+10 s" @press="songPlayer.seekBy(10)" />
        <Button
          :title="`${songPlayer.playbackRate}×`"
          @press="
            songPlayer.playbackRate =
              songPlayer.playbackRate === 2 ? 1 : songPlayer.playbackRate + 0.5
          "
        />
      </View>
    </Section>

    <Section title="Recording" footer="The microphone, into an .m4a file; it asks first.">
      <Text :style="styles.text">{{ recordingState }}</Text>
      <Text v-if="recordingError" :style="styles.text">{{ recordingError }}</Text>
      <View :style="styles.row">
        <Button
          :title="recorder.isRecording ? 'Pause' : 'Record'"
          @press="recorder.isRecording ? recorder.pause() : record()"
        />
        <Button title="Stop" @press="stopRecording()" />
        <Button
          title="Play recording"
          :disabled="!recorder.uri"
          @press="recordingPlayer.replay()"
        />
      </View>
    </Section>
  </Page>
</template>
