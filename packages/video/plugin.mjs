/**
 * nativue.config.ts: `plugins: [video({ pictureInPicture: true })]`, for <VideoView
 * allows-picture-in-picture> to keep a video playing in a corner over other apps. iOS needs the audio
 * background mode for it (and its sound in the background); Android, the activity's permission.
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
    android: {
      manifest(manifest) {
        if (!pictureInPicture) return

        const application = manifest.children.find((child) => child.tag === 'application')
        const activity = application?.children.find(
          (child) =>
            child.tag === 'activity' && child.attributes['android:name'] === '.MainActivity',
        )

        if (activity) activity.attributes['android:supportsPictureInPicture'] = 'true'
      },
    },
  }
}
