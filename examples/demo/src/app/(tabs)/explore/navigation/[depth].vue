<script setup lang="ts">
import { computed, StyleSheet } from 'vue'
import { Stack, useLocalSearchParams, useRouter, type ScreenOptions } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import CustomHeader from '@/components/CustomHeader.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { colors } from '@/lib/theme'

const router = useRouter()
const params = useLocalSearchParams<{
  depth: string
  header?: string
  animation?: ScreenOptions['animation']
}>()
const depth = Number(params.depth)
// Its own transition can't follow a swipe back on iOS.
const swipesBack = !['fade', 'slideFromBottom', 'slideFromLeft'].includes(params.animation ?? '')
const caption = swipesBack ? 'screens deep · swipe from the edge to go back' : 'screens deep'

// ?header=off hides the header, ?header=custom draws CustomHeader instead of the native one;
// ?animation=fade (or another) is how it comes in and goes out.
const screenOptions = {
  title: `Screen ${depth}`,
  animation: params.animation,
  headerShown: params.header !== 'off',
  header: params.header === 'custom' ? CustomHeader : undefined,
}

const styles = computed(() =>
  StyleSheet.create({
    depth: { fontSize: 96, fontWeight: '800', color: colors.green, textAlign: 'center' },
    caption: { fontSize: 15, color: colors.secondaryText, textAlign: 'center' },
  }),
)
</script>

<template>
  <Page>
    <Stack.Screen :options="screenOptions" />

    <View>
      <Text :style="styles.depth">{{ depth }}</Text>
      <Text :style="styles.caption">{{ caption }}</Text>
    </View>

    <Section>
      <PrimaryButton
        title="Push another"
        @press="router.push(`/explore/navigation/${depth + 1}`)"
      />
      <Button title="Back" @press="router.back()" />
      <Button title="Pop to Navigation" @press="router.navigate('/explore/navigation')" />
    </Section>
  </Page>
</template>
