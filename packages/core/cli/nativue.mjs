#!/usr/bin/env node
// The nativue CLI, run from the app's folder:
//   nativue prebuild [ios | android] [--force]
//                                  generates ios/ and android/ from nativue.config.ts (dev, build and
//                                    run do it first); --force discards changes made to them by hand
//   nativue build                  bundles src/app/ into ios/App/main.bundle.js (and, with an android/
//                                    folder, android/app/src/main/assets/main.bundle.js); Hermes bytecode
//                                    with --production; --no-prebuild leaves ios/ and android/ as they are
//   nativue dev                    serves the app and updates it on save, keeping its state where it can
//                                    (i and a in its terminal build and open the app; r reloads it)
//   nativue run <ios | android>    builds, installs and opens the app on a simulator or emulator, then
//                                    keeps going as `nativue dev` (unless one is already running);
//                                    --device for a phone, --device <name or id> for a given one;
//                                    --no-dev only opens the app
// With a dev server running, to look at the app and drive it (what coding agents check their work with):
//   nativue reload                 reloads every connected app
//   nativue logs                   what the apps printed, their red screens and the bundler's errors
//   nativue tree                   the screen's views: type, text, label, style, what's pressable
//   nativue press <text or label>  presses what says it, as a tap would
//   nativue navigate <path>        opens a route, e.g. /items/42
//   nativue screenshot <ios | android> [--output file.png]
//                                  saves the simulator's or emulator's screen and prints its path
//   tree, press and navigate take --platform ios | android when both apps are connected
import { build, createLogger, createServer, loadConfigFromFile, transformWithOxc } from 'vite'
import vue from '@vitejs/plugin-vue'
import http from 'node:http'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, watch } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters, styleText } from 'node:util'
import { APP_COMMANDS, runAppCommand } from './app-commands.mjs'
import { compileToBytecode } from './hermes.mjs'
import { installHermes } from './hermes-ios.mjs'
import { hotPrelude } from './hot-prelude.mjs'
import { createInspector } from './inspector.mjs'
import { resolvePlugins } from './plugins.mjs'
import { writeRouteTypes } from './routes.mjs'
import { linkNativePackages, PLATFORMS, prebuild } from './prebuild.mjs'
import { runOnAndroid, runOnIOS } from './run.mjs'
import { keepStatusBarStyle } from './status-bar-style.mjs'
import { createSymbolicator, framedFiles } from './symbolicate.mjs'

const PORT = 40836 // 0x9F84, from #0E9F84, the nativue green
const MAX_POST_LENGTH = 1_000_000 // characters, of what the app posts: a stack, console output
const MAX_COMMAND_RESULT_LENGTH = 50_000_000 // characters: `nativue tree` of a long list
const LOG_COLORS = { info: 'blue', debug: 'gray', warn: 'yellow', error: 'red' }
const PLATFORM_WIDTH = 'android'.length
const BUNDLE_DIRECTORY = 'ios/App'
const BUNDLE_PATH = `${BUNDLE_DIRECTORY}/main.bundle.js`
const ANDROID_ASSETS_DIRECTORY = 'android/app/src/main/assets'
const KEEPALIVE_INTERVAL_MS = 15000
const UNANSWERED_UPDATE_TIMEOUT_MS = 10000
const COMMAND_TIMEOUT_MS = 5000
// What `nativue logs` shows: the app's console, its errors and the bundler's, last ones first kept.
const MAX_RECENT_LOGS = 500
const recentLogs = []
// What a release build leaves out: logs slow the JavaScript thread and land in the device's log, which
// Android keeps readable. warn, error and assert stay, for problems in the field.
const DEVELOPMENT_CONSOLE_METHODS = [
  'log',
  'info',
  'debug',
  'trace',
  'table',
  'dir',
  'group',
  'groupCollapsed',
  'groupEnd',
]

const NATIVE_COMPONENT_TAGS = [
  'View',
  'Text',
  'Button',
  'ScrollView',
  'SafeAreaView',
  'TextInput',
  'KeyboardAvoidingView',
  'Image',
  'Switch',
  'ActivityIndicator',
  'Modal',
]

function frameworkPath(relativePath) {
  return fileURLToPath(new URL(`../${relativePath}`, import.meta.url))
}

