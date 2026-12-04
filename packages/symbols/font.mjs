// The font Android draws Material Symbols with: material-symbols' Outlined as TrueType (Android doesn't
// read woff2), each icon's codepoint by name, and, for release builds, a copy with only the icons the
// app's bundle names.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Blob, Buffer as ShapingBuffer, Face, Font, shape } from 'harfbuzzjs'

const require = createRequire(import.meta.url)
const decompressWoff2 = require('wawoff2/decompress.js')
const MATERIAL_SYMBOLS_DIRECTORY = dirname(require.resolve('material-symbols/package.json'))
const SUBSETTER_PATH = join(dirname(require.resolve('harfbuzzjs')), 'harfbuzz-subset.wasm')

export const FONT_ASSET = 'material_symbols.ttf'
export const CODEPOINTS_ASSET = 'material_symbols.codepoints'
// The axes <SystemIcon> doesn't set, at their defaults: a release font keeps only FILL and wght.
const PINNED_AXES = { GRAD: 0, opsz: 24 }
// harfbuzzjs' subsetter has a fixed 65 MB of memory, and past about a thousand icons it drops the
// variations without failing. Above this, release builds keep the whole font.
export const MAX_SUBSET_ICONS = 800
// HB_MEMORY_MODE_READONLY: HarfBuzz reads the font where it is.
const READ_ONLY = 2
const QUOTED_NAME = /["'`]([a-z0-9_]+)["'`]/g

function versionOf(packageJsonPath) {
  return JSON.parse(readFileSync(packageJsonPath, 'utf8')).version
}

// This package's version too: a later one may make the files differently.
function cacheKey() {
  const ownVersion = versionOf(new URL('./package.json', import.meta.url))
  const materialSymbolsVersion = versionOf(join(MATERIAL_SYMBOLS_DIRECTORY, 'package.json'))

  return `${ownVersion}-${materialSymbolsVersion}`
}

// Written whole or not at all: a run cut short, or two at once, never leave half a file another reads.
function writeFileAtomically(path, data) {
  const temporaryPath = `${path}.${process.pid}.tmp`

  writeFileSync(temporaryPath, data)
  renameSync(temporaryPath, path)
}

function iconNames() {
  const types = readFileSync(join(MATERIAL_SYMBOLS_DIRECTORY, 'index.d.ts'), 'utf8')
  const list = types.match(/\[[\s\S]*?\]/)[0].replace(/,\s*\]$/, ']')

  return JSON.parse(list)
}

/** "name hex" lines, as Google's .codepoints files: each name shaped into its glyph, then its codepoint. */
function codepointLines(fontData) {
  const font = new Font(new Face(new Blob(fontData)))
  const codepointsByGlyph = new Map()

  for (const codepoint of font.face.collectUnicodes()) {
    codepointsByGlyph.set(font.nominalGlyph(codepoint), codepoint)
  }

  return iconNames()
    .map((name) => {
      const buffer = new ShapingBuffer()

      buffer.addText(name)
      buffer.guessSegmentProperties()
      shape(font, buffer)

      const [glyph, ...rest] = buffer.getGlyphInfos()
      const codepoint = rest.length === 0 ? codepointsByGlyph.get(glyph.codepoint) : undefined

      return codepoint && `${name} ${codepoint.toString(16)}`
    })
    .filter(Boolean)
    .join('\n')
}

/** The whole font and its codepoints, made once per version under cacheDirectory. */
export async function fullFont(cacheDirectory) {
  const directory = join(cacheDirectory, cacheKey())
  const font = join(directory, FONT_ASSET)
  const codepoints = join(directory, CODEPOINTS_ASSET)

  if (!existsSync(font) || !existsSync(codepoints)) {
    const woff2 = readFileSync(join(MATERIAL_SYMBOLS_DIRECTORY, 'material-symbols-outlined.woff2'))
    const fontData = Buffer.from(await decompressWoff2(woff2))

    mkdirSync(directory, { recursive: true })
    writeFileAtomically(codepoints, codepointLines(fontData))
    writeFileAtomically(font, fontData)
  }

  return { font, codepoints }
}

export function readCodepoints(path) {
  return new Map(
    readFileSync(path, 'utf8')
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
export function releaseAssets({ font, codepoints }, codes) {
  const codepointsByName = readCodepoints(codepoints)
  const used = usedCodepoints(codes, codepointsByName)

  if (used.length > MAX_SUBSET_ICONS) return null

  const fontData = subsetFont(readFileSync(font), used)
  const usedSet = new Set(used)
  const lines = [...codepointsByName]
    .filter(([, codepoint]) => usedSet.has(codepoint))
    .map(([name, codepoint]) => `${name} ${codepoint.toString(16)}`)

  return fontData && { font: fontData, codepoints: lines.join('\n') }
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
