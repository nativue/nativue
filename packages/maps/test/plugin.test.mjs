// maps() in nativue.config.ts: what prebuild writes with each provider, against snapshots
// (UPDATE_SNAPSHOTS=1 to write them), and the errors it stops with.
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
import maps from '../plugin.mjs'

const PACKAGE_DIRECTORY = fileURLToPath(new URL('..', import.meta.url))
const SNAPSHOTS_DIRECTORY = fileURLToPath(new URL('snapshots', import.meta.url))
const APP = appConfig({
  name: 'Maps',
  scheme: 'maps',
  ios: { bundleIdentifier: 'com.example.maps' },
  android: { package: 'com.example.maps' },
})

/** An app with @nativue/maps installed and, when asked, @nativue/maps-maplibre. */
function makeApp({ withMapLibre }) {
  const appDirectory = mkdtempSync(join(tmpdir(), 'nativue-maps-'))
  const scope = join(appDirectory, 'node_modules', '@nativue')

  mkdirSync(scope, { recursive: true })
  writeFileSync(join(appDirectory, 'package.json'), '{ "name": "app" }')
  symlinkSync(PACKAGE_DIRECTORY, join(scope, 'maps'))
  if (withMapLibre) {
    mkdirSync(join(scope, 'maps-maplibre'))
    writeFileSync(
      join(scope, 'maps-maplibre', 'package.json'),
      '{ "name": "@nativue/maps-maplibre" }',
    )
  }

  return appDirectory
}

function matchesSnapshot(name, content) {
  const path = join(SNAPSHOTS_DIRECTORY, name)

  if (process.env.UPDATE_SNAPSHOTS || !existsSync(path)) writeFileSync(path, content)
  assert.strictEqual(content, readFileSync(path, 'utf8'), `${name} differs from its snapshot`)
}

function generated(plugin, appDirectory) {
  return {
    infoPlist: iosProjectFiles(APP, appDirectory, [plugin])['Info.plist'],
    strings: androidProjectFiles(APP, { appDirectory, corePath: '../core', plugins: [plugin] })[
      'app/src/main/res/values/strings.xml'
    ],
  }
}

const withProvider = makeApp({ withMapLibre: true })
const withoutProvider = makeApp({ withMapLibre: false })
const MAPLIBRE = '@nativue/maps-maplibre'
const generateAndroid = (plugin, appDirectory) =>
  androidProjectFiles(APP, { appDirectory, corePath: '../core', plugins: [plugin] })

try {
  // Apple Maps on iOS by default; Android draws with the package the config names.
  const defaults = generated(maps({ provider: { android: MAPLIBRE } }), withProvider)
  matchesSnapshot('apple.Info.plist', defaults.infoPlist)
  matchesSnapshot('maplibre.strings.xml', defaults.strings)

  // A provider package on iOS too.
  matchesSnapshot(
    'maplibre.Info.plist',
    generated(maps({ provider: { ios: MAPLIBRE, android: MAPLIBRE } }), withProvider).infoPlist,
  )

  // Android without a provider still builds, for apps on iOS alone: no provider string.
  assert.doesNotThrow(() => iosProjectFiles(APP, withoutProvider, [maps()]))
  assert.doesNotMatch(
    generateAndroid(maps(), withoutProvider)['app/src/main/res/values/strings.xml'],
    /nativue_maps/,
  )

  // A provider that isn't installed stops prebuild, on the platform that uses it.
  assert.throws(
    () => generateAndroid(maps({ provider: { android: MAPLIBRE } }), withoutProvider),
    /provider\.android is @nativue\/maps-maplibre, which isn't installed: npm install @nativue\/maps-maplibre/,
  )
  assert.throws(
    () => iosProjectFiles(APP, withoutProvider, [maps({ provider: { ios: MAPLIBRE } })]),
    /provider\.ios is @nativue\/maps-maplibre, which isn't installed/,
  )

  // Options checked as the config loads.
  assert.throws(() => maps({ provider: { android: 'apple' } }), /'apple' draws maps on iOS only/)
  assert.throws(() => maps({ provider: { web: 'apple' } }), /provider has ios and android, not web/)
  assert.throws(
    () => maps({ provider: { ios: '' } }),
    /provider\.ios is 'apple' or a provider package's name/,
  )
} finally {
  rmSync(withProvider, { recursive: true, force: true })
  rmSync(withoutProvider, { recursive: true, force: true })
}

console.log('maps plugin: ok')
