import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  CODEPOINTS_ASSET,
  CODEPOINTS_PATH,
  FONT_ASSET,
  FONT_PATH,
  MAX_SUBSET_ICONS,
  releaseAssets,
  writeReleaseAssets,
} from './font.mjs'

/**
 * Applied on its own once installed. Android gets the whole Material Symbols font, so debug builds draw
 * any icon on save; a production bundle then writes release assets with only the icons it names.
 */
export default function symbols() {
  return {
    name: '@nativue/symbols',
    resources: [
      { source: FONT_PATH, ios: false, android: { type: 'assets', name: FONT_ASSET } },
      { source: CODEPOINTS_PATH, ios: false, android: { type: 'assets', name: CODEPOINTS_ASSET } },
    ],
    vite: releaseAssetsPlugin(join(process.cwd(), 'android')),
  }
}

function releaseAssetsPlugin(androidDirectory) {
  let isProduction = false

  return {
    name: 'nativue-symbols-release-assets',
    apply: 'build',
    configResolved(config) {
      isProduction = config.mode === 'production'
    },
    writeBundle(_options, bundle) {
      if (!isProduction || !existsSync(androidDirectory)) return

      const codes = Object.values(bundle)
        .filter((output) => output.type === 'chunk')
        .map((chunk) => chunk.code)
      const assets = releaseAssets(codes)

      if (!assets) {
        this.warn(
          `the Android release font keeps every Material Symbol: the app names more than ${MAX_SUBSET_ICONS}, or cutting the font failed`,
        )
      }
      writeReleaseAssets(androidDirectory, assets)
    },
  }
}
