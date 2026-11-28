import { requireNativeFunction } from '@nativue/core'

export interface DeviceInfo {
  /** The app's version, as the stores show it: '1.2.0' (CFBundleShortVersionString, versionName). */
  appVersion: string
  /** The build of that version: '12' (CFBundleVersion, versionCode). */
  buildNumber: string
  /** The bundle identifier on iOS, the application id on Android: 'com.company.app'. */
  applicationId: string
  /** 'Apple', 'Google', 'samsung'... */
  manufacturer: string
  /**
   * iOS: the model's identifier ('iPhone17,1'), the simulated one's in the simulator. Android: the model
   * the manufacturer sets ('Pixel 9', 'SM-S928B'), often a code rather than the marketing name.
   */
  model: string
  /** The simulator or an emulator. */
  isEmulator: boolean
}

// Fixed while the app runs: read once. The system's version is Platform.Version.
export const Device: Readonly<DeviceInfo> = Object.freeze(
  requireNativeFunction<() => DeviceInfo>('device.info')(),
)
