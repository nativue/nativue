// Hermes for iOS, which the app's Xcode project links and embeds (ios-project.mjs): its debug build in
// Debug, with Chrome DevTools' agent, and its release build otherwise. Both are the iOS slices of Maven
// Central's hermes-ios, hosted in this repository's releases, downloaded once to the user's cache and
// linked from ios/.nativue/hermes. The same Hermes version as hermes-android (android/build.gradle.kts)
// and hermes-compiler (package.json): bytecode only runs on the Hermes that compiled it.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const VERSION = '260318099.0.8'
const RELEASE_URL = `https://github.com/nativue/nativue/releases/download/hermes-${VERSION}`
const BUILDS = {
  debug: {
    file: 'hermesvm-debug.xcframework.zip',
    checksum: '3b2a0eb60c3281251f92fda559d413bfa52112c704aacefb84c4f66626693d1f',
  },
  release: {
    file: 'hermesvm.xcframework.zip',
    checksum: '9147f0187b5790e6c478cfd3de4de585666fa2af34a67dc8a0e8243ff0ff580d',
  },
}

/** Where ios-project.mjs's build settings look for them, relative to ios/. */
export const HERMES_DIRECTORY = '.nativue/hermes'

/** Downloads what's missing, then links ios/.nativue/hermes/<build> to the cache. */
export async function installHermes(iosDirectory) {
  const cacheDirectory = join(homedir(), 'Library', 'Caches', 'nativue', `hermes-${VERSION}`)

  for (const [build, { file, checksum }] of Object.entries(BUILDS)) {
    const buildDirectory = join(cacheDirectory, build)

    if (!existsSync(join(buildDirectory, 'hermesvm.xcframework'))) {
      await download(`${RELEASE_URL}/${file}`, checksum, buildDirectory)
    }
    link(buildDirectory, join(iosDirectory, HERMES_DIRECTORY, build))
  }
}

async function download(url, checksum, destination) {
  console.log(`Downloading Hermes for iOS (${url.split('/').pop()})…`)
  const response = await fetch(url)

  if (!response.ok) throw new Error(`Couldn't download ${url}: HTTP ${response.status}`)

  const zip = Buffer.from(await response.arrayBuffer())
  const actualChecksum = createHash('sha256').update(zip).digest('hex')

  if (actualChecksum !== checksum) {
    throw new Error(`${url} doesn't have the expected checksum (${actualChecksum}): not using it`)
  }

  // Unzipped beside it, then moved in: an interrupted download never looks finished.
  mkdirSync(join(destination, '..'), { recursive: true })
  const temporaryDirectory = mkdtempSync(`${destination}-`)
  const zipPath = join(temporaryDirectory, 'hermes.zip')

  writeFileSync(zipPath, zip)
  execFileSync('ditto', ['-x', '-k', zipPath, temporaryDirectory])
  rmSync(zipPath)
  rmSync(destination, { recursive: true, force: true })
  renameSync(temporaryDirectory, destination)
}

function link(target, path) {
  rmSync(path, { force: true })
  mkdirSync(join(path, '..'), { recursive: true })
  symlinkSync(target, path)
}
