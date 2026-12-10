// src/routes.d.ts, from the files in src/app.
import assert from 'node:assert'
import { routeTypes } from '../cli/routes.mjs'

const types = routeTypes([
  'index.vue',
  '_layout.vue',
  '+not-found.vue',
  '(tabs)/_layout.vue',
  '(tabs)/index.vue',
  '(tabs)/items/[id].vue',
  'docs/[...rest].vue',
  'settings/index.vue',
  'orders/[order-id].vue',
  '(tabs)/+not-found.vue',
])

assert.ok(types.includes(`    '/': {}\n`))
assert.ok(types.includes(`    '/docs/[...rest]': { rest: string[] }\n`))
assert.ok(types.includes(`    '/items/[id]': { id: string }\n`))
assert.ok(types.includes(`    '/settings': {}\n`))
assert.equal(types.match(/'\/': /g).length, 1) // index.vue and (tabs)/index.vue are the same route
assert.ok(!types.includes('_layout'))
assert.ok(types.includes(`    '/orders/[order-id]': {}\n`)) // not a param for the router either
assert.ok(types.includes(`    '/+not-found': {}\n`)) // a page there; only the root one is the not-found page
console.log('ok - routes from files: groups, index, params and catch-alls, layouts left out')