// hermesc ships with the hermes-compiler package, one binary per host system.
// A production bundle becomes bytecode; the Android app packages its assets folder, so it gets a copy.
function finishBundle(mode) {
  return {
    name: 'nativue-finish-bundle',
    writeBundle() {
      if (mode === 'production') compileToBytecode(BUNDLE_PATH)
      if (!existsSync('android')) return

      mkdirSync(ANDROID_ASSETS_DIRECTORY, { recursive: true })
      copyFileSync(BUNDLE_PATH, `${ANDROID_ASSETS_DIRECTORY}/main.bundle.js`)
    },
  }
}

// A .vue file's <style> would become CSS that native views never read: warn instead of dropping it
// silently, once per file, and leave the CSS out of the build.
function ignoreStyleBlocks() {
  const warnedFiles = new Set()

  return {
    name: 'nativue-ignore-style-blocks',
    enforce: 'pre',
    load(id) {
      if (!id.includes('?vue&type=style')) return null

      const file = relative(process.cwd(), id.split('?')[0])
      if (!warnedFiles.has(file)) {
        warnedFiles.add(file)
        this.warn(
          `${file}: <style> blocks aren't supported, native views don't read CSS. Use StyleSheet or @nativue/tailwind instead: https://github.com/nativue/nativue/blob/main/docs/styling.md`,
        )
      }

      return ''
    },
  }
}

