// The font the plugin gives Android: Google's, as scripts/update-font.mjs downloaded it, and a release
// font with only the icons a bundle names, which keeps its FILL and wght variations.
import assert from 'node:assert'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Blob, Face, Font, Variation } from 'harfbuzzjs'
import {
  CODEPOINTS_ASSET,
  CODEPOINTS_PATH,
  FONT_ASSET,
  FONT_PATH,
  MAX_SUBSET_ICONS,
  readCodepoints,
  releaseAssets,
  subsetFont,
  usedCodepoints,
  writeReleaseAssets,
} from '../font.mjs'

const directory = mkdtempSync(join(tmpdir(), 'nativue-symbols-'))
const source = JSON.parse(readFileSync(new URL('../font/source.json', import.meta.url), 'utf8'))
const codepointsByName = readCodepoints()
const fontData = readFileSync(FONT_PATH)

function test(name, run) {
  run()
  console.log(`ok - ${name}`)
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

// A glyph's outline at two settings: different when the font varies along FILL and wght.
function varies(data, codepoint) {
  const font = new Font(new Face(new Blob(data)))
  const glyph = font.nominalGlyph(codepoint)

  font.setVariations([new Variation('FILL', 0), new Variation('wght', 400)])
  const outlined = font.glyphToPath(glyph)

  font.setVariations([new Variation('FILL', 1), new Variation('wght', 700)])

  return font.glyphToPath(glyph) !== outlined
}

try {
  test("ships Google's files, as downloaded", () => {
    assert.equal(sha256(FONT_PATH), source.sha256[FONT_ASSET])
    assert.equal(sha256(CODEPOINTS_PATH), source.sha256[CODEPOINTS_ASSET])
    assert.ok(codepointsByName.size > 3000)
    assert.equal(codepointsByName.get('home'), 0xe9b2)
    assert.ok(varies(fontData, codepointsByName.get('home')))
  })

  test('finds the names a bundle has whole in quotes, and nothing else', () => {
    const codes = [
      `h("SystemIcon",{name:{ios:"gearshape",android:"home"}})`,
      'const name = `favorite`',
      "'not_an_icon' + 'sett' + 'ings'",
    ]

    assert.deepEqual(
      usedCodepoints(codes, codepointsByName).sort(),
      [codepointsByName.get('home'), codepointsByName.get('favorite')].sort(),
    )
  })

  test('cuts the font to those icons, keeping fill and weight', () => {
    const codepoints = ['home', 'favorite', 'settings'].map((name) => codepointsByName.get(name))
    const subset = subsetFont(fontData, codepoints)
    const face = new Face(new Blob(subset))

    assert.ok(subset.length < 20_000)
    assert.deepEqual([...face.collectUnicodes()].sort(), codepoints.sort())
    assert.deepEqual(Object.keys(face.getAxisInfos()).sort(), ['FILL', 'wght'])
    assert.ok(varies(subset, codepointsByName.get('home')))
  })

  test('keeps the whole font past the most icons it cuts', () => {
    // Some names are aliases of the same icon: one name per codepoint.
    const namesByCodepoint = new Map(
      [...codepointsByName].map(([name, codepoint]) => [codepoint, name]),
    )
    const names = [...namesByCodepoint.values()].slice(0, MAX_SUBSET_ICONS + 1)

    assert.equal(releaseAssets([names.map((name) => `'${name}'`).join()]), null)
  })

  test('gives release builds only the named icons, codepoints included', () => {
    const assets = releaseAssets([`'home'`])
    const releaseNames = assets.codepoints.split('\n').map((line) => line.split(' ')[0])

    // Aliases of the same icon come along: any of its names draws it.
    assert.ok(releaseNames.includes('home'))
    assert.ok(!releaseNames.includes('settings'))
    assert.deepEqual([...new Face(new Blob(assets.font)).collectUnicodes()], [0xe9b2])
  })

  test('writes the release assets, and removes them to fall back to the whole font', () => {
    const androidDirectory = join(directory, 'android')
    const assetsDirectory = join(androidDirectory, 'app/src/release/assets')

    writeReleaseAssets(androidDirectory, releaseAssets([`'home'`]))
    assert.ok(existsSync(join(assetsDirectory, FONT_ASSET)))
    assert.ok(existsSync(join(assetsDirectory, CODEPOINTS_ASSET)))
    writeReleaseAssets(androidDirectory, null)
    assert.ok(!existsSync(join(assetsDirectory, FONT_ASSET)))
    assert.ok(!existsSync(join(assetsDirectory, CODEPOINTS_ASSET)))
  })
} finally {
  rmSync(directory, { recursive: true, force: true })
}
