import type { NativuePlugin } from '@nativue/core/config'

export interface AudioPluginOptions {
  /**
   * The text iOS shows when it asks for the microphone, for AudioRecorder; false leaves Android's
   * microphone permission out, for an app that only plays sound.
   */
  microphonePermission?: string | false
  /** iOS: keeps playing and recording with the app in the background (the audio background mode). */
  background?: boolean
}

export default function audio(options?: AudioPluginOptions): NativuePlugin
