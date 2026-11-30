// The iOS side of the app's packages, those whose package.json has
//   "nativue": { "ios": { "sources": "ios", "plugin": "HapticsPlugin" } }
// for prebuild to write: ios/NativuePlugins, a Swift package with a target per package (a link to its
// sources) and `nativuePlugins`, the list App.swift passes to NativueView. The app's Xcode project
// depends on it alone; it re-exports Nativue. (Android finds them itself:
// android/nativue.settings.gradle.kts.)
// The app's own native code links the same way: native/<name>/ios, whose plugin is <Name>Plugin.
// Swift packages the native code uses are listed in "ios": { "dependencies": [...] }, in the
// package.json's "nativue" field or native/<name>/nativue.json:
//   { "url": "https://github.com/stripe/stripe-ios-spm", "from": "24.0.0", "products": ["StripePaymentSheet"] }
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

const PLUGINS_DIRECTORY = 'NativuePlugins'
// In ios/ and android/: node and the CLI, a line each, for the release builds to bundle the app. Xcode
// and Android Studio opened from the Dock don't have the terminal's PATH.
export const CLI_COMMAND_PATH = '.nativue/cli-command'
const LIST_TARGET = 'NativuePlugins'

/** Paths in generated files, links and prebuild's records use '/', on Windows too. */
export function toPosixPath(path) {
  return path.split(sep).join('/')
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** node_modules/<name>, looked up the way Node does: in the app's folder, then in its parents. */
function packageDirectory(name, appDirectory) {
  for (let directory = appDirectory; ; directory = dirname(directory)) {
    const candidate = join(directory, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (directory === dirname(directory)) return null
  }
}

/** '@nativue/haptics' -> 'NativueHaptics', the Swift module of its sources. */
function moduleName(packageName) {
  return packageName
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join('')
}

/** What a package needs installed: its dependencies and peers, not the peers it marks optional. */
function requiredPackages(manifest) {
  const peersMeta = manifest.peerDependenciesMeta ?? {}
  const peers = Object.keys(manifest.peerDependencies ?? {}).filter(
    (name) => !peersMeta[name]?.optional,
  )

  return [...Object.keys(manifest.dependencies ?? {}), ...peers]
}

/** The app's packages with a "nativue" field in their package.json, in the order it lists them. */
export function nativuePackages(appDirectory) {
  if (!existsSync(join(appDirectory, 'package.json'))) return []

  const { dependencies = {}, devDependencies = {} } = readJson(join(appDirectory, 'package.json'))
  const visited = new Set()
  const found = []
  const pending = [...Object.keys(dependencies), ...Object.keys(devDependencies)].map((name) => [
    name,
    appDirectory,
  ])
  // The app's packages, then theirs: a package made for nativue brings the native packages it
  // depends on, peers included (@nativue/icons brings @nativue/svg).
  const visit = (name, fromDirectory) => {
    if (visited.has(name)) return
    visited.add(name)

    const directory = packageDirectory(name, fromDirectory)
    const manifest = directory && readJson(join(directory, 'package.json'))
    const isForNativue = manifest?.nativue || '@nativue/core' in (manifest?.peerDependencies ?? {})

    if (manifest?.nativue) {
      const requires = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })

      found.push({ name, directory, nativue: manifest.nativue, requires })
    }
    // From the real path: pnpm keeps a package's dependencies and peers next to it, not by its link.
    if (isForNativue) {
      const realDirectory = realpathSync(directory)

      requiredPackages(manifest).forEach((dependency) => pending.push([dependency, realDirectory]))
    }
  }

  while (pending.length > 0) visit(...pending.shift())

  return found
}

function iosPlugins(appDirectory) {
  const packages = nativuePackages(appDirectory).filter(({ nativue }) => nativue.ios)
  const linkedNames = new Set(packages.map(({ name }) => name))

  return packages.map(({ name, directory, nativue, requires }) => ({
    module: moduleName(name),
    sources: join(directory, nativue.ios.sources),
    plugin: nativue.ios.plugin,
    dependencies: nativue.ios.dependencies ?? [],
    // Linked packages it depends on (a map provider on @nativue/maps): their modules, to import.
    modules: requires.filter((required) => linkedNames.has(required)).map(moduleName),
  }))
}

