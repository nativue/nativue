import type { NativuePlugin } from '@nativue/core/config'

export interface CameraPluginOptions {
  /** iOS: what the camera permission prompt says the camera is for. */
  cameraPermission?: string
  /**
   * The text iOS shows when it asks for the microphone, for recordVideo's sound; false leaves Android's
   * microphone permission out, for an app that records no video sound.
   */
  microphonePermission?: string | false
}

export default function camera(options?: CameraPluginOptions): NativuePlugin
