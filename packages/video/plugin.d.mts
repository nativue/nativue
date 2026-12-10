import type { NativuePlugin } from '@nativue/core/config'

export interface VideoPluginOptions {
  /**
   * Lets <VideoView allows-picture-in-picture> keep a video playing in a corner over other apps: iOS's
   * audio background mode (its sound plays in the background too), Android's activity permission.
   */
  pictureInPicture?: boolean
}

export default function video(options?: VideoPluginOptions): NativuePlugin
