import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  CODEPOINTS_ASSET,
  FONT_ASSET,
  fullFont,
  MAX_SUBSET_ICONS,
  releaseAssets,
  writeReleaseAssets,
} from './font.mjs'

/**
 * Applied on its own once installed. Android gets the whole Material Symbols font, so debug builds draw
 * any icon on save; a production bundle then writes a release font with only the icons it names.
 */
export default async function symbols() {
  const appDirectory = process.cwd()
  const files = await fullFont(join(appDirectory, 'node_modules', '.cache', 'nativue-symbols'))

  return {
    name: '@nativue/symbols',
    resources: [
      { source: files.font, ios: false, android: { type: 'assets', name: FONT_ASSET } },
      { source: files.codepoints, ios: false, android: { type: 'assets', name: CODEPOINTS_ASSET } },
    ],
    vite: releaseFontPlugin(files, join(appDirectory, 'android')),
  }
}

function releaseFontPlugin(files, androidDirectory) {
  let isProduction = false

  return {
    name: 'nativue-symbols-release-font',
    apply: 'build',
    configResolved(config) {
      isProduction = config.mode === 'production'
    },
    writeBundle(_options, bundle) {
      if (!isProduction || !existsSync(androidDirectory)) return

      const codes = Object.values(bundle)
        .filter((output) => output.type === 'chunk')
        .map((chunk) => chunk.code)
      const assets = releaseAssets(files, codes)

      if (!assets) {
        this.warn(
          `the Android release font keeps every Material Symbol: the app names more than ${MAX_SUBSET_ICONS}, or cutting the font failed`,
        )
      }
      writeReleaseAssets(androidDirectory, assets)
    },
  }
}
