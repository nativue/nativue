// The logic that keeps native's markers, lines and clusters in step with <MapView>'s children.
import assert from 'node:assert'
import { anchorPoint, diffItems } from '../src/children.ts'
import {
  clusterMembers,
  coordinatesToSeparate,
  nativeClustering,
  usedClusteringOptions,
} from '../src/clustering.ts'

const SAO_PAULO = { latitude: -23.55052, longitude: -46.63331 }

function marker(id, overrides = {}) {
  return {
    kind: 'marker',
    id,
    coordinate: SAO_PAULO,
    title: null,
    subtitle: null,
    color: null,
    image: null,
    hasContent: false,
    anchor: { x: 0.5, y: 1 },
    cluster: true,
    zIndex: 0,
    ...overrides,
  }
}

const line = {
  kind: 'polyline',
  id: 'line',
  coordinates: [SAO_PAULO],
  strokeColor: null,
  strokeWidth: 2,
  zIndex: 0,
}

// The first render sends everything.
let { changes, sent } = diffItems(new Map(), [marker('1'), marker('2'), line])
assert.deepStrictEqual(
  changes.added.map(({ id }) => id),
  ['1', '2', 'line'],
)
assert.deepStrictEqual(changes.updated, [])
assert.deepStrictEqual(changes.removed, [])

// Nothing changed: nothing goes to native.
;({ changes } = diffItems(sent, [marker('1'), marker('2'), line]))
assert.strictEqual(changes, null)

// Only the moved marker, the new one and the removed line.
const moved = marker('2', { coordinate: { latitude: -22.9, longitude: -43.2 } })
;({ changes, sent } = diffItems(sent, [marker('1'), moved, marker('3')]))
assert.deepStrictEqual(changes.added, [marker('3')])
assert.deepStrictEqual(changes.updated, [moved])
assert.deepStrictEqual(changes.removed, ['line'])
assert.deepStrictEqual([...sent.keys()], ['1', '2', '3'])

// Hundreds of markers, one changing: one update.
const many = Array.from({ length: 500 }, (_, index) => marker(String(index)))
;({ sent } = diffItems(new Map(), many))
many[250] = marker('250', { title: 'Changed' })
;({ changes } = diffItems(sent, many))
assert.deepStrictEqual(
  changes.updated.map(({ id }) => id),
  ['250'],
)
assert.strictEqual(changes.added.length + changes.removed.length, 0)

assert.deepStrictEqual(anchorPoint('bottom'), { x: 0.5, y: 1 })
assert.deepStrictEqual(anchorPoint('center'), { x: 0.5, y: 0.5 })
assert.deepStrictEqual(anchorPoint({ x: 0, y: 0 }), { x: 0, y: 0 })

// Clustering: off, the defaults, and options kept in range.
const toColor = (color) => (color === 'red' ? 0xff0000ff : color.startsWith('#') ? 1 : null)
assert.strictEqual(nativeClustering(false, toColor), null)
assert.strictEqual(nativeClustering(undefined, toColor), null)
assert.deepStrictEqual(nativeClustering(true, toColor), {
  radius: 50,
  minPoints: 2,
  color: 1,
  textColor: 1,
  size: 40,
})
assert.deepStrictEqual(
  nativeClustering(
    { radius: 0, minPoints: 1.4, color: 'red', textColor: 'nope', size: 30 },
    toColor,
  ),
  {
    radius: 1,
    minPoints: 2,
    color: 0xff0000ff,
    textColor: 1,
    size: 30,
  },
)
// An option given as undefined keeps its default.
assert.deepStrictEqual(nativeClustering({ radius: undefined, size: undefined }, toColor), {
  radius: 50,
  minPoints: 2,
  color: 1,
  textColor: 1,
  size: 40,
})
assert.deepStrictEqual(usedClusteringOptions(true), [])
assert.deepStrictEqual(usedClusteringOptions({ radius: 80, color: 'red' }), [
  'clustering.radius',
  'clustering.color',
])

// A cluster's markers, without one removed since native grouped it.
const markers = new Map([
  ['1', marker('1')],
  ['2', moved],
  ['3', marker('3')],
])
assert.deepStrictEqual(
  clusterMembers(['1', '2', 'gone'], markers).map(({ id }) => id),
  ['1', '2'],
)

// Zooming in to split it: each place once.
assert.deepStrictEqual(coordinatesToSeparate([marker('1'), marker('3'), moved]), [
  SAO_PAULO,
  moved.coordinate,
])

console.log('maps children: ok')
