// cli/inspector.mjs: the relay between Chrome DevTools and the apps, and what it answers itself.
import assert from 'node:assert'
import http from 'node:http'
import WebSocket from 'ws'
import { createInspector } from '../cli/inspector.mjs'

const SOURCE_MAP = '{"version":3}'

// The dev server's port: the inspector only fetches its own files.
const server = http.createServer({ requireHostHeader: false }, (request, response) => {
  if (request.url === '/json/list') return inspector.handleList(request, response)

  response.end(SOURCE_MAP)
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

const port = server.address().port
const address = `localhost:${port}`
const inspector = createInspector(
  port,
  (url, platform) => (url === 'main.bundle.js' ? `var platform = '${platform}'` : null),
  // As slow as reading a source map.
  async (text) => {
    await new Promise((resolve) => setTimeout(resolve, 10))

    return text.replace('main.bundle.js:2:1', 'src/app/index.vue:2:1')
  },
)

server.on('upgrade', inspector.upgrade)

/** Resolves with the open socket, or null when the server refused it. */
function open(url, headers = {}) {
  return new Promise((resolve) => {
    const socket = new WebSocket(url, { headers })

    socket.on('open', () => resolve(socket))
    socket.on('error', () => resolve(null))
  })
}

function nextMessage(socket) {
  return new Promise((resolve) =>
    socket.once('message', (data) => resolve(JSON.parse(data.toString()))),
  )
}

async function command(socket, message) {
  const answer = nextMessage(socket)

  socket.send(typeof message === 'string' ? message : JSON.stringify(message))

  return answer
}

// An app connects, and Chrome lists it by a name-based id.
const device = await open(`ws://${address}/inspector/device?name=Demo%20(iOS)&platform=ios`)
const [target] = await (await fetch(`http://${address}/json/list`)).json()
assert.equal(target.id, 'demo-ios')
assert.equal(target.title, 'Demo (iOS)')
// The dev server's j opens DevTools on it.
assert.deepEqual(inspector.devToolsURLs(), [
  [
    'Demo (iOS)',
    `devtools://devtools/bundled/js_app.html?experiments=true&v8only=true&ws=127.0.0.1%3A${port}%2Finspector%2Fdebug%3Fdevice%3Ddemo-ios`,
    false,
  ],
])

// DevTools attaches: the app hears it, and the app's events reach DevTools.
const attached = nextMessage(device)
const devtools = await open(target.webSocketDebuggerUrl)
assert.deepEqual(await attached, { event: 'attach' })
const scriptParsed = nextMessage(devtools)
device.send(
  JSON.stringify({
    method: 'Debugger.scriptParsed',
    params: { scriptId: '7', url: 'main.bundle.js' },
  }),
)
assert.equal((await scriptParsed).params.scriptId, '7')

// An error's stack text reaches DevTools pointing at the app's files, and the messages after it wait.
const error = {
  type: 'object',
  subtype: 'error',
  description: 'Error: boom\n    at setup (main.bundle.js:2:1)',
}
const logged = new Promise((resolve) => {
  const messages = []

  devtools.on('message', function collect(data) {
    messages.push(JSON.parse(data.toString()))
    if (messages.length < 2) return

    devtools.off('message', collect)
    resolve(messages)
  })
})
device.send(JSON.stringify({ method: 'Runtime.consoleAPICalled', params: { args: [error] } }))
device.send(JSON.stringify({ method: 'Runtime.executionContextsCleared' }))
const [consoleAPICalled, contextsCleared] = await logged
assert.equal(
  consoleAPICalled.params.args[0].description,
  'Error: boom\n    at setup (src/app/index.vue:2:1)',
)
assert.equal(contextsCleared.method, 'Runtime.executionContextsCleared')

// What Hermes doesn't answer: the bundle's source, and the source map read through IO.read.
assert.deepEqual(
  await command(devtools, { id: 1, method: 'Debugger.getScriptSource', params: { scriptId: '7' } }),
  { id: 1, result: { scriptSource: "var platform = 'ios'" } },
)
const { result } = await command(devtools, {
  id: 2,
  method: 'Network.loadNetworkResource',
  params: { url: `http://${address}/bundle.js.map` },
})
assert.equal(result.resource.success, true)
const read = { method: 'IO.read', params: { handle: result.resource.stream } }
assert.equal((await command(devtools, { id: 3, ...read })).result.data, SOURCE_MAP)
assert.equal((await command(devtools, { id: 4, ...read })).result.eof, true)

// Where a breakpoint can go: where DevTools asks.
const start = { scriptId: '7', lineNumber: 12, columnNumber: 2 }
assert.deepEqual(
  await command(devtools, { id: 6, method: 'Debugger.getPossibleBreakpoints', params: { start } }),
  { id: 6, result: { locations: [start] } },
)

// Debugger.enable's answer gets the debuggerId DevTools waits for, which Hermes doesn't give.
const enable = nextMessage(device)
devtools.send(JSON.stringify({ id: 7, method: 'Debugger.enable' }))
assert.equal(JSON.parse((await enable).message).method, 'Debugger.enable')
const enabled = nextMessage(devtools)
device.send(JSON.stringify({ id: 7, result: {} }))
assert.match((await enabled).result.debuggerId, /^nativue-/)

// Nothing but the dev server's own files: anyone reaching it mustn't read other services through it.
const elsewhere = await command(devtools, {
  id: 8,
  method: 'Network.loadNetworkResource',
  params: { url: 'http://localhost:1/admin' },
})
assert.equal(elsewhere.result.resource.success, false)

// A web page can't connect, as WebSockets aren't bound by CORS; nor a domain pointed at this computer.
assert.equal(await open(target.webSocketDebuggerUrl, { Origin: 'https://example.com' }), null)
assert.equal(
  await open(`ws://${address}/inspector/device?name=Evil`, { Host: `example.com:${port}` }),
  null,
)

// The rest goes to the app, as an envelope.
const forwarded = nextMessage(device)
devtools.send(JSON.stringify({ id: 5, method: 'Debugger.resume' }))
assert.equal(JSON.parse((await forwarded).message).method, 'Debugger.resume')

// A malformed command gets an error instead of taking the dev server down.
assert.equal((await command(devtools, 'not json')).error.code, -32700)

// DevTools leaves: the app hears it.
const detached = nextMessage(device)
devtools.close()
assert.deepEqual(await detached, { event: 'detach' })

// The same app back before its old connection closed takes its id again.
const closed = new Promise((resolve) => device.once('close', resolve))
const reconnected = await open(`ws://${address}/inspector/device?name=Demo%20(iOS)&platform=ios`)
await closed
const targets = await (await fetch(`http://${address}/json/list`)).json()
assert.deepEqual(
  targets.map(({ id }) => id),
  ['demo-ios'],
)

reconnected.close()
server.close()
process.stdout.write('ok - inspector\n')
process.exit(0)