// `async function*` or an `async *method()`.
const ASYNC_GENERATOR = /\basync\s+function\s*\*|\basync\s*\*\s*[\w$[#"']/

// Hermes runs no async generators (libraries like axios have them): a file that has one is lowered to
// ES2017, where Oxc rewrites them on top of plain generators. Only those files, so the rest keeps its
// modern syntax.
function lowerAsyncGenerators() {
  return {
    name: 'nativue-lower-async-generators',
    enforce: 'post',
    async transform(code, id) {
      if (!ASYNC_GENERATOR.test(code)) return null

      const { code: lowered, map } = await transformWithOxc(code, id.split('?')[0], {
        lang: 'js',
        target: 'es2017',
        sourcemap: true,
      })

      return { code: lowered, map }
    },
  }
}

const CONFIG_FILES = [
  'nativue.config.ts',
  'nativue.config.mts',
  'nativue.config.js',
  'nativue.config.mjs',
]
const PLUGIN_RUNTIMES_MODULE = 'virtual:nativue/plugin-runtimes'

// nativue.config.ts, when the app has one (see config.d.mts).
async function loadAppConfig() {
  const configFile = CONFIG_FILES.find((file) => existsSync(file))
  if (!configFile) return {}

  const { config } = await loadConfigFromFile(
    { command: 'build', mode: 'development' },
    configFile,
    process.cwd(),
    'silent',
  )

  return config
}

// The entry imports this module first: it imports each plugin's runtime module.
function pluginRuntimes(plugins) {
  const resolvedId = `\0${PLUGIN_RUNTIMES_MODULE}`
  const imports = plugins
    .filter((plugin) => plugin.runtime)
    .map((plugin) => `import ${JSON.stringify(plugin.runtime)}`)

  return {
    name: 'nativue-plugin-runtimes',
    resolveId: (id) => (id === PLUGIN_RUNTIMES_MODULE ? resolvedId : null),
    load: (id) => (id === resolvedId ? imports.join('\n') : null),
  }
}

const appConfig = await loadAppConfig()
const appPlugins = await resolvePlugins(process.cwd(), appConfig.plugins).catch((error) => {
  console.error(`\n${error.message}`)
  process.exit(1)
})
const APP_VITE_PLUGINS = [
  pluginRuntimes(appPlugins),
  ...appPlugins.flatMap((plugin) => plugin.vite ?? []),
]

/**
 * Each method an empty function the minifier then drops with its call, even where the call's value is
 * used (`onPress: () => console.log(item)`). Arguments that do something still run.
 */
function withoutDevelopmentLogs() {
  return Object.fromEntries(
    DEVELOPMENT_CONSOLE_METHODS.flatMap((method) => [
      [`console.${method}`, '(() => {})'],
      [`globalThis.console.${method}`, '(() => {})'],
    ]),
  )
}

function viteConfig({ mode, plugins = [] }) {
  // Vite reads the mode from NODE_ENV: development builds keep each component's file (for errors).
  process.env.NODE_ENV = mode

  return {
    configFile: false,
    root: process.cwd(),
    mode,
    plugins: [
      vue({
        template: {
          compilerOptions: {
            isCustomElement: (tag) => NATIVE_COMPONENT_TAGS.includes(tag),
            nodeTransforms: [keepStatusBarStyle],
            // Long static runs would become an HTML string for innerHTML, which native views can't take.
            hoistStatic: false,
          },
        },
      }),
      ignoreStyleBlocks(),
      lowerAsyncGenerators(),
      routeTypes(),
      ...APP_VITE_PLUGINS,
      finishBundle(mode),
      ...plugins,
    ],
    // Compiled templates and app code import from 'vue': point them to the native renderer. A package
    // installed from a folder with its own node_modules gets the app's @nativue/core too, not a second one.
    resolve: {
      alias: [
        { find: /^vue$/, replacement: frameworkPath('src/renderer.ts') },
        { find: /^@nativue\/core$/, replacement: frameworkPath('src/renderer.ts') },
        { find: /^@nativue\/core\/router$/, replacement: frameworkPath('src/router.ts') },
        { find: /^@\//, replacement: `${process.cwd()}/src/` },
      ],
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify(mode),
      ...(mode === 'production' ? withoutDevelopmentLogs() : {}),
    },
    build: {
      lib: {
        entry: frameworkPath('src/entry.ts'),
        formats: ['iife'],
        name: 'NativueApp',
        fileName: () => 'main.bundle.js',
      },
      outDir: BUNDLE_DIRECTORY,
      emptyOutDir: false,
      minify: mode === 'production',
    },
  }
}

// src/routes.d.ts follows src/app: written on each build, and when a route file comes or goes.
function routeTypes() {
  return {
    name: 'nativue-route-types',
    buildStart: () => writeRouteTypes(),

    watchChange(file, { event }) {
      if (event !== 'update' && file.replaceAll('\\', '/').includes('/src/app/')) writeRouteTypes()
    },
  }
}

// Full bundle mode skips the plugins' handleHotUpdate. @vitejs/plugin-vue's tells a template-only change
// apart, so the component re-renders and keeps its state, and tells the app which file changed: run it
// for every change, before it's rebuilt.
function vueHotUpdates(sendToApps) {
  let vuePlugin

  return {
    name: 'nativue-vue-hot-updates',

    configResolved(config) {
      vuePlugin = config.plugins.find((plugin) => plugin.name === 'vite:vue')
    },

    async watchChange(file) {
      if (!existsSync(file)) return

      await vuePlugin.handleHotUpdate({
        file,
        modules: [],
        read: () => readFileSync(file, 'utf8'),
        // Full bundle mode has no module graph: the rebuild picks up a changed type import.
        server: { ws: { send: sendToApps }, moduleGraph: { getModulesByFile: () => undefined } },
      })
    },
  }
}

// Vite's full bundle mode builds the app and, on save, a patch with the changed modules. Each app
// runtime is a Vite client: the dev server speaks Vite's protocol for it and relays updates over SSE.
async function dev() {
  // Stopping is how the dev server ends, so not a failure npm reports; exiting runs the exit handler,
  // which stops the app builds, where a signal's default death wouldn't.
  for (const signal of ['SIGINT', 'SIGHUP', 'SIGTERM']) process.on(signal, () => process.exit(0))

  const connectedApps = new Set()
  // A source map, read once until the code changes: every message to the apps is a reload, an update
  // or a keepalive.
  const sourceMapsByFile = new Map()
  // The last bundle each platform's app downloaded (?platform=), for DevTools: Hermes doesn't give a
  // script's source back.
  const lastBundlesByPlatform = new Map()
  const sendToApps = (message) => {
    sourceMapsByFile.clear()
    connectedApps.forEach((response) => response.write(message))
  }
  const config = viteConfig({
    mode: 'development',
    plugins: [vueHotUpdates((payload) => sendToApps(`data: hot ${JSON.stringify(payload)}\n\n`))],
  })
  const vite = await createServer({
    ...config,
    customLogger: rememberingLogger(),
    experimental: { bundledDev: true },
    server: { host: '127.0.0.1', port: PORT + 1, watch: {} },
    build: {
      ...config.build,
      lib: false,
      // As the lib build does: an imported image is a data: URL, which the app loads with no server.
      assetsInlineLimit: () => true,
      rolldownOptions: {
        input: frameworkPath('src/entry.ts'),
        experimental: { devMode: { lazy: false } },
      },
    },
  })
  await vite.listen()

  const viteURL = `http://127.0.0.1:${vite.httpServer.address().port}`
  const socketsByClientId = new Map()
  const silenceTimersByClientId = new Map()
  let reloadTimer = null

  function reloadApps() {
    clearTimeout(reloadTimer)
    reloadTimer = setTimeout(() => {
      socketsByClientId.forEach((socket) => socket.close())
      socketsByClientId.clear()
      console.log(`reload -> ${connectedApps.size} app(s)`)
      sendToApps('data: reload\n\n')
    }, 50)
  }

  function sendToVite(clientId, message) {
    const socket = socketsByClientId.get(clientId)
    if (!socket) return

    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    else socket.addEventListener('open', () => socket.send(JSON.stringify(message)), { once: true })
  }

  function disconnect(clientId) {
    socketsByClientId.get(clientId)?.close()
    socketsByClientId.delete(clientId)
  }

  // A runtime replaced since (the app reopened or reconnected) never answers an update: forget its client.
  function expectAnswer(clientId) {
    if (silenceTimersByClientId.has(clientId)) return

    silenceTimersByClientId.set(
      clientId,
      setTimeout(() => disconnect(clientId), UNANSWERED_UPDATE_TIMEOUT_MS),
    )
  }

  function connectToVite(clientId) {
    const socket = new WebSocket(
      `${viteURL.replace('http', 'ws')}/?token=${vite.config.webSocketToken}`,
      'vite-hmr',
    )
    socketsByClientId.set(clientId, socket)
    socket.addEventListener('message', ({ data }) => {
      const payload = JSON.parse(data)
      if (payload.type === 'bundled-dev-update') {
        expectAnswer(clientId)
        sendToApps(`data: hot ${JSON.stringify({ ...payload, clientId })}\n\n`)
      } else if (payload.type === 'full-reload' && !payload.ifFallback) {
        reloadApps()
      }
    })
    sendToVite(clientId, { type: 'custom', event: 'vite:client-connected', data: { clientId } })
  }

  function handleEvents(request, response) {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    response.write('data: reload\n\n') // a freshly connected app grabs the latest bundle
    connectedApps.add(response)
    request.on('close', () => connectedApps.delete(response))
  }

  async function handleBundle(request, response) {
    // Hot updates leave the bundle Vite serves behind: a reload would run the code from before them.
    await vite.environments.client.bundledDev.devEngine.ensureLatestBuildOutput()
    const bundle = await fetch(`${viteURL}/assets/entry.js`)
    if (!bundle.ok) {
      response.writeHead(503, { 'Content-Type': 'text/plain' })
      response.end('The bundle is still building')
      return
    }

    const clientId = randomUUID()
    connectToVite(clientId)
    // Fetched by DevTools, on this computer: localhost, whatever address the app used.
    const code = (await bundle.text()).replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '')
    const body = `${hotPrelude(clientId, `http://${request.headers.host}`)}${code}\n//# sourceMappingURL=http://localhost:${PORT}/bundle.js.map\n`
    const platform = new URL(request.url, 'http://localhost').searchParams.get('platform')

    lastBundlesByPlatform.set(platform, body)
    response.writeHead(200, {
      'Content-Type': 'application/javascript',
      'Content-Length': Buffer.byteLength(body),
    })
    response.end(body)
  }

  async function handleHotMessage(request, response) {
    const { clientId, message } = JSON.parse(await readBody(request))
    clearTimeout(silenceTimersByClientId.get(clientId))
    silenceTimersByClientId.delete(clientId)
    if (message.event !== 'nativue:received') sendToVite(clientId, message)
    response.writeHead(204).end()
  }

  // A patch: Vite serves it from memory, as an ES module the app evaluates as a script.
  async function handlePatch(request, response) {
    const patch = await fetch(`${viteURL}${request.url}`)
    response.writeHead(patch.status, { 'Content-Type': 'application/javascript' })
    response.end((await patch.text()).replace(/;\s*export \{\}\s*$/, ''))
  }

  async function sourceMapOf(file) {
    if (file === 'main.bundle.js') {
      return {
        sourceMap: await (await fetch(`${viteURL}/assets/entry.js.map`)).json(),
        directory: `${BUNDLE_DIRECTORY}/assets`,
        lineOffset: hotPrelude('', '').split('\n').length - 1,
      }
    }

    const sourceMap = await fetch(`${viteURL}/${file}.map`)

    return sourceMap.ok ? { sourceMap: await sourceMap.json(), directory: BUNDLE_DIRECTORY } : null
  }

  function cachedSourceMapOf(file) {
    if (!sourceMapsByFile.has(file)) {
      const sourceMap = sourceMapOf(file)

      sourceMapsByFile.set(file, sourceMap)
      sourceMap.catch(() => sourceMapsByFile.delete(file))
    }

    return sourceMapsByFile.get(file)
  }

  /** The text with its stack frames pointing at the app's files. */
  async function symbolicate(text) {
    const files = [...framedFiles(text)]

    if (files.length === 0) return text

    const sourceMaps = await Promise.all(files.map(cachedSourceMapOf))
    const symbolicateFrames = createSymbolicator(
      Object.fromEntries(
        files.map((file, index) => [file, sourceMaps[index]]).filter(([, map]) => map),
      ),
    )

    return symbolicateFrames(text)
  }

  // An app built before /red-screen posts the stack alone; it gets it back pointing at the app's files.
  async function handleSymbolicate(request, response) {
    const text = await symbolicate(await readBody(request))

    response.writeHead(200, { 'Content-Type': 'text/plain' })
    response.end(text)
  }

  // The error a red screen shows: printed, kept for `nativue logs`, and its stack sent back pointing at
  // the app's files.
  async function handleRedScreen(request, response) {
    const { platform, message, details } = JSON.parse(await readBody(request))
    const symbolicatedDetails = await symbolicate(details)

    printLog(platform, 'error', `red screen: ${message}\n${symbolicatedDetails}`)
    response.writeHead(200, { 'Content-Type': 'text/plain' })
    response.end(symbolicatedDetails)
  }

  // What the app's console prints (hot-client.js).
  async function handleLog(request, response) {
    const { platform, entries } = JSON.parse(await readBody(request))

    // Without a source map (Vite restarting), a stack prints as the app sent it.
    for (const { level, text } of entries) {
      printLog(platform, level, await symbolicate(text).catch(() => text))
    }
    response.writeHead(204).end()
  }

  function handleReload(_request, response) {
    reloadApps()
    response.writeHead(204).end()
  }

  function handleRecentLogs(_request, response) {
    const text = recentLogs.map(({ platform, level, text }) => `${platform} ${level}: ${text}`)

    response.writeHead(200, { 'Content-Type': 'text/plain' })
    response.end(text.join('\n'))
  }

  const pendingCommands = new Map()

  // Asks the connected apps (or the one on `platform`) to run a dev tool: the first answer wins.
  // Asks one app, so a press never happens twice: with several connected, the caller names the platform.
  function runInApp({ name, args = [], platform }) {
    if (connectedApps.size === 0) {
      return Promise.reject(
        new Error('No app is connected: open it with `npm run ios` or `npm run android`.'),
      )
    }
    if (connectedApps.size > 1 && !platform) {
      return Promise.reject(
        new Error(
          `${connectedApps.size} apps are connected: pick one with --platform ios or --platform android.`,
        ),
      )
    }

    const id = randomUUID()

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingCommands.delete(id)
        reject(new Error(`No app${platform ? ` on ${platform}` : ''} answered.`))
      }, COMMAND_TIMEOUT_MS)

      pendingCommands.set(id, { resolve, timer })
      sendToApps(
        `data: hot ${JSON.stringify({ type: 'nativue:command', id, name, args, platform })}\n\n`,
      )
    })
  }

  async function handleCommand(request, response) {
    try {
      const answer = await runInApp(JSON.parse(await readBody(request)))

      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(answer))
    } catch (error) {
      response.writeHead(503, { 'Content-Type': 'text/plain' })
      response.end(error.message)
    }
  }

  async function handleCommandResult(request, response) {
    const answer = JSON.parse(await readBody(request, MAX_COMMAND_RESULT_LENGTH))
    const pending = pendingCommands.get(answer.id)

    if (pending) {
      clearTimeout(pending.timer)
      pendingCommands.delete(answer.id)
      pending.resolve(answer)
    }
    response.writeHead(204).end()
  }

  // Vite's map, shifted by the prelude's lines, for DevTools. Files outside src/ (nativue, Vue) are
  // ignored: stepping skips them and the call stack hides them.
  async function handleBundleSourceMap(_request, response) {
    const { sourceMap, directory, lineOffset } = await sourceMapOf('main.bundle.js')
    const appDirectory = resolve('src')
    const ignoreList = sourceMap.sources.flatMap((source, index) =>
      resolve(directory, source).startsWith(appDirectory + sep) ? [] : [index],
    )

    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(
      JSON.stringify({
        ...sourceMap,
        mappings: ';'.repeat(lineOffset) + sourceMap.mappings,
        ignoreList,
      }),
    )
  }

  const inspector = createInspector(
    PORT,
    (url, platform) =>
      url === 'main.bundle.js' ? (lastBundlesByPlatform.get(platform) ?? null) : null,
    symbolicate,
  )
  const routes = {
    '/events': handleEvents,
    '/bundle.js': handleBundle,
    '/bundle.js.map': handleBundleSourceMap,
    '/json': inspector.handleList,
    '/json/list': inspector.handleList,
    '/json/version': inspector.handleVersion,
    '/hot': handleHotMessage,
    '/symbolicate': handleSymbolicate,
    '/red-screen': handleRedScreen,
    '/log': handleLog,
    '/reload': handleReload,
    '/logs': handleRecentLogs,
    '/command': handleCommand,
    '/command-result': handleCommandResult,
  }

  http
    // Chrome's discovery (chrome://inspect) asks for /json without a Host header.
    .createServer({ requireHostHeader: false }, (request, response) => {
      const handle = routes[new URL(request.url, 'http://localhost').pathname] ?? handlePatch
      Promise.resolve(handle(request, response)).catch(() => {
        response.writeHead(400).end() // an aborted or oversized post: never take the server down
      })
    })
    .on('upgrade', inspector.upgrade)
    // Limitation: Every interface, so phones reach it, and anyone on the network can download the bundle
    // and drive the app (/command), or debug it (/inspector).
    .listen(PORT, () => printDevServerHeader(process.stdin.isTTY))

  process.on('exit', stopAppBuilds)

  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true)
    // Keys come in chunks: a slow terminal can send several together.
    process.stdin.on('data', (keys) => {
      for (const key of keys.toString().toLowerCase()) {
        // ctrl+c and ctrl+d, which raw mode turns into keys.
        if (key === '\x03' || key === '\x04') process.exit(0)
        if (key === 'r') reloadApps()
        if (key === 'i') openApp('ios')
        if (key === 'a') openApp('android')
        if (key === 'j') openDevTools(inspector.devToolsURLs())
      }
    })
  }

  // The bundle only watches the files it has: one added or removed (a new route) needs a new build.
  // Editors that save by renaming a temporary file keep the file there, which isn't a change.
  const sourceFiles = new Set(readdirSync('src', { recursive: true }))
  let restartTimer = null
  watch('src', { recursive: true }, (_event, file) => {
    if (!file || existsSync(`src/${file}`) === sourceFiles.has(file)) return

    if (sourceFiles.has(file)) sourceFiles.delete(file)
    else sourceFiles.add(file)

    clearTimeout(restartTimer)
    restartTimer = setTimeout(async () => {
      await vite.restart()
      reloadApps()
    }, 100)
  })

  // Without a keepalive, URLSession drops the idle connection.
  setInterval(() => sendToApps(':\n\n'), KEEPALIVE_INTERVAL_MS)
}

