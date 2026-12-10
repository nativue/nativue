// The dev server's inspector: it relays Chrome DevTools' messages to the apps' Hermes debugger and
// back. Apps connect to /inspector/device?name=…; Chrome lists them from /json/list (chrome://inspect,
// with localhost:<port> under "Discover network targets") and connects to /inspector/debug?device=<id>.
import { randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'

// A device that stops answering (its network dropped without closing) leaves the list after this.
const PING_INTERVAL_MS = 10_000

/**
 * scriptSource(url): the text of a script the app ran (main.bundle.js), which Hermes doesn't give back.
 */
export function createInspector(port, scriptSource) {
  const server = new WebSocketServer({ noServer: true })
  /**
   * id → { name, socket, debuggerSocket, scriptURLsById }: one DevTools per app; a second one replaces
   * the first.
   */
  const devicesById = new Map()
  /** What Network.loadNetworkResource fetched, until DevTools reads it with IO.read. */
  const streamsById = new Map()

  function connectDevice(socket, name) {
    const id = deviceId(name)
    const device = { name, socket, debuggerSocket: null, scriptURLsById: new Map() }

    let isAlive = true
    const pinger = setInterval(() => {
      if (!isAlive) return socket.terminate()

      isAlive = false
      socket.ping()
    }, PING_INTERVAL_MS)

    devicesById.set(id, device)
    socket.on('pong', () => (isAlive = true))
    socket.on('message', (message) => {
      const text = message.toString()

      if (text.includes('"Debugger.scriptParsed"')) rememberScript(device, text)
      device.debuggerSocket?.send(text)
    })
    socket.on('close', () => {
      clearInterval(pinger)
      devicesById.delete(id)
      device.debuggerSocket?.close()
    })
  }

  function rememberScript(device, scriptParsed) {
    try {
      const { params } = JSON.parse(scriptParsed)

      device.scriptURLsById.set(params.scriptId, params.url)
    } catch {} // not the event after all: a string that only contains its name
  }

  // From the name: a DevTools left open reconnects to the app after the dev server or the app restarts.
  function deviceId(name) {
    const base = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    let id = base
    let copy = 1

    while (devicesById.has(id)) id = `${base}-${++copy}`

    return id
  }

  function connectDebugger(socket, device) {
    const sendToDevice = (envelope) => device.socket.send(JSON.stringify(envelope))

    device.debuggerSocket?.close()
    device.debuggerSocket = socket
    sendToDevice({ event: 'attach' })
    socket.on('message', async (message) => {
      const text = message.toString()

      // Anything thrown here would take the dev server down: a malformed command gets an error.
      try {
        const command = JSON.parse(text)
        const answer = await answerFromServer(command, device)

        if (answer) socket.send(JSON.stringify({ id: command.id, ...answer }))
        else sendToDevice({ event: 'message', message: text })
      } catch (error) {
        socket.send(JSON.stringify({ error: { code: -32700, message: error.message } }))
      }
    })
    socket.on('close', () => {
      if (device.debuggerSocket !== socket) return

      device.debuggerSocket = null
      sendToDevice({ event: 'detach' })
    })
  }

  /**
   * What Hermes doesn't answer and the dev server can: a script's source, and the source map, which
   * DevTools asks the app for and reads in parts (IO.read). null: the app answers.
   */
  async function answerFromServer({ method, params = {} }, device) {
    if (method === 'Debugger.getScriptSource') {
      const source = await scriptSource(device.scriptURLsById.get(params.scriptId))

      return source === null
        ? { error: { code: -32000, message: 'The dev server has no source for this script' } }
        : { result: { scriptSource: source } }
    }
    if (method === 'Network.loadNetworkResource') {
      const response = await fetch(params.url).catch(() => null)
      const body = await response?.text().catch(() => null)

      if (body == null) {
        return { result: { resource: { success: false, netErrorName: 'net::ERR_FAILED' } } }
      }

      const streamId = randomUUID()

      streamsById.set(streamId, body)

      return {
        result: {
          resource: { success: response.ok, httpStatusCode: response.status, stream: streamId },
        },
      }
    }
    if (method === 'IO.read' && streamsById.has(params.handle)) {
      const data = streamsById.get(params.handle)

      streamsById.set(params.handle, '')

      return { result: { data, eof: data === '', base64Encoded: false } }
    }
    if (method === 'IO.close' && streamsById.has(params.handle)) {
      streamsById.delete(params.handle)

      return { result: {} }
    }

    return null
  }

  function upgrade(request, socket, head) {
    const { pathname, searchParams } = new URL(request.url, 'http://localhost')
    const device = devicesById.get(searchParams.get('device'))

    if (pathname === '/inspector/device') {
      server.handleUpgrade(request, socket, head, (webSocket) =>
        connectDevice(webSocket, searchParams.get('name') ?? 'App'),
      )
    } else if (pathname === '/inspector/debug' && device) {
      server.handleUpgrade(request, socket, head, (webSocket) => connectDebugger(webSocket, device))
    } else {
      socket.destroy()
    }
  }

  /** Chrome's discovery: one target per connected app. */
  function handleList(request, response) {
    const host = request.headers.host ?? `localhost:${port}`
    const targets = [...devicesById].map(([id, device]) => {
      const webSocketAddress = `${host}/inspector/debug?device=${id}`

      return {
        id,
        title: device.name,
        description: 'nativue app',
        type: 'node',
        webSocketDebuggerUrl: `ws://${webSocketAddress}`,
        devtoolsFrontendUrl: `devtools://devtools/bundled/js_app.html?experiments=true&v8only=true&ws=${webSocketAddress}`,
      }
    })

    sendJSON(response, targets)
  }

  function handleVersion(_request, response) {
    sendJSON(response, { Browser: 'nativue', 'Protocol-Version': '1.3' })
  }

  // Chrome's discovery client reads a Content-Length body, not a chunked one.
  function sendJSON(response, value) {
    const body = JSON.stringify(value)

    response.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      Connection: 'close',
    })
    response.end(body)
  }

  return { upgrade, handleList, handleVersion }
}
