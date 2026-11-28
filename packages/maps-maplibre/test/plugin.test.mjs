// mapLibre() and maps() together in nativue.config.ts: what prebuild writes, against snapshots
// (UPDATE_SNAPSHOTS=1 to write them).
import assert from 'node:assert'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { androidProjectFiles } from '../../core/cli/android-project.mjs'
import { appConfig } from '../../core/cli/app-config.mjs'
import { iosProjectFiles } from '../../core/cli/ios-project.mjs'
import maps from '../../maps/plugin.mjs'
import mapLibre from '../plugin.mjs'

const PACKAGE_DIRECTORY = fileURLToPath(new URL('..', import.meta.url))
const SNAPSHOTS_DIRECTORY = fileURLToPath(new URL('snapshots', import.meta.url))
const APP = appConfig({
  name: 'Maps',
  scheme: 'maps',
  ios: { bundleIdentifier: 'com.example.maps' },
  android: { package: 'com.example.maps' },
})

function matchesSnapshot(name, content) {
  const path = join(SNAPSHOTS_DIRECTORY, name)

  if (process.env.UPDATE_SNAPSHOTS || !existsSync(path)) writeFileSync(path, content)
  assert.strictEqual(content, readFileSync(path, 'utf8'), `${name} differs from its snapshot`)
}

const appDirectory = mkdtempSync(join(tmpdir(), 'nativue-maplibre-'))

try {
  mkdirSync(join(appDirectory, 'node_modules', '@nativue'), { recursive: true })
  writeFileSync(join(appDirectory, 'package.json'), '{ "name": "app" }')
  symlinkSync(PACKAGE_DIRECTORY, join(appDirectory, 'node_modules', '@nativue', 'maps-maplibre'))

  const provider = { ios: '@nativue/maps-maplibre', android: '@nativue/maps-maplibre' }
  const plugins = [maps({ provider }), mapLibre()]
  matchesSnapshot('Info.plist', iosProjectFiles(APP, appDirectory, plugins)['Info.plist'])
  matchesSnapshot(
    'strings.xml',
    androidProjectFiles(APP, { appDirectory, corePath: '../core', plugins })[
      'app/src/main/res/values/strings.xml'
    ],
  )

  // Its own style, a URL or a style JSON in the app's resources.
  const style = 'resource://map-style.json'
  const ownStyle = iosProjectFiles(APP, appDirectory, [maps({ provider }), mapLibre({ style })])
  assert.match(
    ownStyle['Info.plist'],
    /<key>NativueMapLibreStyle<\/key>\s*<string>resource:\/\/map-style.json<\/string>/,
  )
  assert.throws(() => mapLibre({ style: ' ' }), /style is a style URL/)
} finally {
  rmSync(appDirectory, { recursive: true, force: true })
}

console.log('maps-maplibre plugin: ok')
