// cli/status-bar-style.mjs: a static style on <StatusBar> reaches it as the bar's style, not parsed CSS.
import assert from 'node:assert'
import { compileTemplate } from 'vue/compiler-sfc'
import { keepStatusBarStyle } from '../cli/status-bar-style.mjs'

function compiled(source) {
  const { code, errors } = compileTemplate({
    source,
    filename: 'Screen.vue',
    id: 'screen',
    compilerOptions: { nodeTransforms: [keepStatusBarStyle] },
  })
  assert.deepEqual(errors, [])

  return code
}

assert.match(compiled('<StatusBar style="light" />'), /style: "light"/)
assert.match(compiled('<View><status-bar style="dark" /></View>'), /style: "dark"/)

// Bound styles and other elements' styles are left to Vue.
assert.match(
  compiled('<StatusBar :style="barStyle" />'),
  /style: _normalizeStyle\(_ctx\.barStyle\)/,
)
assert.match(compiled('<View style="color: red" />'), /style: {"color":"red"}/)

// A valueless style gets the prop's default.
assert.doesNotMatch(compiled('<StatusBar style />'), /style/)

console.log('ok - a static style on <StatusBar> stays a string')
