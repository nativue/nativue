// The font Android draws Material Symbols with: Google's Outlined font and its codepoints, in font/
// (scripts/update-font.mjs), and, for release builds, a copy with only the icons the app's bundle names.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const SUBSETTER_PATH = join(dirname(require.resolve('harfbuzzjs')), 'harfbuzz-subset.wasm')

export const FONT_ASSET = 'material_symbols.ttf'
export const CODEPOINTS_ASSET = 'material_symbols.codepoints'
export const FONT_PATH = fileURLToPath(new URL(`./font/${FONT_ASSET}`, import.meta.url))
export const CODEPOINTS_PATH = fileURLToPath(new URL(`./font/${CODEPOINTS_ASSET}`, import.meta.url))
// The axes <SystemIcon> doesn't set, at their defaults: a release font keeps only FILL and wght.
const PINNED_AXES = { GRAD: 0, opsz: 24 }
// harfbuzzjs' subsetter has a fixed 65 MB of memory, and past about a thousand icons it drops the
// variations without failing. Above this, release builds keep the whole font.
export const MAX_SUBSET_ICONS = 800
// HB_MEMORY_MODE_READONLY: HarfBuzz reads the font where it is.
const READ_ONLY = 2
const QUOTED_NAME = /["'`]([a-z0-9_]+)["'`]/g

/** Each name's codepoint; some names are aliases, sharing one. */
export function readCodepoints() {
  return new Map(
    readFileSync(CODEPOINTS_PATH, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [name, hex] = line.split(' ')

        return [name, Number.parseInt(hex, 16)]
      }),
  )
}

/** The codepoints of the icons named whole in quotes in code: a name built from parts isn't found. */
export function usedCodepoints(codes, codepointsByName) {
  const codepoints = new Set()

  for (const code of codes) {
    for (const [, name] of code.matchAll(QUOTED_NAME)) {
      if (codepointsByName.has(name)) codepoints.add(codepointsByName.get(name))
    }
  }

  return [...codepoints]
}

function axisTag(name) {
  return [...name].reduce((tag, character) => (tag << 8) | character.charCodeAt(0), 0) >>> 0
}

/** The font with only these codepoints, or null when the subsetter fails. Synchronous: its wasm has no imports. */
export function subsetFont(fontData, codepoints) {
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(SUBSETTER_PATH)))
    .exports
  const fontPointer = wasm.malloc(fontData.length)

  new Uint8Array(wasm.memory.buffer).set(fontData, fontPointer)

  const blob = wasm.hb_blob_create(fontPointer, fontData.length, READ_ONLY, 0, 0)
  const face = wasm.hb_face_create(blob, 0)
  const input = wasm.hb_subset_input_create_or_fail()
  const unicodes = wasm.hb_subset_input_unicode_set(input)

  codepoints.forEach((codepoint) => wasm.hb_set_add(unicodes, codepoint))
  for (const [axis, value] of Object.entries(PINNED_AXES)) {
    wasm.hb_subset_input_pin_axis_location(input, face, axisTag(axis), value)
  }

  const subset = wasm.hb_subset_or_fail(face, input)
  const subsetBlob = subset && wasm.hb_face_reference_blob(subset)
  const length = subsetBlob ? wasm.hb_blob_get_length(subsetBlob) : 0
  const data =
    length > 0 && Buffer.from(wasm.memory.buffer, wasm.hb_blob_get_data(subsetBlob, 0), length)

  return data ? Buffer.from(data) : null
}

/**
 * A release build's font and codepoints, with only the icons the code names: a name left out has no
 * codepoint, so it shows nothing rather than the font's empty box. null: keep the whole font.
 */
export function releaseAssets(codes) {
  const codepointsByName = readCodepoints()
  const used = usedCodepoints(codes, codepointsByName)

  if (used.length > MAX_SUBSET_ICONS) return null

  const fontData = subsetFont(readFileSync(FONT_PATH), used)
  const usedSet = new Set(used)
  const lines = [...codepointsByName]
    .filter(([, codepoint]) => usedSet.has(codepoint))
    .map(([name, codepoint]) => `${name} ${codepoint.toString(16)}`)

  return fontData && { font: fontData, codepoints: lines.join('\n') }
}

// Written whole or not at all: a build cut short never leaves half a file a release build reads.
function writeFileAtomically(path, data) {
  const temporaryPath = `${path}.${process.pid}.tmp`

  writeFileSync(temporaryPath, data)
  renameSync(temporaryPath, path)
}

/**
 * Release builds take app/src/release's assets over app/src/main's whole ones. Without assets, the
 * ones an earlier build left go, so release builds fall back to the whole font.
 */
export function writeReleaseAssets(androidDirectory, assets) {
  const directory = join(androidDirectory, 'app', 'src', 'release', 'assets')
  const fontPath = join(directory, FONT_ASSET)
  const codepointsPath = join(directory, CODEPOINTS_ASSET)

  if (!assets) {
    rmSync(fontPath, { force: true })
    rmSync(codepointsPath, { force: true })
    return
  }

  mkdirSync(directory, { recursive: true })
  writeFileAtomically(codepointsPath, assets.codepoints)
  writeFileAtomically(fontPath, assets.font)
}