function rememberLog(platform, level, text) {
  recentLogs.push({ platform, level, text })
  if (recentLogs.length > MAX_RECENT_LOGS) recentLogs.shift()
}

// Vite's errors and warnings (a .vue file that doesn't compile) also go to `nativue logs`.
function rememberingLogger() {
  const logger = createLogger()
  const rememberedOnce = new Set()
  const levelByMethod = { warn: 'warn', warnOnce: 'warn', error: 'error' }

  for (const [method, level] of Object.entries(levelByMethod)) {
    const log = logger[method]

    logger[method] = (message, options) => {
      const isRepeated = method === 'warnOnce' && rememberedOnce.has(message)

      if (!isRepeated) rememberLog('vite', level, stripVTControlCharacters(message))
      if (method === 'warnOnce') rememberedOnce.add(message)
      log(message, options)
    }
  }

  return logger
}

/** Each line after the first starts under the first's text, past the platform. */
function printLog(platform, level, text) {
  rememberLog(platform, level, text)

  const color = LOG_COLORS[level]
  const aligned = text.replaceAll('\n', `\n${' '.repeat(PLATFORM_WIDTH + 1)}`)

  console.log(
    `${styleText('dim', platform.padEnd(PLATFORM_WIDTH))} ${color ? styleText(color, aligned) : aligned}`,
  )
}

