<script setup lang="ts">
import { ref, usePermission, useTemplateRef } from 'vue'
import { Stack } from '@nativue/core/router'
import {
  Camera,
  CameraView,
  type CameraFacing,
  type CameraFlash,
  type CameraPicture,
  type CameraViewMethods,
  type ScannedBarcode,
} from '@nativue/camera'
import Page from '@/components/Page.vue'
import Section from '@/components/Section.vue'

const BUTTON_CLASS =
  'flex-1 items-center rounded-xl bg-white py-3 active:bg-slate-200 dark:bg-slate-800 dark:active:bg-slate-700'
const BUTTON_TEXT_CLASS = 'font-semibold text-slate-900 dark:text-white'
const FLASHES: CameraFlash[] = ['off', 'on', 'auto']

const { permission, request } = usePermission(Camera.getPermission, Camera.requestPermission)
const camera = useTemplateRef<CameraViewMethods>('camera')
const facing = ref<CameraFacing>('back')
const flash = ref<CameraFlash>('off')
const status = ref('Starting…')
const picture = ref<CameraPicture | null>(null)
const barcode = ref<ScannedBarcode | null>(null)

function flip() {
  facing.value = facing.value === 'back' ? 'front' : 'back'
}

function nextFlash() {
  flash.value = FLASHES[(FLASHES.indexOf(flash.value) + 1) % FLASHES.length]
}

async function takePicture() {
  try {
    picture.value = (await camera.value?.takePicture()) ?? null
  } catch (failure) {
    status.value = (failure as Error).message
  }
}
</script>

<template>
  <Page>
    <Stack.Screen :options="{ title: 'Camera' }" />

    <Section
      v-if="!permission?.granted"
      title="Permission"
      footer="The camera shows once it's allowed."
    >
      <Pressable :class="BUTTON_CLASS" @press="request">
        <Text :class="BUTTON_TEXT_CLASS">Allow the camera</Text>
      </Pressable>
    </Section>

    <template v-else>
      <Section title="Preview" :footer="status">
        <CameraView
          ref="camera"
          class="h-96 overflow-hidden rounded-xl"
          :facing
          :flash
          :barcode-types="['qr', 'ean13']"
          @ready="status = 'Ready'"
          @mount-error="status = $event.message"
          @barcode-scanned="barcode = $event"
        />
        <View class="flex-row gap-2">
          <Pressable :class="BUTTON_CLASS" @press="flip">
            <Text :class="BUTTON_TEXT_CLASS">Flip</Text>
          </Pressable>
          <Pressable :class="BUTTON_CLASS" @press="nextFlash">
            <Text :class="BUTTON_TEXT_CLASS">Flash {{ flash }}</Text>
          </Pressable>
          <Pressable :class="BUTTON_CLASS" @press="takePicture">
            <Text :class="BUTTON_TEXT_CLASS">Take photo</Text>
          </Pressable>
        </View>
      </Section>

      <Section title="Scanned" footer="QR codes and EAN-13 barcodes in the preview.">
        <Text class="text-slate-900 dark:text-white">
          {{ barcode ? `${barcode.type}: ${barcode.data}` : 'Nothing yet' }}
        </Text>
      </Section>

      <Section v-if="picture" title="Photo" :footer="`${picture.width}×${picture.height}`">
        <Image
          :source="picture.uri"
          class="w-full rounded-xl"
          :style="{ aspectRatio: picture.width / picture.height }"
        />
      </Section>
    </template>
  </Page>
</template>
