// Downloads Google's Material Symbols Outlined font and its codepoints at a commit of
// google/material-design-icons, then writes font/ (with the commit and each file's SHA-256, which the
// tests check) and the names' types (scripts/generate-types.mjs, on a Mac). Run with the commit of the
// "Update Symbols" to take:
//   npm run update-font -w @nativue/symbols -- <commit>
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { generateTypes } from './generate-types.mjs'

const REPOSITORY_URL = 'https://raw.githubusercontent.com/google/material-design-icons'
const SOURCE_DIRECTORY = 'variablefont'
const SOURCE_NAME = 'MaterialSymbolsOutlined[FILL,GRAD,opsz,wght]'
const FILES = { 'material_symbols.ttf': '.ttf', 'material_symbols.codepoints': '.codepoints' }

const [commit] = process.argv.slice(2)
// The types need macOS' SF Symbols list: stop before changing font/ rather than leave them behind it.
if (process.platform !== 'darwin') {
  console.error('update-font runs on a Mac: it also regenerates the SF Symbols types')
  process.exit(1)
}
if (!/^[0-9a-f]{40}$/.test(commit ?? '')) {
  console.error('usage: npm run update-font -w @nativue/symbols -- <full commit sha>')
  process.exit(1)
}

async function download(extension) {
  const url = `${REPOSITORY_URL}/${commit}/${SOURCE_DIRECTORY}/${encodeURIComponent(SOURCE_NAME)}${extension}`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)

  return Buffer.from(await response.arrayBuffer())
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

const hashes = {}

for (const [file, extension] of Object.entries(FILES)) {
  const data = await download(extension)

  writeFileSync(new URL(`../font/${file}`, import.meta.url), data)
  hashes[file] = sha256(data)
}

const source = { repository: 'google/material-design-icons', commit, sha256: hashes }

writeFileSync(
  new URL('../font/source.json', import.meta.url),
  `${JSON.stringify(source, null, 2)}\n`,
)
console.log(
  `font/: Material Symbols Outlined from google/material-design-icons@${commit.slice(0, 10)}`,
)
generateTypes()
