import { createRequire } from 'node:module'
import { join } from 'node:path'

/** Apple Maps, the only provider @nativue/maps draws with itself; on iOS only. */
const APPLE = 'apple'

/**
 * nativue.config.ts: `plugins: [maps({ provider: { android: '@nativue/maps-maplibre' } })]`. Each
 * platform's maps are drawn by `provider`: 'apple' (iOS, the default there) or a provider package,
 * installed in the app, with its own options in its own plugin.
 */
export default function maps({ provider = {} } = {}) {
  const { ios = APPLE, android, ...others } = provider

  Object.keys(others).forEach((platform) => {
    throw new Error(`@nativue/maps: provider has ios and android, not ${platform}`)
  })
  checkName('ios', ios)
  if (android !== undefined) checkName('android', android)
  if (android === APPLE) throw new Error("@nativue/maps: 'apple' draws maps on iOS only")

  return {
    name: '@nativue/maps',
    ios: {
      infoPlist(plist, { projectRoot }) {
        if (ios !== APPLE) checkInstalled('ios', ios, projectRoot)
        plist.NativueMapsProvider = ios
      },
    },
    android: {
      strings(strings, { projectRoot }) {
        // An app for iOS alone builds; on Android, <MapView> says it has no provider.
        if (android === undefined) return

        checkInstalled('android', android, projectRoot)
        strings.nativue_maps_provider = android
      },
    },
  }
}

function checkName(platform, name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new Error(`@nativue/maps: provider.${platform} is 'apple' or a provider package's name`)
  }
}

function checkInstalled(platform, packageName, projectRoot) {
  try {
    createRequire(join(projectRoot, 'package.json')).resolve(`${packageName}/package.json`)
  } catch (error) {
    // There, with exports that leave package.json out.
    if (error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') return

    throw new Error(
      `@nativue/maps: provider.${platform} is ${packageName}, which isn't installed: npm install ${packageName}`,
    )
  }
}