async function readBody(request, maxLength = MAX_POST_LENGTH) {
  let text = ''
  for await (const chunk of request) {
    text += chunk
    if (text.length > maxLength) throw new Error('body too long')
  }

  return text
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.listen(port, () => server.close(() => resolve(true)))
  })
}

const RUNNERS = { ios: runOnIOS, android: runOnAndroid }

// `--device` alone is true; followed by a name or id, that.
function deviceOption(args) {
  const index = args.indexOf('--device')
  if (index === -1) return undefined

  const value = args[index + 1]

  return value === undefined || value.startsWith('--') ? true : value
}

async function runApp(platform, args) {
  await build(viteConfig({ mode: 'development' }))
  await RUNNERS[platform]({ device: deviceOption(args), port: PORT })

  if (args.includes('--no-dev')) return
  if (await isPortFree(PORT)) return dev()

  console.log('\nA dev server is already running: the app reloads from it.')
}

// The platforms dev and build generate: iOS needs a Mac, where its projects build.
const LOCAL_PLATFORMS = process.platform === 'darwin' ? PLATFORMS : ['android']

const DEV_SHORTCUTS = [
  ['i', 'build and open the iOS app on a simulator', 'ios'],
  ['a', 'build and open the Android app on an emulator', 'android'],
  ['r', 'reload the apps'],
  ['j', 'open the debugger (Chrome DevTools)'],
  ['ctrl+c', 'stop'],
]

