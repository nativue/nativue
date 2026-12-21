const DEFAULT_MICROPHONE_PERMISSION = 'Records audio with the microphone.'
const RECORD_AUDIO = 'android.permission.RECORD_AUDIO'

/**
 * nativue.config.ts: `plugins: [audio({ microphonePermission: 'Records your voice notes' })]`. iOS
 * shows the text when it asks for the microphone; Apple's review reads it: say what it's for.
 * `microphonePermission: false` leaves Android's microphone permission out, for an app that only
 * plays sound; iOS keeps the default text, as the App Store requires it of any app with recording code.
 * `background: true` lets iOS keep playing and recording with the app in the background.
 */
export default function audio({
  microphonePermission = DEFAULT_MICROPHONE_PERMISSION,
  background = false,
} = {}) {
  if (
    microphonePermission !== false &&
    (typeof microphonePermission !== 'string' || microphonePermission.trim() === '')
  ) {
    throw new Error(
      '@nativue/audio: microphonePermission is the text iOS shows, a non-empty string, or false',
    )
  }

  return {
    name: '@nativue/audio',
    ios: {
      infoPlist(plist) {
        plist.NSMicrophoneUsageDescription ??= microphonePermission || DEFAULT_MICROPHONE_PERMISSION
        if (!background) return

        plist.UIBackgroundModes = [...new Set([...(plist.UIBackgroundModes ?? []), 'audio'])]
      },
    },
    android: {
      manifest(manifest) {
        // The other of @nativue/audio and @nativue/camera may have added it already.
        const isDeclared = manifest.children.some(
          (child) =>
            child.tag === 'uses-permission' && child.attributes['android:name'] === RECORD_AUDIO,
        )
        if (!microphonePermission || isDeclared) return

        manifest.children.unshift({
          tag: 'uses-permission',
          attributes: { 'android:name': RECORD_AUDIO },
          children: [],
        })
      },
    },
  }
}
