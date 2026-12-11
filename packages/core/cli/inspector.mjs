// The dev server's inspector: it relays Chrome DevTools' messages to the apps' Hermes debugger and
// back. Apps connect to /inspector/device?name=…; Chrome lists them from /json/list (chrome://inspect,
// with localhost:<port> under "Discover network targets") and connects to /inspector/debug?device=<id>.
import { randomUUID } from 'node:crypto'
import { isIP } from 'node:net'
import { WebSocketServer } from 'ws'

// A device that stops answering (its network dropped without closing) leaves the list after this.
const PING_INTERVAL_MS = 10_000
// A source map Vite is still rebuilding doesn't hold the rest of the messages longer than this.
const SYMBOLICATE_TIMEOUT_MS = 1000
// The events that show an error's stack as text: the console's values and uncaught exceptions.
const STACK_EVENTS = new Set(['Runtime.consoleAPICalled', 'Runtime.exceptionThrown'])

/**
 * scriptSource(url, platform): the text of a script the app ran (main.bundle.js), which Hermes doesn't
 * give back. symbolicate(text): the text with its stack frames pointing at the app's files.
 */
export function createInspector(port, scriptSource, symbolicate) {
  const server = new WebSocketServer({ noServer: true })
  /**
   * id → { name, platform, socket, debuggerSocket, lastMessageSent, scriptURLsById,
   * debuggerEnableIds }: one DevTools per app; a second one replaces the first.
   */
  const devicesById = new Map()
  /** What Network.loadNetworkResource fetched, until DevTools reads it with IO.read. */
  const streamsById = new Map()

  function connectDevice(socket, name, platform) {
    const id = deviceId(name)
    const device = {
      name,
      platform,
      socket,
      debuggerSocket: null,
      lastMessageSent: Promise.resolve(),
      scriptURLsById: new Map(),
      debuggerEnableIds: new Set(),
    }

    let isAlive = true
    const pinger = setInterval(() => {
      if (!isAlive) return socket.terminate()

      isAlive = false
      socket.ping()
    }, PING_INTERVAL_MS)

    // The same app back, before its old connection timed out: a DevTools left open finds it again.
    // ponytail: two simulators of one app share a name and take it from each other; add the device's
    // name to the id if that bites.
    devicesById.get(id)?.socket.terminate()
    devicesById.set(id, device)
    socket.on('pong', () => (isAlive = true))
    socket.on('message', (message) => {
      const text = message.toString()

      if (text.includes('"Debugger.scriptParsed"')) rememberScript(device, text)
      // Rewriting a stack waits for its source map: the chain keeps the messages in order, each for
      // the DevTools attached when it came.
      const debuggerSocket = device.debuggerSocket

      afterMessagesSent(device, async () =>
        debuggerSocket?.send(withDebuggerId(device, await withSourceStacks(text))),
      )
    })
    socket.on('close', () => {
      clearInterval(pinger)
      if (devicesById.get(id) === device) devicesById.delete(id)
      afterMessagesSent(device, () => device.debuggerSocket?.close())
    })
  }

  /**
   * DevTools changes no breakpoint until Debugger.enable gave it a debuggerId, which Hermes doesn't:
   * one is added to the answer.
   */
  function withDebuggerId(device, text) {
    if (device.debuggerEnableIds.size === 0 || !text.startsWith('{')) return text

    try {
      const message = JSON.parse(text)

      if (!device.debuggerEnableIds.delete(message.id) || !message.result) return text

      message.result.debuggerId ??= `nativue-${randomUUID()}`

      return JSON.stringify(message)
    } catch {
      return text // not JSON: DevTools gets it as it is
    }
  }

  function afterMessagesSent(device, send) {
    device.lastMessageSent = device.lastMessageSent.then(send).catch(() => {})
  }

  /**
   * An error's stack is text (its description, an exception's text) that DevTools shows as it is, at
   * main.bundle.js: its frames are pointed at the app's files, as on the red screen.
   */
  async function withSourceStacks(text) {
    if (!/\\n\s*at /.test(text)) return text

    try {
      const message = JSON.parse(text)

      if (!STACK_EVENTS.has(message.method)) return text

      const timeout = new Promise((_resolve, reject) =>
        setTimeout(reject, SYMBOLICATE_TIMEOUT_MS).unref(),
      )

      await Promise.race([symbolicateStrings(message), timeout])

      return JSON.stringify(message)
    } catch {
      return text // not JSON, or no source map in time: DevTools gets it as it is
    }
  }

  async function symbolicateStrings(value) {
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === 'string') value[key] = await symbolicate(child)
      else if (child && typeof child === 'object') await symbolicateStrings(child)
    }
  }

  function rememberScript(device, scriptParsed) {
    try {
      const { params } = JSON.parse(scriptParsed)

      device.scriptURLsById.set(params.scriptId, params.url)
    } catch {} // not the event after all: a string that only contains its name
  }

  // From the name: a DevTools left open reconnects to the app after the dev server or the app restarts.
  function deviceId(name) {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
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

        if (command.method === 'Debugger.enable') device.debuggerEnableIds.add(command.id)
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
   * What Hermes doesn't answer and the dev server can: where breakpoints can go, a script's source, and
   * the source map, which DevTools asks the app for and reads in parts (IO.read). null: the app answers.
   */
  async function answerFromServer({ method, params = {} }, device) {
    // Hermes keeps no list of where a breakpoint can go, and DevTools won't place one without it: the
    // place it asks about is one.
    if (method === 'Debugger.getPossibleBreakpoints')
      return { result: { locations: [params.start] } }
    if (method === 'Debugger.getScriptSource') {
      const source = await scriptSource(device.scriptURLsById.get(params.scriptId), device.platform)

      return source === null
        ? { error: { code: -32000, message: 'The dev server has no source for this script' } }
        : { result: { scriptSource: source } }
    }
    if (method === 'Network.loadNetworkResource') {
      // Only the dev server's own files (the source map): anyone reaching it mustn't read other services.
      const response = isDevServerURL(params.url) ? await fetch(params.url).catch(() => null) : null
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

  function isDevServerURL(url) {
    const { protocol, hostname, port: urlPort } = URL.parse(url) ?? {}

    return (
      protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(hostname) &&
      Number(urlPort) === port
    )
  }

  /**
   * A web page could drive the app through a WebSocket, which CORS doesn't stop: only DevTools and the
   * apps (with no Origin) connect, by this computer's name or address, not a domain pointed at it.
   */
  function isTrusted({ headers }) {
    const hostname = (headers.host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '')
    const isLocal = hostname === 'localhost' || hostname.endsWith('.local') || isIP(hostname) !== 0

    return isLocal && (!headers.origin || headers.origin.startsWith('devtools://'))
  }

  function upgrade(request, socket, head) {
    const { pathname, searchParams } = new URL(request.url, 'http://localhost')
    const device = devicesById.get(searchParams.get('device'))

    if (!isTrusted(request)) {
      socket.destroy()
    } else if (pathname === '/inspector/device') {
      server.handleUpgrade(request, socket, head, (webSocket) =>
        connectDevice(webSocket, searchParams.get('name') ?? 'App', searchParams.get('platform')),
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
        devtoolsFrontendUrl: devToolsURL(webSocketAddress),
      }
    })

    sendJSON(response, targets)
  }

  /**
   * DevTools' address for each connected app, by name, and whether one is attached already: what the
   * dev server's `j` opens.
   */
  function devToolsURLs() {
    return [...devicesById].map(([id, device]) => [
      device.name,
      devToolsURL(`127.0.0.1:${port}/inspector/debug?device=${id}`),
      device.debuggerSocket !== null,
    ])
  }

  function devToolsURL(webSocketAddress) {
    return `devtools://devtools/bundled/js_app.html?experiments=true&v8only=true&ws=${encodeURIComponent(webSocketAddress)}`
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

  return { upgrade, handleList, handleVersion, devToolsURLs }
}