function printDevServerHeader(takesKeys) {
  console.log(
    `\n${styleText('bold', 'nativue')} dev server  ${styleText('cyan', `http://localhost:${PORT}`)}\n`,
  )

  if (!takesKeys) return

  const shortcuts = DEV_SHORTCUTS.filter(
    ([, , platform]) => !platform || LOCAL_PLATFORMS.includes(platform),
  )

  for (const [key, description] of shortcuts) {
    console.log(
      `  ${styleText('dim', '›')} ${styleText('bold', key.padEnd(6))} ${styleText('dim', description)}`,
    )
  }

  console.log()
}

// Browsers whose DevTools attach to Hermes, the first one installed opens; elsewhere, the address shows.
// ponytail: macOS only; Linux and Windows print the address to paste into Chrome.
const DEVTOOLS_BROWSERS = [
  'Google Chrome',
  'Brave Browser',
  'Microsoft Edge',
  'Arc',
  'Chromium',
  'Vivaldi',
]

/**
 * One DevTools window per connected app, each [name, url, isAttached], but for those that have one
 * open: a second would take the first's place. The address also shows, to paste if no window opens.
 */
function openDevTools(devToolsURLs) {
  if (devToolsURLs.length === 0) return console.log('No app is connected: open it, then press j.')

  const applicationFolders = ['/Applications', join(homedir(), 'Applications')]
  const browser =
    process.platform === 'darwin' &&
    DEVTOOLS_BROWSERS.find((name) =>
      applicationFolders.some((folder) => existsSync(join(folder, `${name}.app`))),
    )

  for (const [name, url, isAttached] of devToolsURLs) {
    if (isAttached) {
      console.log(`${name}: DevTools is open already`)
      continue
    }
    if (browser) spawn('open', ['-a', browser, url], { stdio: 'ignore' })
    console.log(
      `${name}: ${browser ? `opening DevTools in ${browser}; or paste` : 'paste'} ${url} in Chrome`,
    )
  }
}

