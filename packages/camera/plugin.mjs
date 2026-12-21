const DEFAULT_CAMERA_PERMISSION = 'Shows the camera, to take photos and scan codes.'
const DEFAULT_MICROPHONE_PERMISSION = 'Records the sound of the videos you take.'
const RECORD_AUDIO = 'android.permission.RECORD_AUDIO'

/**
 * nativue.config.ts: `plugins: [camera({ cameraPermission: 'Scans the QR code on your ticket' })]`.
 * iOS shows these texts when it asks; Apple's review reads them: say what they're for.
 * `microphonePermission: false` leaves Android's microphone permission out, for an app that records
 * no video sound; iOS keeps the default text, as the App Store requires it of any app with recording code.
 */
export default function camera({
  cameraPermission = DEFAULT_CAMERA_PERMISSION,
  microphonePermission = DEFAULT_MICROPHONE_PERMISSION,
} = {}) {
  if (typeof cameraPermission !== 'string' || cameraPermission.trim() === '') {
    throw new Error('@nativue/camera: cameraPermission is the text iOS shows, a non-empty string')
  }
  if (
    microphonePermission !== false &&
    (typeof microphonePermission !== 'string' || microphonePermission.trim() === '')
  ) {
    throw new Error(
      '@nativue/camera: microphonePermission is the text iOS shows, a non-empty string, or false',
    )
  }

  return {
    name: '@nativue/camera',
    ios: {
      infoPlist(plist) {
        plist.NSCameraUsageDescription ??= cameraPermission
        plist.NSMicrophoneUsageDescription ??= microphonePermission || DEFAULT_MICROPHONE_PERMISSION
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