/** native/<name>/ios: module App<Name> (not <Name>, which could hide a system module like Photos). */
function appPlugins(appDirectory) {
  const nativeDirectory = join(appDirectory, 'native')
  if (!existsSync(nativeDirectory)) return []

  // native/extensions holds extension targets, not modules.
  return readdirSync(nativeDirectory).flatMap((name) => {
    if (name === 'extensions') return []

    const sources = join(nativeDirectory, name, 'ios')
    if (!existsSync(sources)) return []

    const settingsPath = join(nativeDirectory, name, 'nativue.json')
    const settings = existsSync(settingsPath) ? readJson(settingsPath) : {}

    return [
      {
        module: `App${moduleName(name)}`,
        sources,
        plugin: `${moduleName(name)}Plugin`,
        dependencies: settings.ios?.dependencies ?? [],
      },
    ]
  })
}

/** SwiftPM's identity of a package: the last part of its URL, without .git, lowercased. */
function packageIdentity(url) {
  return url
    .replace(/\.git$/, '')
    .split('/')
    .pop()
    .toLowerCase()
}

/** One `.package` per URL: the first plugin to list a package sets its version. */
function swiftPackages(plugins) {
  const versionsByUrl = new Map()
  plugins.forEach(({ dependencies }) =>
    dependencies.forEach(({ url, from }) => versionsByUrl.has(url) || versionsByUrl.set(url, from)),
  )

  return [...versionsByUrl].map(
    ([url, from]) => `        .package(url: "${url}", from: "${from}"),\n`,
  )
}

function packageManifest(plugins, corePath) {
  const nativue = '.product(name: "Nativue", package: "core")'
  const pluginTargets = plugins.map(({ module, dependencies, modules = [] }) => {
    const products = dependencies.flatMap(({ url, products }) =>
      products.map((product) => `.product(name: "${product}", package: "${packageIdentity(url)}")`),
    )
    const targetDependencies = [nativue, ...modules.map((name) => `"${name}"`), ...products].join(
      ', ',
    )

    return `        .target(name: "${module}", dependencies: [${targetDependencies}], path: "Sources/${module}"),\n`
  })
  const listDependencies = [nativue, ...plugins.map(({ module }) => `"${module}"`)].join(', ')

  return `// swift-tools-version: 5.9
// Generated by nativue prebuild from the app's packages: rewritten on every build.
import PackageDescription

let package = Package(
    name: "NativuePlugins",
    platforms: [.iOS("15.1")],
    products: [.library(name: "NativuePlugins", targets: ["${LIST_TARGET}"])],
    dependencies: [
        .package(path: "${corePath}"),
${swiftPackages(plugins).join('')}    ],
    targets: [
${pluginTargets.join('')}        .target(name: "${LIST_TARGET}", dependencies: [${listDependencies}], path: "Sources/${LIST_TARGET}"),
    ]
)
`
}

function pluginList(plugins) {
  const imports = plugins.map(({ module }) => `import ${module}\n`).join('')
  const instances = plugins.map(({ plugin }) => `${plugin}()`).join(', ')

  return `// Generated by nativue prebuild from the app's packages: rewritten on every build.
@_exported import Nativue
${imports}
public let nativuePlugins: [NativuePlugin] = [${instances}]
`
}

/**
 * ios/NativuePlugins, as prebuild entries by path relative to ios/: its Package.swift, the plugin
 * list and, per package, a link to its sources. coreDirectory: @nativue/core's folder, which holds
 * its Package.swift.
 */
export function iosPluginFiles(appDirectory, coreDirectory) {
  const plugins = [...iosPlugins(appDirectory), ...appPlugins(appDirectory)]
  const pluginsDirectory = join(appDirectory, 'ios', PLUGINS_DIRECTORY)
  const sourcesDirectory = join(pluginsDirectory, 'Sources')
  const links = plugins.map(({ module, sources }) => [
    `${PLUGINS_DIRECTORY}/Sources/${module}`,
    { symlink: toPosixPath(relative(sourcesDirectory, sources)) },
  ])

  return {
    [`${PLUGINS_DIRECTORY}/Package.swift`]: packageManifest(
      plugins,
      toPosixPath(relative(pluginsDirectory, coreDirectory)),
    ),
    [`${PLUGINS_DIRECTORY}/Sources/${LIST_TARGET}/Plugins.swift`]: pluginList(plugins),
    ...Object.fromEntries(links),
  }
}