// The builds `i` and `a` started, by platform: stopped with the dev server.
const appBuilds = new Map()
// One at a time: both write the same bundle.
let lastAppBuild = Promise.resolve()

// `nativue run <platform> --no-dev` in its own process: the build doesn't hold up this server, which the
// app then loads from.
function openApp(platform) {
  if (!LOCAL_PLATFORMS.includes(platform)) return console.log('Building the iOS app needs a Mac.')
  if (appBuilds.has(platform)) return console.log(`The ${platform} app is already being built.`)

  appBuilds.set(platform, null)
  lastAppBuild = lastAppBuild.then(() => buildAndOpenApp(platform))
}

function buildAndOpenApp(platform) {
  console.log(`\n${styleText('bold', `› Building the ${platform} app`)}`)

  return new Promise((resolve) => {
    // Its own process group: stopping the dev server stops xcodebuild or Gradle under it too.
    const child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), 'run', platform, '--no-dev'],
      {
        stdio: ['ignore', 'inherit', 'inherit'],
        detached: true,
      },
    )

    function finish(failure) {
      appBuilds.delete(platform)
      if (failure) console.log(styleText('red', `The ${platform} app didn't open: ${failure}`))

      resolve()
    }

    appBuilds.set(platform, child)
    child.on('error', (error) => finish(error.message))
    child.on('exit', (code) => finish(code === 0 ? null : 'see the output above.'))
  })
}

