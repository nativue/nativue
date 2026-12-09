<script setup lang="ts">
import { computed, StyleSheet } from 'vue'
import { Stack, useLocalSearchParams, useRouter } from '@nativue/core/router'
import Page from '@/components/Page.vue'
import CustomHeader from '@/components/CustomHeader.vue'
import PrimaryButton from '@/components/PrimaryButton.vue'
import Section from '@/components/Section.vue'
import { colors } from '@/lib/theme'

const router = useRouter()
const params = useLocalSearchParams<{ depth: string; header?: string }>()
const depth = Number(params.depth)

// ?header=off hides the header, ?header=custom draws CustomHeader instead of the native one.
const screenOptions = {
  title: `Screen ${depth}`,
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
      <Text :style="styles.caption">screens deep · swipe from the edge to go back</Text>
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
