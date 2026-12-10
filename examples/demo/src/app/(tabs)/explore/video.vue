<script setup lang="ts">
import { computed, StyleSheet } from 'vue'
import { Stack } from '@nativue/core/router'
import { useVideoPlayer, VideoView } from '@nativue/video'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'
import { colors, radius } from '@/lib/theme'

const MP4 = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'
const HLS =
  'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8'

const player = useVideoPlayer(MP4, (player) => {
  player.loop = true
  player.timeUpdateEventInterval = 0.5
})

const progress = computed(
  () => `${formatTime(player.currentTime)} / ${formatTime(player.duration)} · ${player.status}`,
)

function formatTime(seconds: number) {
  const wholeSeconds = Math.floor(seconds)

  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, '0')}`
}

const styles = computed(() =>
  StyleSheet.create({
    video: {
      width: '100%',
      aspectRatio: 16 / 9,
      borderRadius: radius.medium,
      overflow: 'hidden',
      backgroundColor: '#000000',
    },
    text: { fontSize: 15, color: colors.secondaryText },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  }),
)
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Video' }" />

    <VideoView :player="player" :style="styles.video" allows-picture-in-picture />

    <Section
      title="Player"
      footer="useVideoPlayer: its state is reactive, its options are properties."
    >
      <Text :style="styles.text">{{ progress }}</Text>
      <Text v-if="player.error" :style="styles.text">{{ player.error }}</Text>
      <View :style="styles.row">
        <Button
          :title="player.playing ? 'Pause' : 'Play'"
          @press="player.playing ? player.pause() : player.play()"
        />
        <Button title="−10 s" @press="player.seekBy(-10)" />
        <Button title="+10 s" @press="player.seekBy(10)" />
        <Button :title="player.muted ? 'Unmute' : 'Mute'" @press="player.muted = !player.muted" />
        <Button
          :title="`${player.playbackRate}×`"
          @press="player.playbackRate = player.playbackRate === 2 ? 1 : player.playbackRate + 0.5"
        />
      </View>
    </Section>

    <Section title="Source" footer="An MP4 file, or an HLS stream that adapts to the connection.">
      <View :style="styles.row">
        <Button title="MP4" @press="player.replace(MP4)" />
        <Button title="HLS stream" @press="player.replace(HLS)" />
      </View>
    </Section>
  </Page>
</template>