function stopAppBuilds() {
  for (const child of appBuilds.values()) {
    try {
      if (child?.pid) process.kill(-child.pid, 'SIGTERM')
    } catch {} // already gone
  }
}

/**
 * ios/ and android/ from nativue.config.ts, or, with `prebuild: false`, only the packages' links. Then
 * the Hermes builds the iOS project links.
 */
async function generateNativeProjects(platforms, { force = false } = {}) {
  const directories = { appDirectory: process.cwd(), coreDirectory: frameworkPath('') }
  const changedPaths =
    appConfig.prebuild === false
      ? linkNativePackages({ ...directories, config: appConfig, plugins: appPlugins, platforms })
      : prebuild({ ...directories, config: appConfig, plugins: appPlugins, platforms, force })

  if (changedPaths.length > 0) console.log(`prebuild: ${changedPaths.length} file(s) updated`)
  if (platforms.includes('ios') && existsSync('ios') && process.platform === 'darwin') {
    // Offline, the JavaScript and Android still work: only an iOS build needs it.
    await installHermes(resolve('ios')).catch((error) =>
      console.warn(
        styleText('yellow', `iOS builds need Hermes, which isn't here: ${error.message}`),
      ),
    )
  }
}

const [command, ...args] = process.argv.slice(2)

try {
  // Release builds run `build --no-prebuild`: Xcode and Gradle are using the projects already.
  if (command === 'dev' || (command === 'build' && !args.includes('--no-prebuild'))) {
    await generateNativeProjects(LOCAL_PLATFORMS)
  }
  if (command === 'run' && RUNNERS[args[0]]) await generateNativeProjects([args[0]])

  if (command === 'prebuild') {
    if (appConfig.prebuild === false) {
      throw new Error(
        'nativue.config.ts has prebuild: false, so the app keeps ios/ and android/ by hand.',
      )
    }

    const platforms = PLATFORMS.filter((platform) => args.includes(platform))
    await generateNativeProjects(platforms.length > 0 ? platforms : PLATFORMS, {
      force: args.includes('--force'),
    })
  } else if (command === 'dev') {
    await dev()
  } else if (command === 'build') {
    await build(
      viteConfig({
        mode: args.includes('--production') ? 'production' : 'development',
      }),
    )
  } else if (command === 'run' && RUNNERS[args[0]]) {
    await runApp(args[0], args.slice(1))
  } else if (APP_COMMANDS.includes(command)) {
    await runAppCommand(command, args, PORT)
  } else {
    console.log(
      'usage: nativue <prebuild [ios | android] [--force] | dev | build [--production] [--no-prebuild] | run <ios | android> [--device [name or id]] [--no-dev] | reload | logs | tree | press <text> | navigate <path> | screenshot <ios | android>>',
    )
    process.exitCode = 1
  }
} catch (error) {
  console.error(`\n${error.message}`)
  process.exitCode = 1
}
