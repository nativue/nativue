// The font the plugin gives Android: the whole one with every icon's codepoint, and a release font with
// only the icons a bundle names, which keeps its FILL and wght variations.
import assert from 'node:assert'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Blob, Face, Font, Variation } from 'harfbuzzjs'
import {
  CODEPOINTS_ASSET,
  FONT_ASSET,
  fullFont,
  MAX_SUBSET_ICONS,
  readCodepoints,
  releaseAssets,
  subsetFont,
  usedCodepoints,
  writeReleaseAssets,
} from '../font.mjs'

const directory = mkdtempSync(join(tmpdir(), 'nativue-symbols-'))

function test(name, run) {
  run()
  console.log(`ok - ${name}`)
}

// A glyph's outline at two settings: different when the font varies along FILL and wght.
function varies(fontData, codepoint) {
  const font = new Font(new Face(new Blob(fontData)))
  const glyph = font.nominalGlyph(codepoint)

  font.setVariations([new Variation('FILL', 0), new Variation('wght', 400)])
  const outlined = font.glyphToPath(glyph)

  font.setVariations([new Variation('FILL', 1), new Variation('wght', 700)])

  return font.glyphToPath(glyph) !== outlined
}

try {
  const files = await fullFont(directory)
  const codepointsByName = readCodepoints(files.codepoints)
  const fontData = readFileSync(files.font)

  test('makes the whole font, with every icon by name', () => {
    assert.ok(codepointsByName.size > 3000)
    assert.equal(codepointsByName.get('home'), 0xe9b2)
    assert.ok(varies(fontData, codepointsByName.get('home')))
  })

  test('finds the names a bundle has whole in quotes, and nothing else', () => {
    const codes = [
      `h("SystemIcon",{name:{ios:"gearshape",android:"home"}})`,
      'const name = `favorite`',
    ]
    const used = usedCodepoints([...codes, "'not_an_icon' + 'sett' + 'ings'"], codepointsByName)

    assert.deepEqual(
      used.sort(),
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

    assert.equal(releaseAssets(files, [names.map((name) => `'${name}'`).join()]), null)
  })

  test('gives release builds only the named icons, codepoints included', () => {
    const assets = releaseAssets(files, [`'home'`])
    const releaseCodepoints = assets.codepoints.split('\n').map((line) => line.split(' ')[0])

    // Aliases of the same icon come along: any of its names draws it.
    assert.ok(releaseCodepoints.includes('home'))
    assert.ok(!releaseCodepoints.includes('settings'))
    assert.deepEqual([...new Face(new Blob(assets.font)).collectUnicodes()], [0xe9b2])
  })

  test('writes the release assets, and removes them to fall back to the whole font', () => {
    const androidDirectory = join(directory, 'android')
    const assetsDirectory = join(androidDirectory, 'app/src/release/assets')

    writeReleaseAssets(androidDirectory, releaseAssets(files, [`'home'`]))
    assert.ok(existsSync(join(assetsDirectory, FONT_ASSET)))
    assert.ok(existsSync(join(assetsDirectory, CODEPOINTS_ASSET)))
    writeReleaseAssets(androidDirectory, null)
    assert.ok(!existsSync(join(assetsDirectory, FONT_ASSET)))
    assert.ok(!existsSync(join(assetsDirectory, CODEPOINTS_ASSET)))
  })
} finally {
  rmSync(directory, { recursive: true, force: true })
}
