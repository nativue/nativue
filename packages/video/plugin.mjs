/**
 * nativue.config.ts: `plugins: [video({ pictureInPicture: true })]`. iOS keeps a video playing in a
 * corner over other apps (<VideoView allows-picture-in-picture>), and its sound in the background,
 * only with the audio background mode.
 */
export default function video({ pictureInPicture = false } = {}) {
  return {
    name: '@nativue/video',
    ios: {
      infoPlist(plist) {
        if (!pictureInPicture) return

        plist.UIBackgroundModes = [...new Set([...(plist.UIBackgroundModes ?? []), 'audio'])]
      },
    },
  }
}
