// cli/inspector.mjs: the relay between Chrome DevTools and the apps, and what it answers itself.
import assert from 'node:assert'
import http from 'node:http'
import WebSocket from 'ws'
import { createInspector } from '../cli/inspector.mjs'

const SOURCE_MAP = '{"version":3}'

const inspector = createInspector(0, (url) => (url === 'main.bundle.js' ? 'var bundle = 1' : null))
const server = http
  .createServer({ requireHostHeader: false }, (request, response) => {
    if (request.url === '/json/list') return inspector.handleList(request, response)

    response.end(SOURCE_MAP)
  })
  .on('upgrade', inspector.upgrade)

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

const address = `127.0.0.1:${server.address().port}`

function open(url) {
  return new Promise((resolve) => {
    const socket = new WebSocket(url)

    socket.on('open', () => resolve(socket))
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
const device = await open(`ws://${address}/inspector/device?name=Demo%20(iOS)`)
const [target] = await (await fetch(`http://${address}/json/list`)).json()
assert.equal(target.id, 'demo-ios')
assert.equal(target.title, 'Demo (iOS)')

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

// What Hermes doesn't answer: the bundle's source, and the source map read through IO.read.
assert.deepEqual(
  await command(devtools, { id: 1, method: 'Debugger.getScriptSource', params: { scriptId: '7' } }),
  { id: 1, result: { scriptSource: 'var bundle = 1' } },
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

device.close()
server.close()
process.stdout.write('ok - inspector\n')
process.exit(0)
