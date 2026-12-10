import type { NativuePlugin } from '@nativue/core/config'

export interface VideoPluginOptions {
  /**
   * iOS: lets <VideoView allows-picture-in-picture> keep a video playing in a corner over other apps,
   * and its sound in the background (the audio background mode).
   */
  pictureInPicture?: boolean
}

export default function video(options?: VideoPluginOptions): NativuePlugin
