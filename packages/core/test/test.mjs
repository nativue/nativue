// Runs the demo app's bundle against a fake __native and checks the resulting view tree.
import { readFileSync } from 'node:fs'
import assert from 'node:assert'
import { createSymbolicator } from '../cli/symbolicate.mjs'
import { processColor } from '../src/colors.ts'
import { rowAt, rowOffsets } from '../src/list-window.ts'

const ROW_HEIGHT = 64
const WINDOW = { width: 390, height: 844 }
const viewsById = { 0: { type: 'root', children: [], props: {}, style: {} } }
let keyboardDismissCount = 0
const layoutAnimations = []
const animated = { nodes: {}, started: [], stopped: [], styles: {}, events: {}, dropped: [] }
const storage = new Map()
const fetchRequests = []
const abortedFetchIds = []
// Requests to /stream: the test sends their chunks; native keeps them until streamResponse.
const streamedResponses = new Map()
const blobsById = new Map()
const POSTS = [
  { id: 1, title: 'Primeiro post' },
  { id: 2, title: 'Segundo post' },
]

function detachEverywhere(childId) {
  for (const view of Object.values(viewsById)) {
    view.children = view.children.filter((id) => id !== childId)
  }
}

const reportedErrors = []
// What @nativue/haptics' native side was called with (its functions come from a plugin).
const hapticsCalls = []
// What @nativue/audio's players and recorders asked native for, as [function, id, ...arguments].
const audioCalls = []
// The texts @nativue/clipboard copied.
const copiedTexts = []
// What @nativue/image-picker's native side hands back: two photos, as if the user chose them.
const pickedMedia = [1, 2].map((index) => ({
  uri: `file:///cache/nativue-image-picker/${index}.jpg`,
  type: 'image',
  width: 400,
  height: 300,
  mimeType: 'image/jpeg',
  fileSize: 2048,
}))
const pickCalls = []
const cameraCalls = []
// What @nativue/share was asked to share.
const sharedContents = []
// @nativue/file-system's files, by URI, and the transfers it started.
const files = new Map()
const transfers = []
// The sign-ins @nativue/auth-session opened, as [url, redirectUri].
const openedSessions = []
// What @nativue/biometrics was asked to authenticate with.
const authenticationOptions = []
// What @nativue/maps' native side was asked, as [name, mapId, ...arguments].
const mapCalls = []
// What <StatusBar> and Linking.openURL asked native for.
const statusBarCalls = []
// The tab bars whose selected tab a custom bar tapped again.
const reselectedTabBarIds = []
const openedURLs = []
// What ScrollView's scrollTo and scrollToEnd asked native for.
const scrollCalls = []
// What @nativue/video's players asked native for, as [function, playerId, ...arguments].
const videoCalls = []
// The alerts shown, and the button the user presses in the next one (its index; -1 dismisses it).
const shownAlerts = []
let nextAlertAnswer = 1
// The watches @nativue/location started and stopped, as [name, watchId, options?].
const locationCalls = []
const POSITION = {
  coords: {
    latitude: -23.55052,
    longitude: -46.63331,
    accuracy: 12,
    altitude: null,
    altitudeAccuracy: null,
    heading: null,
    speed: null,
  },
  timestamp: 0,
}
// @nativue/camera's permission, granted when the screen asks for it, and the photos it took, by cameraId.
let cameraPermissionStatus = 'undetermined'
const takenPictureCameraIds = []
// The commands @nativue/webview sent, as [name, webViewId, script?].
const webViewCommands = []
// What @nativue/secure-store's native side keeps, by key.
const secureItems = new Map()
// The statements @nativue/sqlite sent, as [sql, parameters]: it gets no rows back, and a COUNT gets zeros.
const sqliteQueries = []

function fakeSqliteQuery(callId, _database, sql, parameters) {
  sqliteQueries.push([sql, parameters])
  const isCount = sql.includes('COUNT(*)')
  const result = {
    columns: isCount ? ['total', 'done'] : [],
    rows: isCount ? [[0, 0]] : [],
    changes: 0,
    lastInsertId: 0,
  }

  setTimeout(() => globalThis.__asyncFunctionFinished(callId, result, null))
}

// An async plugin function that always settles with `value`.
function resolvesWith(value) {
  return (callId) => setTimeout(() => globalThis.__asyncFunctionFinished(callId, value, null))
}

const inputFocusCalls = []

globalThis.__native = {
  'plugin:haptics.impact': (style) => hapticsCalls.push(['impact', style]),
  'plugin:haptics.notification': (type) => hapticsCalls.push(['notification', type]),
  ...Object.fromEntries(
    [
      'createPlayer',
      'replace',
      'releasePlayer',
      'play',
      'pause',
      'seek',
      'set',
      'pauseRecording',
      'releaseRecorder',
      'setMode',
      'releaseAll',
    ].map((name) => [`plugin:audio.${name}`, (...args) => audioCalls.push([name, ...args])]),
  ),
  'pluginAsync:audio.requestRecordingPermission': resolvesWith({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  }),
  'pluginAsync:audio.getRecordingPermission': resolvesWith({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  }),
  'pluginAsync:audio.record': (callId, recorderId) => {
    audioCalls.push(['record', recorderId])
    resolvesWith(null)(callId)
  },
  'pluginAsync:audio.stopRecording': (callId, recorderId) => {
    audioCalls.push(['stopRecording', recorderId])
    resolvesWith('file:///caches/nativue-audio/recording-1.m4a')(callId)
  },
  'plugin:haptics.selection': () => hapticsCalls.push(['selection']),
  'pluginAsync:clipboard.copy': (callId, text) => {
    copiedTexts.push(text)
    resolvesWith(false)(callId)
  },
  'pluginAsync:imagePicker.pick': (callId, limit, mediaTypes) => {
    pickCalls.push([limit, mediaTypes])
    resolvesWith(pickedMedia.slice(0, limit === 1 ? 1 : 2))(callId)
  },
  'pluginAsync:imagePicker.openCamera': (callId, ...options) => {
    cameraCalls.push(options)
    resolvesWith({ ...pickedMedia[0], type: 'video', duration: 4.25 })(callId)
  },
  'pluginAsync:imagePicker.getCameraPermission': resolvesWith({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  }),
  'pluginAsync:imagePicker.requestCameraPermission': resolvesWith({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  }),
  'pluginAsync:imagePicker.getPendingResult': resolvesWith(null),
  'plugin:fileSystem.paths': () => ({
    document: 'file:///app/Documents/',
    cache: 'file:///app/Caches/',
  }),
  'pluginAsync:fileSystem.readText': (callId, uri) =>
    globalThis.__asyncFunctionFinished(
      callId,
      files.get(uri) ?? null,
      files.has(uri) ? null : 'Not found',
      files.has(uri) ? undefined : 'ERR_NOT_FOUND',
    ),
  'pluginAsync:fileSystem.readBase64': resolvesWith(''),
  'pluginAsync:fileSystem.writeText': (callId, uri, text, append) => {
    files.set(uri, (append ? (files.get(uri) ?? '') : '') + text)
    resolvesWith(null)(callId)
  },
  'pluginAsync:fileSystem.writeBase64': resolvesWith(null),
  'pluginAsync:fileSystem.getInfo': (callId, uri) =>
    resolvesWith({
      exists: files.has(uri),
      isDirectory: false,
      size: files.get(uri)?.length ?? 0,
      modificationTime: files.has(uri) ? 1_700_000_000_000 : 0,
    })(callId),
  'pluginAsync:fileSystem.delete': (callId, uri) => {
    files.delete(uri)
    resolvesWith(null)(callId)
  },
  'pluginAsync:fileSystem.makeDirectory': resolvesWith(null),
  'pluginAsync:fileSystem.list': resolvesWith([]),
  'pluginAsync:fileSystem.copy': resolvesWith(null),
  'pluginAsync:fileSystem.move': resolvesWith(null),
  'pluginAsync:fileSystem.download': (callId, taskId, url, to) => {
    transfers.push(['download', url, to])
    globalThis.__nativeEvent('fileSystem.progress', { taskId, bytes: 512, totalBytes: 2048 })
    files.set(to, 'x'.repeat(2048))
    resolvesWith({ uri: to, status: 200, headers: {} })(callId)
  },
  'pluginAsync:fileSystem.upload': resolvesWith({ status: 200, headers: {}, body: '{}' }),
  'plugin:fileSystem.cancel': () => null,
  'plugin:fileSystem.cancelAll': () => null,
  'pluginAsync:fileSystem.discardDownload': resolvesWith(null),
  'plugin:device.info': () => ({
    appVersion: '1.2.0',
    buildNumber: '12',
    applicationId: 'dev.nativue.app',
    manufacturer: 'Apple',
    model: 'iPhone17,1',
    isEmulator: true,
  }),
  'plugin:localization.get': () => ({
    locales: [{ languageTag: 'pt-BR', languageCode: 'pt', regionCode: 'BR' }],
    region: 'BR',
    timeZone: 'America/Sao_Paulo',
    uses24HourClock: true,
  }),
  'plugin:crypto.randomUUID': (version) =>
    version === 7 ? '019ad2c4-6f3b-7c1e-9a4f-3b2e8d1c0a77' : '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed',
  'plugin:crypto.sha256': (text) => `sha256(${text})`,
  'pluginAsync:network.getState': resolvesWith({
    isConnected: true,
    isInternetReachable: true,
    type: 'wifi',
    isExpensive: false,
  }),
  'pluginAsync:authSession.open': (callId, url, redirectUri) => {
    openedSessions.push([url, redirectUri])

    const state = new URL(url).searchParams.get('state')

    resolvesWith({ type: 'success', url: `${redirectUri}?code=the-code&state=${state}#extra=1` })(
      callId,
    )
  },
  'pluginAsync:authSession.createPKCE': resolvesWith({
    codeVerifier: 'verifier',
    codeChallenge: 'challenge',
    codeChallengeMethod: 'S256',
  }),
  'pluginAsync:authSession.randomString': resolvesWith('random-state'),
  'pluginAsync:biometrics.getStatus': resolvesWith({
    available: true,
    enrolled: true,
    types: ['face'],
  }),
  'pluginAsync:biometrics.authenticate': (callId, options) => {
    authenticationOptions.push(options)
    resolvesWith({ success: false, error: 'canceled' })(callId)
  },
  'pluginAsync:share.share': (callId, content) => {
    sharedContents.push(content)
    resolvesWith({ completed: true, app: 'com.example.mail' })(callId)
  },
  ...Object.fromEntries(
    ['create', 'replace', 'release', 'releaseAll', 'play', 'pause', 'seek', 'set'].map((name) => [
      `plugin:video.${name}`,
      (...args) => videoCalls.push([name, ...args]),
    ]),
  ),
  ...Object.fromEntries(
    ['goBack', 'goForward', 'reload', 'stopLoading'].map((name) => [
      `pluginAsync:webView.${name}`,
      (callId, webViewId) => {
        webViewCommands.push([name, webViewId])
        resolvesWith(null)(callId)
      },
    ]),
  ),
  'pluginAsync:camera.getPermission': (callId) =>
    resolvesWith({
      status: cameraPermissionStatus,
      granted: cameraPermissionStatus === 'granted',
      canAskAgain: true,
    })(callId),
  'pluginAsync:camera.requestPermission': (callId) => {
    cameraPermissionStatus = 'granted'
    resolvesWith({ status: 'granted', granted: true, canAskAgain: true })(callId)
  },
  'pluginAsync:camera.getMicrophonePermission': resolvesWith({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  }),
  'pluginAsync:camera.requestMicrophonePermission': resolvesWith({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  }),
  'pluginAsync:camera.takePicture': (callId, cameraId) => {
    takenPictureCameraIds.push(cameraId)
    resolvesWith({ uri: 'file:///cache/nativue-camera/1.jpg', width: 3024, height: 4032 })(callId)
  },
  'pluginAsync:camera.recordVideo': resolvesWith({ uri: 'file:///cache/nativue-camera/1.mov' }),
  'pluginAsync:camera.stopRecording': resolvesWith(null),
  'pluginAsync:location.getPermission': resolvesWith({
    status: 'granted',
    granted: true,
    canAskAgain: true,
    accuracy: 'precise',
    scope: 'whenInUse',
  }),
  'pluginAsync:location.requestPermission': (callId, background) => {
    locationCalls.push(['requestPermission', background])
    resolvesWith({ status: 'granted', granted: true, canAskAgain: true, scope: 'always' })(callId)
  },
  'pluginAsync:location.getCurrentPosition': (callId, accuracy, timeout) => {
    locationCalls.push(['getCurrentPosition', accuracy, timeout])
    resolvesWith(POSITION)(callId)
  },
  'pluginAsync:location.getLastKnownPosition': resolvesWith(null),
  'pluginAsync:location.hasServicesEnabled': resolvesWith(true),
  'pluginAsync:location.enableServices': resolvesWith(true),
  'plugin:location.startWatching': (watchId, options) => {
    locationCalls.push(['startWatching', watchId, options])
  },
  'plugin:location.stopWatching': (watchId) => {
    locationCalls.push(['stopWatching', watchId])
  },
  'plugin:location.stopAllWatches': () => {
    locationCalls.push(['stopAllWatches'])
  },
  ...Object.fromEntries(
    ['animateCamera', 'fitToCoordinates'].map((name) => [
      `pluginAsync:maps.${name}`,
      (callId, ...callArguments) => {
        mapCalls.push([name, ...callArguments])
        resolvesWith(null)(callId)
      },
    ]),
  ),
  'pluginAsync:maps.getCamera': resolvesWith({
    center: { latitude: -23.5614, longitude: -46.6559 },
    zoom: 15,
    bearing: 30,
    pitch: 45,
  }),
  'plugin:maps.release': (mapId) => mapCalls.push(['release', mapId]),
  'plugin:maps.hasLocationPermission': () => true,
  'plugin:maps.releaseAll': () => mapCalls.push(['releaseAll']),
  'pluginAsync:webView.evaluate': (callId, webViewId, script) => {
    webViewCommands.push(['evaluate', webViewId, script])
    resolvesWith(JSON.stringify({ value: 'Vue.js' }))(callId)
  },
  'pluginAsync:secureStore.setItem': (callId, key, value) => {
    secureItems.set(key, value)
    resolvesWith(null)(callId)
  },
  'pluginAsync:secureStore.getItem': (callId, key) =>
    resolvesWith(secureItems.get(key) ?? null)(callId),
  'pluginAsync:secureStore.deleteItem': (callId, key) => {
    secureItems.delete(key)
    resolvesWith(null)(callId)
  },
  'pluginAsync:sqlite.query': fakeSqliteQuery,
  'pluginAsync:sqlite.batch': resolvesWith({ changes: 0, lastInsertId: 0 }),
  'pluginAsync:sqlite.iterate': resolvesWith({ cursorId: 1, columns: [], rows: [], done: true }),
  'pluginAsync:sqlite.next': resolvesWith({ rows: [], done: true }),
  'pluginAsync:sqlite.end': resolvesWith(null),
  'pluginAsync:sqlite.close': resolvesWith(null),
  'pluginAsync:notifications.getPermission': resolvesWith({
    status: 'undetermined',
    granted: false,
    canAskAgain: true,
  }),
  'pluginAsync:notifications.requestPermission': resolvesWith({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  }),
  'pluginAsync:notifications.schedule': resolvesWith('id'),
  'pluginAsync:notifications.cancel': resolvesWith(null),
  'pluginAsync:notifications.cancelAll': resolvesWith(null),
  'pluginAsync:notifications.getScheduled': resolvesWith([]),
  'pluginAsync:notifications.getLastResponse': resolvesWith(null),
  'pluginAsync:notifications.setChannel': resolvesWith(null),
  'pluginAsync:notifications.openSettings': resolvesWith(null),
  'plugin:notifications.setForegroundPresentation': () => null,
  windowSize: () => WINDOW,
  safeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
  platform: () => 'ios',
  platformVersion: () => '18.2',
  setStatusBar: (style, hidden) => statusBarCalls.push([style, hidden]),
  reselectTab: (id) => reselectedTabBarIds.push(id),
  keepSplashScreen: () => {},
  urlToReopen: () => null,
  scrollTo: (id, x, y, animated) => scrollCalls.push(['scrollTo', id, x, y, animated]),
  scrollToEnd: (id, animated) => scrollCalls.push(['scrollToEnd', id, animated]),
  alert: (callId, title, message, buttons, cancelable) => {
    shownAlerts.push({ title, message, buttons, cancelable })
    resolvesWith(nextAlertAnswer)(callId)
  },
  openURL: (callId, url) => {
    openedURLs.push(url)
    resolvesWith(!url.startsWith('nativue-missing-app:'))(callId)
  },
  colorScheme: () => 'light',

  reportError: (message, details) => reportedErrors.push({ message, details }),

  create: (id, type) => (viewsById[id] = { type, children: [], props: {}, style: {} }),

  insert: (parentId, childId, index) => {
    detachEverywhere(childId)
    viewsById[parentId].children.splice(index, 0, childId)
  },

  remove: (id, subtreeIds) => {
    assert.ok(subtreeIds.includes(id))
    detachEverywhere(id)
  },

  // Style arrives as a diff, so merge it like the native side does.
  setProp: (id, key, value) => {
    if (key === 'style') Object.assign(viewsById[id].style, value)
    else viewsById[id].props[key] = value
  },

  setText: (id, text) => (viewsById[id].text = text),

  dismissKeyboard: () => keyboardDismissCount++,
  setInputFocused: (id, focused) => inputFocusCalls.push([id, focused]),
  configureNextLayoutAnimation: (config) => layoutAnimations.push(config),

  createAnimatedNode: (id, config) => (animated.nodes[id] = config),
  dropAnimatedNode: (id) => animated.dropped.push(id),
  setAnimatedValue: (id, value) => (animated.nodes[id].value = value),
  startAnimation: (animationId, nodeId, config) => animated.started.push({ nodeId, ...config }),
  stopAnimation: (nodeId) => animated.stopped.push(nodeId),
  setAnimatedStyle: (viewId, binding) => (animated.styles[viewId] = binding),
  setAnimatedEvent: (viewId, event, mapping) => ((animated.events[viewId] ??= {})[event] = mapping),

  storageGet: (key) => storage.get(key) ?? null,
  storageSet: (key, value) => storage.set(key, value),
  storageRemove: (key) => storage.delete(key),
  storageKeys: () => [...storage.keys()],
  storageClear: () => storage.clear(),

  // Answers like the native networking would, on a later turn: the response, its data, the end.
  sendRequest: (requestId, { url, method, headers, body, responseType }) => {
    fetchRequests.push({ url, method, headers, body })
    if (url.endsWith('/stream')) return startStreamedResponse(requestId, url)
    if (url.endsWith('/offline')) {
      return setTimeout(() =>
        globalThis.__networkEvent(requestId, 'complete', { error: 'offline', timedOut: false }),
      )
    }

    const text = JSON.stringify(POSTS)
    const bytes = Buffer.from(text)
    const data =
      responseType === 'blob'
        ? { blobId: storeBlob(bytes), offset: 0, size: bytes.length, type: 'application/json' }
        : responseType === 'bytes'
          ? new Uint8Array(bytes)
          : text
    const report = (eventName, payload) => globalThis.__networkEvent(requestId, eventName, payload)

    setTimeout(() => {
      report('response', { status: 200, headers: { 'Content-Type': 'application/json' }, url })
      report('data', { data })
      report('complete', { error: null, timedOut: false })
    })
  },
  abortRequest: (requestId) => abortedFetchIds.push(requestId),
  streamResponse: (requestId) => {
    const response = streamedResponses.get(requestId)
    if (!response) return

    response.streaming = true
    response.kept.splice(0).forEach((bytes) => response.report('chunk', { data: bytes }))
  },

  blobCreate: (parts) => {
    const pieces = parts.map((part) => {
      if ('string' in part) return Buffer.from(part.string)
      if ('bytes' in part) return Buffer.from(part.bytes)

      return readBlob(part.blob)
    })
    const bytes = Buffer.concat(pieces)

    return { blobId: storeBlob(bytes), size: bytes.length }
  },
  blobRead: (blobId, offset, size, encoding) => {
    const bytes = readBlob({ blobId, offset, size })

    if (encoding === 'bytes') return new Uint8Array(bytes)

    return encoding === 'base64' ? bytes.toString('base64') : bytes.toString('utf8')
  },
  blobRelease: (blobId) => blobsById.delete(blobId),
}

function storeBlob(bytes) {
  const blobId = String(blobsById.size + 1)
  blobsById.set(blobId, bytes)

  return blobId
}

function readBlob({ blobId, offset, size }) {
  return blobsById.get(blobId).subarray(offset, offset + size)
}

// Hermes has no fetch: whatwg-fetch only installs itself where there's none.
delete globalThis.fetch

;(0, eval)(
  readFileSync(new URL('../../../examples/demo/ios/App/main.bundle.js', import.meta.url), 'utf8'),
)

// Page options and the <Tabs.Screen> order apply on the next tick (the runtime drains it before handing
// the batch to native).
await new Promise((resolve) => setTimeout(resolve))

// ---------- FlatList's windowing: rows of different heights ----------

const offsets = rowOffsets([10, 30, 20])
assert.deepEqual(offsets, [0, 10, 40, 60])
assert.equal(rowAt(offsets, 0), 0)
assert.equal(rowAt(offsets, 39), 1)
assert.equal(rowAt(offsets, 40), 2)
assert.equal(rowAt(offsets, -50), 0) // bounce past the top
assert.equal(rowAt(offsets, 500), 2) // and past the bottom
assert.equal(rowAt(rowOffsets([]), 0), 0)

// ---------- Helpers ----------

// Walks the tree from a view, so removed views don't count.
function renderedViewIds(viewId = 0) {
  return [viewId, ...viewsById[viewId].children.flatMap((childId) => renderedViewIds(childId))]
}

function renderedTexts(viewId = 0) {
  return renderedViewIds(viewId)
    .map((id) => viewsById[id])
    .filter((view) => view.type === 'Text')
    .map((view) => view.text)
}

function findViewId(predicate, rootId = 0) {
  const viewId = renderedViewIds(rootId).find((id) => predicate(viewsById[id], id))
  assert.ok(viewId !== undefined, `no rendered view matches ${predicate}`)

  return viewId
}

// Excludes the root itself: a tab's own <Screen> is not the screen inside it.
function descendantOfType(rootId, type) {
  return findViewId((view) => view.type === type && view !== viewsById[rootId], rootId)
}

// Pressable keeps a quick tap's pressed style for 130ms.
async function waitForPressRelease() {
  await new Promise((resolve) => setTimeout(resolve, 150))
  await settle()
}

function press(viewId, eventName = 'press') {
  globalThis.__dispatch(viewId, eventName)
}

function buttonTitled(title, rootId = 0) {
  return findViewId((view) => view.type === 'Button' && view.props.title === title, rootId)
}

// The outermost Pressable (or Link) showing `text`.
function pressableContaining(text, rootId = 0) {
  return findViewId(
    (view, id) => view.type === 'PressableView' && renderedTexts(id).includes(text),
    rootId,
  )
}

const settle = () => new Promise((resolve) => setTimeout(resolve))

const childScreenIds = (containerId) =>
  viewsById[containerId].children.filter((id) => viewsById[id].type === 'Screen')

const rootStackId = viewsById[0].children[0]
const rootScreenIds = () => childScreenIds(rootStackId)
const topRootScreenId = () => rootScreenIds().at(-1)

const tabBarId = findViewId((view) => view.type === 'TabBar')
const tabBar = viewsById[tabBarId]
const [welcomeTabId, exploreTabId] = childScreenIds(tabBarId)
const exploreStackId = () => descendantOfType(exploreTabId, 'ScreenStack') // lazy tab
const exploreScreenIds = () => childScreenIds(exploreStackId())
const topExploreScreenId = () => exploreScreenIds().at(-1)
const titleOf = (screenId) => viewsById[screenId].props.title

async function open(url) {
  globalThis.__openURL(`nativue://${url}`)
  await settle()

  return topExploreScreenId()
}

// ---------- Router: layouts and tabs ----------

assert.equal(viewsById[rootStackId].type, 'ScreenStack')
assert.equal(rootScreenIds().length, 1)
assert.equal(viewsById[rootScreenIds()[0]].props.headerShown, false) // (tabs) brings its own headers

// Tab icons from @nativue/icons reach the native side as their drawing, which @nativue/svg draws.
const tabBarItems = childScreenIds(tabBarId).map((id) => viewsById[id].props.tabBarItem)
assert.deepEqual(
  tabBarItems.map(({ label, badge }) => ({ label, badge })),
  [
    { label: 'Welcome', badge: undefined },
    { label: 'Explore', badge: undefined },
  ],
)
for (const { drawnIcon } of tabBarItems) {
  assert.equal(drawnIcon.drawer, 'svg')
  assert.deepEqual(drawnIcon.viewBox, [0, 0, 24, 24])
  assert.ok(drawnIcon.elements.length > 0)
}
assert.equal(tabBar.props.selectedIndex, 0)
assert.equal(tabBar.props.activeTintColor, processColor('#0e9f84'))
assert.equal(tabBar.props.inactiveTintColor, processColor('#6e6e73'))

// A page tab gets a single-screen stack for its header, hidden here.
assert.equal(viewsById[descendantOfType(welcomeTabId, 'Screen')].props.headerShown, false)

// ---------- Welcome: a native pager driven by Animated ----------

const pagerId = findViewId((view) => view.type === 'ScrollView', welcomeTabId)
const pager = viewsById[pagerId]
assert.equal(pager.props.horizontal, '') // boolean attribute
assert.equal(pager.props.pagingEnabled, '')
assert.equal(pager.props.showsHorizontalScrollIndicator, false)
assert.deepEqual(Object.keys(animated.events[pagerId].scroll), ['x'])
assert.equal(pager.props.onScroll, false) // no JS per scroll frame

// Pages are as wide as the window (Dimensions); their content fades with the scroll.
const pageIds = pager.children
assert.equal(pageIds.length, 3)
assert.ok(pageIds.every((id) => viewsById[id].style.width === WINDOW.width))
const firstPageContentId = viewsById[pageIds[0]].children[0]
const firstPageFade = animated.nodes[animated.styles[firstPageContentId].opacity]
assert.deepEqual(firstPageFade.inputRange, [-WINDOW.width, 0, WINDOW.width])
assert.equal(animated.started.filter((animation) => animation.iterations === -1).length, 1) // logo float

// Text is trimmed, so it can wrap onto its own lines in templates.
assert.ok(
  renderedTexts(welcomeTabId).includes(
    'Write the Vue you already know. Ship real native apps for iOS and Android.',
  ),
)

// Shadows cross the bridge like colors.
assert.ok(
  renderedViewIds(welcomeTabId).some(
    (id) => viewsById[id].style.shadowColor === processColor('#000000'),
  ),
)

// Lazy tab: nothing mounted until opened; navigating there mounts it on its first screen.
assert.equal(viewsById[exploreTabId].children.length, 0)

press(pressableContaining('Start exploring', welcomeTabId))
await settle()
assert.equal(tabBar.props.selectedIndex, 1)
assert.deepEqual(exploreScreenIds().map(titleOf), ['Explore'])
assert.equal(viewsById[exploreScreenIds()[0]].props.headerShown, false) // its own header in the content
assert.equal(viewsById[exploreScreenIds()[0]].props.gestureEnabled, true) // the swipe back, header or not

// ---------- Explore catalog ----------

const catalogId = exploreScreenIds()[0]
for (const title of [
  'Components',
  'Lists',
  'Animations',
  'Gestures',
  'Navigation',
  'Data',
  'Errors',
]) {
  assert.ok(renderedTexts(catalogId).includes(title), title)
}

press(pressableContaining('Components', catalogId)) // <Link> inside <DemoRow>
await settle()
assert.deepEqual(exploreScreenIds().map(titleOf), ['Explore', 'Components'])
assert.equal(rootScreenIds().length, 1) // pushed inside the tab

// ---------- Components ----------

const componentsId = topExploreScreenId()
const tapCount = (count) => renderedTexts(componentsId).includes(`Tapped ${count} times`)
assert.ok(tapCount(0))

// useSafeAreaInsets(): the window's until the screen reports its own.
assert.ok(renderedTexts(componentsId).includes('Top 47 · bottom 34'))
globalThis.__dispatch(componentsId, 'safeareainsetschange', {
  top: 0,
  right: 0,
  bottom: 83,
  left: 0,
})
await settle()
assert.ok(renderedTexts(componentsId).includes('Top 0 · bottom 83'))

// <ImageBackground>: a box whose first child is the image, filling it, under the content.
const coverId = findViewId(
  (view) => view.children.some((id) => viewsById[id].text === 'Text over a photo'),
  componentsId,
)
const coverImage = viewsById[viewsById[coverId].children[0]]
assert.equal(coverImage.type, 'Image')
assert.equal(coverImage.style.position, 'absolute')
assert.match(coverImage.props.source, /^https:/)

press(pressableContaining('Primary button', componentsId))
press(buttonTitled('System button', componentsId))
await settle()
assert.ok(tapCount(2))

// Pressable: pressed-style while held, and the slot gets { pressed }.
const customPressableId = pressableContaining('Custom Pressable', componentsId)
press(customPressableId, 'pressin')
await settle()
assert.equal(viewsById[customPressableId].style.backgroundColor, processColor('#0e9f841f'))
assert.ok(renderedTexts(customPressableId).includes('Pressing…'))

press(customPressableId, 'pressout')
press(customPressableId)
await settle()
assert.ok(renderedTexts(customPressableId).includes('Pressing…')) // a quick tap stays visible
await waitForPressRelease()
assert.equal(viewsById[customPressableId].style.backgroundColor, null) // removed: native resets it
assert.ok(tapCount(3))

// The dev tools (`nativue tree`, `nativue press`): the tree as JavaScript has it, and presses by what a
// control says, its case and spacing aside.
const devTools = globalThis.__nativueDevTools

function inspectedViews(views) {
  return views.flatMap((view) => [view, ...inspectedViews(view.children ?? [])])
}

const inspectedButton = inspectedViews(devTools.tree()).find(
  (view) => view.type === 'Button' && view.text === 'System button',
)
assert.deepEqual(inspectedButton.pressable, true)
assert.equal(devTools.press('  system   BUTTON '), 'System button')
assert.equal(devTools.press('Custom Press'), 'Custom Pressable')
await settle()
assert.ok(tapCount(5))
assert.throws(() => devTools.press('Nothing like this'), /Nothing pressable is named/)
assert.throws(() => devTools.press('  '), /Name what to press/)
assert.throws(() => devTools.press('button'), /could be .*"Primary button".*"System button"/)

// Accessibility: role, alt and aria-* reach native together. A Pressable is a button.
assert.deepEqual(viewsById[customPressableId].props.accessibility, { role: 'button' })
const sectionTitle = renderedViewIds(componentsId)
  .map((id) => viewsById[id])
  .find((view) => view.text === 'TEXT')
assert.deepEqual(sectionTitle.props.accessibility, { role: 'heading', label: 'Text' })

// v-model on TextInput and Switch.
const nameInputId = descendantOfType(componentsId, 'TextInput')
const inputBorderColor = () => viewsById[nameInputId].style.borderColor
assert.equal(inputBorderColor(), processColor('transparent'))
// placeholder-text-color goes with the style, so a class's placeholder: color stays under it.
assert.equal(viewsById[nameInputId].style.placeholderTextColor, processColor('#aeaeb2'))
globalThis.__dispatch(nameInputId, 'focus') // focused-style while focused
await settle()
assert.equal(inputBorderColor(), processColor('#0e9f84'))
globalThis.__dispatch(nameInputId, 'blur')
await settle()
assert.equal(inputBorderColor(), processColor('transparent'))
assert.deepEqual(viewsById[nameInputId].props.value, { text: '', eventCount: 0 })
globalThis.__dispatch(nameInputId, 'changetext', { text: 'Ana ', eventCount: 1 })
await settle()
assert.ok(renderedTexts(componentsId).includes('Hello, Ana 👋')) // v-model.trim
assert.equal(viewsById[nameInputId].props.value.text, '') // the field keeps what was typed

// clear() through the ref: the model is empty right away. Native empties the field whatever was typed
// meanwhile, and reports it as typing, after a keystroke already on its way, so the model ends empty.
const alwaysApplied = (text) => ({ text, eventCount: 2 ** 31 - 1, reports: true })
press(buttonTitled('Clear the name', componentsId))
await settle()
assert.deepEqual(viewsById[nameInputId].props.value, alwaysApplied(''))
assert.ok(renderedTexts(componentsId).includes('Hello, stranger 👋'))
globalThis.__dispatch(nameInputId, 'changetext', { text: 'Anax', eventCount: 2 }) // late keystroke
globalThis.__dispatch(nameInputId, 'changetext', { text: '', eventCount: 3 }) // native's report
await settle()
assert.ok(renderedTexts(componentsId).includes('Hello, stranger 👋'))

// A v-model.lazy sent with the return key, then cleared: the submit and the blur after it don't bring
// the sent text back into the model.
const messageInputId = renderedViewIds(componentsId).filter(
  (id) => viewsById[id].type === 'TextInput',
)[3]
globalThis.__dispatch(messageInputId, 'changetext', { text: 'hello', eventCount: 1 })
globalThis.__dispatch(messageInputId, 'submitediting', 'hello')
globalThis.__dispatch(messageInputId, 'blur')
await settle()
assert.ok(renderedTexts(componentsId).includes('Sent: hello'))
assert.ok(renderedTexts(componentsId).includes('Draft: empty'))
assert.deepEqual(viewsById[messageInputId].props.value, alwaysApplied(''))
globalThis.__dispatch(messageInputId, 'changetext', { text: '', eventCount: 2 }) // clear()'s report
await settle()

// A value set in the same tick as clear() goes after it, the same way, so the field and the model end
// with it. The field is empty already: native reports only the reply.
press(buttonTitled('Reply', componentsId))
await settle()
assert.deepEqual(viewsById[messageInputId].props.value, alwaysApplied('Re: '))
globalThis.__dispatch(messageInputId, 'changetext', { text: 'Re: ', eventCount: 3 })
globalThis.__dispatch(messageInputId, 'blur')
await settle()
assert.ok(renderedTexts(componentsId).includes('Draft: Re:'))

// Once rendered, values go with the count again.
globalThis.__dispatch(messageInputId, 'changetext', { text: 'Re: ok', eventCount: 4 })
globalThis.__dispatch(messageInputId, 'blur')
await settle()
assert.ok(renderedTexts(componentsId).includes('Draft: Re: ok'))

// return-key-type="next": submitting the email focuses the password, through its template ref.
const [, emailInputId, passwordInputId] = renderedViewIds(componentsId).filter(
  (id) => viewsById[id].type === 'TextInput',
)
assert.equal(viewsById[emailInputId].props.returnKeyType, 'next')
assert.equal(viewsById[emailInputId].props.autoComplete, 'email')
globalThis.__dispatch(emailInputId, 'submitediting', '')
assert.deepEqual(inputFocusCalls, [[passwordInputId, true]])

globalThis.__dispatch(descendantOfType(componentsId, 'Switch'), 'valuechange', false)
await settle()
assert.ok(renderedTexts(componentsId).includes('Off'))

press(buttonTitled('Dismiss keyboard', componentsId))
assert.equal(keyboardDismissCount, 1)

// An error in a handler reaches the native error screen, with the file and the step it happened in.
const dismissKeyboard = globalThis.__native.dismissKeyboard
globalThis.__native.dismissKeyboard = () => {
  throw new TypeError('keyboard is gone')
}
press(buttonTitled('Dismiss keyboard', componentsId))
globalThis.__native.dismissKeyboard = dismissKeyboard
assert.equal(reportedErrors.length, 1)
assert.equal(reportedErrors[0].message, 'TypeError: keyboard is gone')
assert.ok(
  reportedErrors[0].details.startsWith(
    'native event handler\n  in src/components/Section.vue\n  in src/components/Page.vue\n' +
      '  in src/app/(tabs)/explore/components.vue\n',
  ),
)

const [localImage, remoteImage] = renderedViewIds(componentsId)
  .map((id) => viewsById[id])
  .filter((view) => view.type === 'Image')
assert.match(localImage.props.source, /^data:image\/png;base64,/) // imported asset is inlined
assert.equal(localImage.props.resizeMode, 'contain') // kebab-case attribute arrives camelized
assert.equal(remoteImage.props.source, 'https://picsum.photos/id/1018/800/400') // { uri }
assert.deepEqual(remoteImage.props.accessibility, { label: 'A lake among mountains' }) // alt

const largeIndicator = renderedViewIds(componentsId)
  .map((id) => viewsById[id])
  .find((view) => view.type === 'ActivityIndicator' && view.props.size === 'large')
assert.equal(largeIndicator.props.color, processColor('#0e9f84'))

// Icons (@nativue/icons/lucide) render the native <Svg> with the icon's elements.
const icons = renderedViewIds(componentsId)
  .map((id) => viewsById[id])
  .filter((view) => view.type === 'Svg')
const heart = icons.find((icon) => icon.props.color === processColor('#ff3b30'))
assert.deepEqual(heart.props.viewBox, [0, 0, 24, 24])
assert.deepEqual(heart.props.elements[0][0], 'path')
assert.deepEqual([heart.style.width, heart.style.height], [28, 28])
assert.deepEqual(
  icons.filter((icon) => icon.style.width === 32).map((icon) => icon.props.strokeWidth),
  [1, 1.5, 2, 2.5, 3],
)

const sheetId = descendantOfType(componentsId, 'Modal')
press(pressableContaining('Present a sheet', componentsId))
await settle()
assert.equal(viewsById[sheetId].props.visible, true)

globalThis.__dispatch(sheetId, 'requestclose') // sheet swiped down
await settle()
assert.equal(viewsById[sheetId].props.visible, false)

// ---------- Lists: FlatList, Swipeable, LayoutAnimation ----------

await open('explore') // navigate: back to the tab's first screen
assert.deepEqual(exploreScreenIds().map(titleOf), ['Explore'])

// Reassigned when the list screen is opened again.
let listId, listViewId, listView, listInputId

async function openList() {
  listId = await open('explore/list')
  listViewId = descendantOfType(listId, 'ScrollView')
  listView = viewsById[listViewId]
  listInputId = descendantOfType(listId, 'TextInput')
}

await openList()
assert.deepEqual(exploreScreenIds().map(titleOf), ['Explore', 'Lists'])
const listTexts = () => renderedTexts(listId)

function scrollList(y, height = 600) {
  globalThis.__dispatch(listViewId, 'scroll', { x: 0, y, width: 358, height })
}

// The rows container is the ScrollView child carrying the windowing padding.
const listWindow = () =>
  viewsById[listView.children.find((id) => 'paddingTop' in viewsById[id].style)]

assert.ok(listTexts().includes('1,000 ITEMS · 0 DONE'))
assert.ok(listTexts().includes('Swipe a row either way · pull to refresh')) // #header slot
assert.ok(listTexts().includes('End of the list')) // #footer slot
assert.equal(listWindow().children.length, 11) // the first row, and the offscreen ones after it

// A FlatList's template ref scrolls its ScrollView: to a row by index (past the header), and to the end.
scrollList(0) // a screen of 600 points
await settle()
press(buttonTitled('Row 500', listId))
press(buttonTitled('To the end', listId))
// Far away, each jumps to a screen short of it, then animates the rest: the rows on the way aren't rendered.
const [jumpToRow, animateToRow, jumpToEnd, animateToEnd] = scrollCalls.slice(-4)
assert.equal(animateToRow[3], 499 * ROW_HEIGHT) // no header layout reported here
assert.deepEqual(jumpToRow.slice(0, 3), ['scrollTo', listViewId, null])
assert.ok(jumpToRow[3] < animateToRow[3] && jumpToRow[4] === false && animateToRow[4] === true)
assert.equal(jumpToEnd[4], false)
assert.deepEqual(animateToEnd, ['scrollToEnd', listViewId, true])
scrollList(0) // native would report where it went; back at the top for what follows
await settle()

// headerSearchBar: typing filters the list, closing the search clears it.
assert.equal(viewsById[listId].props.headerSearchBar.placeholder, 'Search items')
globalThis.__dispatch(listId, 'searchchange', { text: 'Item 99' })
await settle()
assert.ok(listTexts().includes('Item 99') && listTexts().includes('Item 990'))
assert.ok(!listTexts().includes('Item 1'))
globalThis.__dispatch(listId, 'searchcancel')
await settle()
assert.ok(listTexts().includes('Item 1'))

scrollList(100 * ROW_HEIGHT)
await settle()
assert.equal(listWindow().children.length, 30)
assert.equal(listWindow().style.paddingTop, 90 * ROW_HEIGHT)
assert.equal(listWindow().style.paddingBottom, (1000 - 120) * ROW_HEIGHT)
assert.ok(listTexts().includes('Item 101'))
assert.ok(!listTexts().includes('Item 1'))

scrollList(0)
await settle()

// Bouncing past the top reports a negative offset; the window must stay put.
const rowsAtTop = listWindow().children.length
scrollList(-150)
await settle()
assert.equal(listWindow().children.length, rowsAtTop)

// A <Swipeable> row: [left actions, right actions, row], revealed natively by a drag.
const swipeableRowId = (text) =>
  findViewId(
    (view) => view.type === 'SwipeableView' && renderedTexts(view.children[2]).includes(text),
    listId,
  )
const swipeActionId = (text, side) =>
  descendantOfType(
    viewsById[swipeableRowId(text)].children[side === 'left' ? 0 : 1],
    'PressableView',
  )

press(swipeActionId('Item 2', 'left'))
await settle()
assert.ok(listTexts().includes('1,000 ITEMS · 1 DONE'))
assert.ok(renderedTexts(swipeActionId('Item 2', 'left')).includes('Undo'))

const animationsBeforeRemoval = layoutAnimations.length
press(swipeActionId('Item 2', 'right'))
await settle()
assert.equal(layoutAnimations.length, animationsBeforeRemoval + 1) // rows slide up
assert.ok(!listTexts().includes('Item 2'))
assert.ok(listTexts().includes('999 ITEMS · 0 DONE'))

// The header button hides done items.
press(swipeActionId('Item 3', 'left'))
globalThis.__dispatch(listId, 'headeritempress', { side: 'right', index: 0 })
await settle()
assert.ok(!listTexts().includes('Item 3'))
assert.deepEqual(viewsById[listId].props.headerRightItems[0].title, 'Show done')

globalThis.__dispatch(listId, 'headeritempress', { side: 'right', index: 0 })
await settle()
assert.ok(listTexts().includes('Item 3'))

// Typing updates v-model; adding puts the typed text on top and clears the input.
const firstRowText = () => {
  const swipeableId = descendantOfType(listWindow().children[0], 'SwipeableView')

  return renderedTexts(viewsById[swipeableId].children[2])[0]
}

// Typed, emptied, typed again, then cleared on add: the empty value goes with the count of changes JS
// saw, so native applies it though the field was empty before in the same editing session.
for (const [index, text] of ['draft', '', 'Buy milk'].entries()) {
  globalThis.__dispatch(listInputId, 'changetext', { text, eventCount: index + 1 })
  await settle()
}
// The add button holds only a plus icon.
press(
  findViewId(
    (view, id) =>
      view.type === 'PressableView' &&
      renderedViewIds(id).some((childId) => viewsById[childId].type === 'Svg'),
    listId,
  ),
)
await settle()
assert.deepEqual(viewsById[listInputId].props.value, { text: '', eventCount: 3 })
assert.equal(firstRowText(), 'Buy milk')

// Return key (submitEditing) adds too.
globalThis.__dispatch(listInputId, 'changetext', { text: 'Pay bills', eventCount: 4 })
await settle()
globalThis.__dispatch(listInputId, 'submitediting', 'Pay bills')
await settle()
assert.equal(firstRowText(), 'Pay bills')
assert.deepEqual(viewsById[listInputId].props.value, { text: '', eventCount: 4 })
assert.ok(listTexts().includes('1,001 ITEMS · 1 DONE'))

// ---------- Item screen: params, LayoutAnimation, Link, native pop, back ----------

press(pressableContaining('Item 1', swipeableRowId('Item 1')))
await settle()
assert.deepEqual(exploreScreenIds().map(titleOf), ['Explore', 'Lists', 'Item 1'])
const itemId = topExploreScreenId()
assert.equal(viewsById[itemId].props.headerBackTitle, 'Lists')

globalThis.__dispatch(descendantOfType(itemId, 'Switch'), 'valuechange', true)
await settle()
assert.deepEqual(layoutAnimations.at(-1), { type: 'spring', duration: 700, springDamping: 0.4 })
const badge = viewsById[findViewId((view) => view.style.transform !== undefined, itemId)]
assert.deepEqual(badge.style.transform, [{ scale: 1.15 }, { rotate: '-4deg' }])
assert.ok(listTexts().includes('1,001 ITEMS · 2 DONE'))

press(pressableContaining('Next: Item 3 ›', itemId)) // <Link push>
await settle()
assert.equal(titleOf(topExploreScreenId()), 'Item 3')

globalThis.__dispatch(topExploreScreenId(), 'dismissed') // back button / edge swipe
await settle()
assert.equal(titleOf(topExploreScreenId()), 'Item 1')

press(buttonTitled('Delete item', itemId)) // router.back()
await settle()
assert.equal(titleOf(topExploreScreenId()), 'Lists')
assert.ok(listTexts().includes('1,000 ITEMS · 1 DONE'))

// ---------- Navigation: stack, modal route, focus, deep links, tabs ----------

const navigationId = await open('explore/navigation')
// The counter is the text right under the FOCUS section title.
const focusCount = () => {
  const texts = renderedTexts(navigationId)

  return texts[texts.indexOf('FOCUS') + 1]
}
assert.equal(titleOf(navigationId), 'Navigation')
assert.equal(focusCount(), '1')

press(pressableContaining('Push a screen', navigationId))
await settle()
assert.equal(titleOf(topExploreScreenId()), 'Screen 1')

press(pressableContaining('Push another', topExploreScreenId()))
await settle()
assert.equal(titleOf(topExploreScreenId()), 'Screen 2')

press(buttonTitled('Back', topExploreScreenId()))
await settle()
assert.equal(titleOf(topExploreScreenId()), 'Screen 1')

press(buttonTitled('Pop to Navigation', topExploreScreenId())) // navigate: back to it, not a new one
await settle()
assert.equal(topExploreScreenId(), navigationId)
assert.equal(focusCount(), '2') // useFocusEffect

// The header option draws a component instead of the native header, with the title and a way back.
press(buttonTitled('Push a screen with a custom header', navigationId))
await settle()
const customHeaderScreenId = topExploreScreenId()

assert.equal(viewsById[customHeaderScreenId].props.headerShown, false)
assert.equal(renderedTexts(customHeaderScreenId)[0], 'Screen 1')

press(findViewId((view) => view.props.accessibility?.label === 'Back', customHeaderScreenId))
await settle()
assert.equal(topExploreScreenId(), navigationId)
assert.equal(focusCount(), '3')

// The modal route opens on the root stack, over the tabs.
press(pressableContaining('Open the modal route', navigationId))
await settle()
assert.equal(rootScreenIds().length, 2)
const modalProps = viewsById[topRootScreenId()].props
assert.equal(modalProps.stackPresentation, 'modal') // from the root layout
assert.equal(modalProps.title, 'Modal')
assert.equal(modalProps.headerTintColor, processColor('#0e9f84')) // root screenOptions
assert.equal(focusCount(), '3')

globalThis.__dispatch(topRootScreenId(), 'headeritempress', { side: 'right', index: 0 }) // Close
await settle()
assert.equal(rootScreenIds().length, 1)
assert.equal(focusCount(), '4')

press(pressableContaining('Open the modal route', navigationId))
await settle()
press(pressableContaining('Dismiss', topRootScreenId()))
await settle()
assert.equal(rootScreenIds().length, 1)

// A page's animation option reaches its native screen.
press(buttonTitled('Push with fade', navigationId))
await settle()
assert.equal(viewsById[topExploreScreenId()].props.animation, 'fade')
globalThis.__dispatch(topExploreScreenId(), 'dismissed')
await settle()
assert.equal(topExploreScreenId(), navigationId)

// A formSheet's sheetDetents reach native as they are.
press(buttonTitled('Open a half-height sheet', navigationId))
await settle()
assert.equal(viewsById[topRootScreenId()].props.stackPresentation, 'formSheet')
assert.deepEqual(viewsById[topRootScreenId()].props.sheetDetents, [0.5, 1])
globalThis.__dispatch(topRootScreenId(), 'dismissed')
await settle()
assert.equal(rootScreenIds().length, 1)

// A <Link> to a URL with a scheme opens it outside the app.
press(pressableContaining('A Link to a website opens it outside the app', navigationId))
await settle()
assert.equal(openedURLs.at(-1), 'https://nativue.dev')
assert.equal(topExploreScreenId(), navigationId)

// usePathname and useSegments follow the route; router.setParams changes the focused screen's params.
assert.ok(renderedTexts(navigationId).includes('/explore/navigation'))
assert.ok(renderedTexts(navigationId).includes('(tabs) / explore / navigation'))
press(buttonTitled('Count a visit with setParams', navigationId))
await settle()
assert.ok(renderedTexts(navigationId).includes('/explore/navigation?visits=1'))
press(buttonTitled('Count a visit with setParams', navigationId))
await settle()
assert.ok(renderedTexts(navigationId).includes('/explore/navigation?visits=2'))
press(buttonTitled('Reset the visits', navigationId))
await settle()
assert.ok(renderedTexts(navigationId).includes('/explore/navigation'))

// <TopTabs>: the tabs over a Pager of their pages; a swipe (pageselect) or a tap on a tab switches.
const topTabsId = await open('explore/top-tabs')
const topTabsPagerId = descendantOfType(topTabsId, 'Pager')
assert.equal(childScreenIds(topTabsPagerId).length, 3)
assert.equal(viewsById[topTabsPagerId].props.selectedIndex, 0)
globalThis.__dispatch(topTabsPagerId, 'pageselect', { index: 2 })
await settle()
assert.equal(viewsById[topTabsPagerId].props.selectedIndex, 2)
press(pressableContaining('Popular', topTabsId))
await settle()
assert.equal(viewsById[topTabsPagerId].props.selectedIndex, 1)
assert.equal(await open('explore/navigation'), navigationId)

// @nativue/video: a player made on setup, shown by <VideoView>; its reactive state follows native's events.
const videoScreenId = await open('explore/video')
const videoViewId = descendantOfType(videoScreenId, 'VideoView')
const videoPlayerId = viewsById[videoViewId].props.playerId
assert.deepEqual(videoCalls.find(([name]) => name === 'create')?.slice(1), [
  videoPlayerId,
  {
    uri: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
    headers: null,
  },
])
assert.ok(
  videoCalls.some(
    ([name, id, option, value]) =>
      name === 'set' && id === videoPlayerId && option === 'loop' && value === true,
  ),
)
press(buttonTitled('Play', videoScreenId))
assert.deepEqual(videoCalls.at(-1), ['play', videoPlayerId])
globalThis.__nativeEvent('video.event', {
  playerId: videoPlayerId,
  type: 'statusChange',
  status: 'readyToPlay',
  error: null,
  duration: 5,
})
globalThis.__nativeEvent('video.event', {
  playerId: videoPlayerId,
  type: 'playingChange',
  playing: true,
})
globalThis.__nativeEvent('video.event', {
  playerId: videoPlayerId,
  type: 'timeUpdate',
  currentTime: 2,
})
await settle()
assert.ok(renderedTexts(videoScreenId).includes('0:02 / 0:05 · readyToPlay'))
assert.ok(buttonTitled('Pause', videoScreenId))
assert.equal(await open('explore/navigation'), navigationId)
assert.deepEqual(videoCalls.at(-1), ['release', videoPlayerId]) // its screen closed: the player goes with it

// <Stack.Protected :guard>: Account can't open while signed out (a deep link neither), Sign in can, and
// each screen leaves when its guard turns falsy (the session is null when signed out).
press(buttonTitled('Open the account', navigationId))
await settle()
globalThis.__openURL('nativue://account')
await settle()
assert.equal(rootScreenIds().length, 1)
press(buttonTitled('Sign in', navigationId))
await settle()
assert.equal(titleOf(topRootScreenId()), 'Sign in')
press(pressableContaining('Sign in', topRootScreenId()))
await settle()
assert.equal(rootScreenIds().length, 1)
assert.ok(renderedTexts(navigationId).includes('Signed in as Ana'))
press(buttonTitled('Open the account', navigationId))
await settle()
assert.equal(titleOf(topRootScreenId()), 'Account')
press(pressableContaining('Sign out', topRootScreenId()))
await settle()
assert.equal(rootScreenIds().length, 1)

// Signing in and opening the account in the same tick: the guard is read when navigating, not from the
// last render. Sign in leaves, the account stays.
press(buttonTitled('Sign in', navigationId))
await settle()
press(buttonTitled('Sign in and open the account', topRootScreenId()))
await settle()
await settle()
assert.deepEqual(rootScreenIds().slice(1).map(titleOf), ['Account'])
press(pressableContaining('Sign out', topRootScreenId()))
await settle()
assert.equal(rootScreenIds().length, 1)

// <Redirect>: an old path goes on to where its content is now, without a screen for it left behind.
press(buttonTitled('Open an old link', navigationId))
await settle()
await settle()
assert.equal(rootScreenIds().length, 1)
assert.equal(topExploreScreenId(), navigationId)

// usePreventRemove: with unsaved changes, leaving the note asks first, whichever way; native keeps the
// screen meanwhile (preventsRemove). Keep editing stays, Discard leaves, and saving leaves without asking.
// (These tests run as iOS: there a screen reported dismissed is gone already, and JS just follows.)
press(buttonTitled('Edit a note', navigationId))
await settle()
const noteId = topExploreScreenId()
assert.equal(titleOf(noteId), 'Edit note')
assert.equal(viewsById[noteId].props.preventsRemove, false)
globalThis.__dispatch(descendantOfType(noteId, 'TextInput'), 'changetext', {
  text: 'Milk',
  eventCount: 1,
})
await settle()
assert.equal(viewsById[noteId].props.preventsRemove, true)

const alertCountBeforeLeaving = shownAlerts.length
nextAlertAnswer = 0 // Keep editing
globalThis.__dispatch(noteId, 'removeprevented') // the back button, or a swipe, native kept off
await settle()
await settle()
assert.equal(shownAlerts.length, alertCountBeforeLeaving + 1)
assert.equal(shownAlerts.at(-1).title, 'Discard the changes?')
assert.equal(topExploreScreenId(), noteId)

nextAlertAnswer = 1 // Discard
globalThis.__dispatch(noteId, 'removeprevented')
await settle()
await settle()
assert.equal(topExploreScreenId(), navigationId)

press(buttonTitled('Edit a note', navigationId))
await settle()
const savedNoteId = topExploreScreenId()
globalThis.__dispatch(descendantOfType(savedNoteId, 'TextInput'), 'changetext', {
  text: 'Eggs',
  eventCount: 1,
})
await settle()
const alertCountBeforeSaving = shownAlerts.length
globalThis.__dispatch(savedNoteId, 'headeritempress', { side: 'right', index: 0 }) // Save
await settle()
assert.equal(shownAlerts.length, alertCountBeforeSaving)
assert.equal(topExploreScreenId(), navigationId)

globalThis.__dispatch(navigationId, 'dismissed') // back button: native pops it and reports it
await settle()
assert.deepEqual(exploreScreenIds().map(titleOf), ['Explore', 'Lists'])

// A <Tabs> with a #tabBar slot hides the native bar and draws the slot's, which switches the tabs.
globalThis.__openURL('nativue://custom-tabs')
await settle()
const customTabsId = topRootScreenId()
const customTabBarId = descendantOfType(customTabsId, 'TabBar')
const customTabTitles = () =>
  childScreenIds(customTabBarId).map((id) => titleOf(descendantOfType(id, 'Screen')))
assert.equal(viewsById[customTabBarId].props.tabBarHidden, true)
assert.deepEqual(customTabTitles(), ['Home', 'Inbox'])
assert.equal(viewsById[customTabBarId].props.selectedIndex, 0)
assert.equal(
  viewsById[pressableContaining('Home', customTabsId)].props.accessibility.selected,
  true,
)

press(pressableContaining('Inbox', customTabsId))
await settle()
assert.equal(viewsById[customTabBarId].props.selectedIndex, 1)
assert.equal(
  viewsById[pressableContaining('Inbox', customTabsId)].props.accessibility.selected,
  true,
)

// Tapped again on the custom bar, the open tab asks the native tab bar to reselect it: back to its
// first screen, or its list to the top.
press(pressableContaining('Inbox', customTabsId))
await settle()
assert.deepEqual(reselectedTabBarIds, [customTabBarId])

// <Tabs.Protected>: the Account tab is in the bar only while signed in, and signing out from it opens
// the first tab shown.
assert.ok(!renderedTexts(customTabsId).includes('Account'))
press(pressableContaining('Home', customTabsId))
await settle()
press(buttonTitled('Sign in', customTabsId))
await settle()
assert.deepEqual(customTabTitles(), ['Home', 'Inbox', 'Account'])
press(pressableContaining('Account', customTabsId))
await settle()
assert.equal(viewsById[customTabBarId].props.selectedIndex, 2)
press(pressableContaining('Sign out', customTabsId))
await settle()
await settle()
assert.deepEqual(customTabTitles(), ['Home', 'Inbox'])
assert.equal(viewsById[customTabBarId].props.selectedIndex, 0)

globalThis.__dispatch(customTabsId, 'dismissed') // swiped down

// A <Stack> with a #header slot draws it on each of its screens, in place of the native header.
globalThis.__openURL('nativue://custom-header')
await settle()
const customHeaderModalId = topRootScreenId()
const customHeaderStackId = descendantOfType(customHeaderModalId, 'ScreenStack')
const customHeaderScreenIds = () => childScreenIds(customHeaderStackId)
assert.equal(viewsById[customHeaderScreenIds()[0]].props.headerShown, false)
assert.equal(renderedTexts(customHeaderScreenIds()[0])[0], 'Shared header')
assert.ok(renderedTexts(customHeaderScreenIds()[0]).includes('Close')) // nothing to go back to

press(pressableContaining('Push a details screen', customHeaderScreenIds()[0]))
await settle()
const detailsId = customHeaderScreenIds().at(-1)

assert.equal(renderedTexts(detailsId)[0], 'Details')
press(findViewId((view) => view.props.accessibility?.label === 'Back', detailsId))
await settle()
assert.equal(customHeaderScreenIds().length, 1)

press(pressableContaining('Close', customHeaderScreenIds()[0]))
await settle()
assert.equal(rootScreenIds().length, 1)

// A <Drawer>: its items are screens in a tab view with the bar hidden, switched from a panel. The first
// screen of each item gets a menu button, which opens it.
globalThis.__openURL('nativue://drawer')
await settle()
const drawerModalId = topRootScreenId()
const drawerParts = (layoutId) => {
  const [contentId, , panelId] = viewsById[layoutId].children
  const selectedItemId = () => childScreenIds(contentId)[viewsById[contentId].props.selectedIndex]

  return { contentId, panelId, selectedItemId }
}
// The screen a drawer item shows: its page's, or the open item's of a drawer nested in it.
const pageScreenIn = (itemId) => {
  const nestedDrawerId = renderedViewIds(itemId).find((id) => viewsById[id].type === 'DrawerLayout')

  return nestedDrawerId === undefined
    ? descendantOfType(itemId, 'Screen')
    : pageScreenIn(drawerParts(nestedDrawerId).selectedItemId())
}
const drawerId = descendantOfType(drawerModalId, 'DrawerLayout')
const drawerProps = () => viewsById[drawerId].props
const { contentId: drawerContentId, panelId: drawerPanelId, selectedItemId } = drawerParts(drawerId)
const drawerItemScreenId = () => pageScreenIn(selectedItemId())
const headerItemTitles = (screenId, side) =>
  (viewsById[screenId].props[`header${side}Items`] ?? []).map(({ title }) => title)
assert.equal(viewsById[drawerContentId].props.tabBarHidden, true)
assert.equal(drawerProps().drawerOpen, false)
assert.equal(titleOf(drawerItemScreenId()), 'Inbox')
assert.deepEqual(headerItemTitles(drawerItemScreenId(), 'Left'), ['Menu'])

globalThis.__dispatch(drawerItemScreenId(), 'headeritempress', { side: 'left', index: 0 })
await settle()
assert.equal(drawerProps().drawerOpen, true)
for (const label of ['Inbox', 'Starred', 'Settings']) {
  assert.ok(renderedTexts(drawerPanelId).includes(label))
}
assert.equal(
  viewsById[pressableContaining('Inbox', drawerPanelId)].props.accessibility.selected,
  true,
)

// Picking an item opens it and closes the drawer.
press(pressableContaining('Starred', drawerPanelId))
await settle()
assert.equal(titleOf(drawerItemScreenId()), 'Starred')
assert.equal(drawerProps().drawerOpen, false)

// Starred holds a drawer of its own on the right: its screens get both menu buttons, each on its
// drawer's side, and useDrawer('main') reaches the outer one.
const filtersDrawerId = descendantOfType(selectedItemId(), 'DrawerLayout')
const filters = drawerParts(filtersDrawerId)
assert.equal(viewsById[filtersDrawerId].props.drawerPosition, 'right')
assert.deepEqual(headerItemTitles(drawerItemScreenId(), 'Left'), ['Menu'])
assert.deepEqual(headerItemTitles(drawerItemScreenId(), 'Right'), ['Menu'])
press(buttonTitled('Open the main drawer', drawerItemScreenId()))
await settle()
assert.equal(drawerProps().drawerOpen, true)
assert.equal(viewsById[filtersDrawerId].props.drawerOpen, false)
press(pressableContaining('Starred', drawerPanelId))
await settle()
globalThis.__dispatch(drawerItemScreenId(), 'headeritempress', { side: 'right', index: 0 })
await settle()
assert.equal(viewsById[filtersDrawerId].props.drawerOpen, true)
assert.equal(drawerProps().drawerOpen, false)
press(pressableContaining('Starred this week', filters.panelId))
await settle()
assert.equal(viewsById[filtersDrawerId].props.drawerOpen, false)
assert.equal(titleOf(drawerItemScreenId()), 'Recent')
// A screen of the inner drawer that isn't its first item's still gets both menus: it's an item too.
assert.deepEqual(headerItemTitles(drawerItemScreenId(), 'Right'), ['Menu'])

// Its own content draws the whole panel: the frame around it is transparent.
press(pressableContaining('Settings', drawerPanelId))
await settle()
globalThis.__dispatch(descendantOfType(drawerItemScreenId(), 'Switch'), 'valuechange', true)
await settle()
assert.equal(viewsById[drawerPanelId].style.backgroundColor, processColor('transparent'))
assert.ok(renderedTexts(drawerPanelId).includes('nativue'))

// <Drawer.Protected>: the Admin item shows only while signed in, a link to it does nothing until then,
// and signing out from it opens the first item shown.
assert.ok(!renderedTexts(drawerPanelId).includes('Admin'))
globalThis.__openURL('nativue://drawer/admin')
await settle()
await settle()
assert.equal(titleOf(drawerItemScreenId()), 'Settings')
press(buttonTitled('Sign in', drawerItemScreenId()))
await settle()
assert.ok(renderedTexts(drawerPanelId).includes('Admin'))
press(pressableContaining('Admin', drawerPanelId))
await settle()
assert.equal(titleOf(drawerItemScreenId()), 'Admin')
press(pressableContaining('Sign out', drawerItemScreenId()))
await settle()
await settle()
assert.equal(titleOf(drawerItemScreenId()), 'Inbox')
assert.ok(!renderedTexts(drawerPanelId).includes('Admin'))
press(pressableContaining('Inbox', drawerPanelId))
await settle()
assert.equal(titleOf(drawerItemScreenId()), 'Inbox')

// Native reports a swipe; going back then closes the drawer before leaving the modal.
globalThis.__dispatch(drawerId, 'drawerchange', { open: true })
await settle()
assert.equal(drawerProps().drawerOpen, true)
globalThis.__dispatch(drawerItemScreenId(), 'headeritempress', { side: 'right', index: 0 }) // Close
await settle()
assert.equal(drawerProps().drawerOpen, false)
assert.equal(rootScreenIds().length, 2)
globalThis.__dispatch(drawerItemScreenId(), 'headeritempress', { side: 'right', index: 0 })
await settle()
assert.equal(rootScreenIds().length, 1)

// ---------- Gestures and Animated (native driver) ----------

const gesturesId = await open('explore/gestures')
assert.equal(titleOf(gesturesId), 'Gestures')

// The card's transform follows animated values natively; the gestures write into them.
const cardId = findViewId((view) => view.props.onPan === true, gesturesId)
const cardBinding = animated.styles[cardId]
assert.deepEqual(
  cardBinding.transform.map((step) => step.name),
  ['translateX', 'translateY', 'scale', 'rotate'],
)
assert.equal(viewsById[cardId].style.transform, undefined) // not sent as a static style

const [translationXId, translationYId] = cardBinding.transform.map((step) => step.node)
assert.deepEqual(animated.events[cardId].pan, {
  translationX: translationXId,
  translationY: translationYId,
})

globalThis.__dispatch(cardId, 'pan', { state: 'ended', translationX: 40, translationY: -10 })
await settle()
assert.deepEqual(
  animated.started.slice(-2).map(({ nodeId, type, toValue }) => [nodeId, type, toValue]),
  [
    [translationXId, 'spring', 0],
    [translationYId, 'spring', 0],
  ],
)

const animationCountBeforePage = animated.started.length
const animationsId = await open('explore/animations')
assert.equal(titleOf(animationsId), 'Animations')

const loops = animated.started
  .slice(animationCountBeforePage)
  .filter((animation) => animation.iterations === -1)
assert.equal(loops.length, 2)

const spinnerId = renderedViewIds(animationsId).find(
  (id) => animated.styles[id]?.transform?.[0]?.name === 'rotate',
)
const spinInterpolation = animated.nodes[animated.styles[spinnerId].transform[0].node]
assert.deepEqual(spinInterpolation.outputRange, [0, 2 * Math.PI]) // '360deg' in radians

// <Page :on-scroll> falls through to its ScrollView.
const animatedScrollViewId = descendantOfType(animationsId, 'ScrollView')
assert.deepEqual(Object.keys(animated.events[animatedScrollViewId].scroll), ['y'])

// The ball travels the track, which is sized from Dimensions.
const ballTravel = WINDOW.width - 2 * 24 - 2 * 16 - 44
press(pressableContaining('Timing', animationsId))
await settle()
assert.deepEqual(
  (({ type, toValue, duration }) => ({ type, toValue, duration }))(animated.started.at(-1)),
  { type: 'timing', toValue: ballTravel, duration: 600 },
)

press(pressableContaining('Spring', animationsId))
await settle()
assert.equal(animated.started.at(-1).type, 'spring')
assert.equal(animated.started.at(-1).toValue, 0)

press(pressableContaining('Linear', animationsId))
press(pressableContaining('Tap to expand', animationsId))
await settle()
assert.deepEqual(layoutAnimations.at(-1), { type: 'linear', duration: 500 })
assert.ok(renderedTexts(animationsId).includes('Expanded'))

await open('explore')
assert.deepEqual(animated.stopped.slice(-2).sort(), loops.map((loop) => loop.nodeId).sort()) // leaving the page stops its loops

// ---------- Data: fetch, AsyncStorage, setInterval ----------

const dataId = await open('explore/data')
assert.ok(renderedTexts(dataId).includes('Visits to this page'))
assert.equal(storage.get('dataPageVisits'), '1')

press(pressableContaining('Load posts', dataId))
// The response arrives on a later turn, and fetch reads its body (a Blob) on later ones.
for (let turn = 0; turn < 5; turn++) await settle()
assert.deepEqual(fetchRequests.at(-1), {
  url: 'https://jsonplaceholder.typicode.com/posts?_limit=5',
  method: 'GET',
  headers: {},
  body: null,
})
assert.ok(renderedTexts(dataId).includes('Primeiro post'))
assert.ok(renderedTexts(dataId).includes('Reload posts'))

const response = await fetch('https://example.com', {
  method: 'post',
  headers: { 'Content-Type': 'text/plain' },
  body: 'hi',
})
assert.equal(response.ok, true)
assert.equal(response.headers.get('content-type'), 'application/json') // case-insensitive
assert.deepEqual(fetchRequests.at(-1), {
  url: 'https://example.com',
  method: 'POST',
  headers: { 'content-type': 'text/plain' },
  body: { string: 'hi' },
})

// XMLHttpRequest, which fetch and libraries like axios build on.
function sendXhr(configure, body) {
  const xhr = new XMLHttpRequest()
  const events = []
  xhr.onreadystatechange = () => events.push(`readyState ${xhr.readyState}`)
  xhr.onload = () => events.push('load')
  xhr.open('POST', 'https://example.com/xhr')
  configure(xhr)

  return new Promise((resolve) => {
    xhr.addEventListener('loadend', () => resolve({ xhr, events: [...events, 'loadend'] }))
    xhr.send(body)
  })
}

const jsonRequest = await sendXhr((xhr) => (xhr.responseType = 'json'), 'hello')
assert.deepEqual(jsonRequest.xhr.response, POSTS)
assert.equal(jsonRequest.xhr.status, 200)
assert.equal(jsonRequest.xhr.getResponseHeader('Content-Type'), 'application/json')
assert.equal(jsonRequest.xhr.getAllResponseHeaders(), 'content-type: application/json\r\n')
assert.deepEqual(jsonRequest.events, [
  'readyState 1',
  'readyState 2',
  'readyState 3',
  'readyState 4',
  'load',
  'loadend',
])

// Binary both ways: bytes go to native and come back as bytes, a subarray as only what it sees.
const binaryRequest = await sendXhr(
  (xhr) => (xhr.responseType = 'arraybuffer'),
  new Uint8Array([0, 1, 2, 255]).subarray(1),
)
assert.deepEqual([...fetchRequests.at(-1).body.bytes], [1, 2, 255])
assert.equal(new TextDecoder().decode(binaryRequest.xhr.response), JSON.stringify(POSTS))

// Blob and FileReader: the bytes stay native, text is UTF-8.
const blob = new Blob(['olá ', new Uint8Array([0x63, 0x61, 0x66, 0xc3, 0xa9])], {
  type: 'Text/Plain',
})
assert.equal(blob.size, 10)
assert.equal(blob.type, 'text/plain')
assert.equal(await blob.text(), 'olá café')
assert.equal(await blob.slice(-5).text(), 'café')
assert.equal(await new Blob([blob.slice(0, 4), '!']).text(), 'olá!')
assert.deepEqual([...new Uint8Array(await blob.slice(0, 2).arrayBuffer())], [0x6f, 0x6c])

const dataUrl = await new Promise((resolve) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.readAsDataURL(new Blob(['hi'], { type: 'text/plain' }))
})
assert.equal(dataUrl, 'data:text/plain;base64,aGk=')

// Blob.stream(): 64 KB chunks, read from native as they're asked for.
const bigBlob = new Blob(['é'.repeat(50 * 1024)]) // 100 KB
const streamReader = bigBlob.stream().getReader()
const firstChunk = await streamReader.read()
assert.equal(firstChunk.value.length, 64 * 1024)
assert.equal((await streamReader.read()).value.length, 100 * 1024 - 64 * 1024)
assert.deepEqual(await streamReader.read(), { done: true, value: undefined })

let streamedLength = 0
for await (const chunk of new Blob(['abc']).stream()) streamedLength += chunk.length
assert.equal(streamedLength, 3)

// Breaking out of the loop cancels the stream; a source can enqueue ahead of reads, or fail.
const pushed = new ReadableStream({
  start(controller) {
    controller.enqueue('a')
    controller.enqueue('b')
    controller.close()
  },
})
const pushedChunks = []
for await (const chunk of pushed) pushedChunks.push(chunk)
assert.deepEqual(pushedChunks, ['a', 'b'])
assert.equal(pushed.locked, false)
const failing = new ReadableStream({
  pull: () => {
    throw new Error('boom')
  },
})
await assert.rejects(failing.getReader().read(), /boom/)

// URL and URLSearchParams (Hermes has neither).
const url = new URL('../b/./c?x=1&y=a+b#top', 'HTTPS://Example.com:443/a/z/index.html')
assert.equal(url.href, 'https://example.com/a/b/c?x=1&y=a+b#top')
assert.equal(url.origin, 'https://example.com')
assert.equal(url.searchParams.get('y'), 'a b')
url.searchParams.set('x', "it's 1")
url.searchParams.append('z', '&')
assert.equal(url.search, '?x=it%27s+1&y=a+b&z=%26')
url.search = '?q=1'
assert.deepEqual([...url.searchParams], [['q', '1']])
assert.equal(new URL('/api?v=2', 'http://localhost:8765/x').href, 'http://localhost:8765/api?v=2')
assert.equal(
  new URL('//cdn.example.com/a.png', 'https://example.com').href,
  'https://cdn.example.com/a.png',
)
assert.equal(new URLSearchParams({ a: '1', b: 'two words' }).toString(), 'a=1&b=two+words')
assert.throws(() => new URL('not a url'), TypeError)

// A URLSearchParams body is sent as a form, with its Content-Type, from fetch and XMLHttpRequest.
await fetch('https://example.com/login', {
  method: 'POST',
  body: new URLSearchParams({ user: 'ana', password: 'p&ss word' }),
})
assert.deepEqual(fetchRequests.at(-1).body, { string: 'user=ana&password=p%26ss+word' })
assert.equal(
  fetchRequests.at(-1).headers['content-type'],
  'application/x-www-form-urlencoded;charset=UTF-8',
)
await sendXhr(() => {}, new URLSearchParams('a=1'))
assert.deepEqual(fetchRequests.at(-1).headers, {
  'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
})
await sendXhr(
  (xhr) => xhr.setRequestHeader('Content-Type', 'text/plain'),
  new URLSearchParams('a=1'),
)
assert.equal(fetchRequests.at(-1).headers['content-type'], 'text/plain')

// An object URL shows a Blob in <Image>; it keeps the Blob alive until revoked.
const imageBlob = new Blob(['png bytes'], { type: 'image/png' })
const objectUrl = URL.createObjectURL(imageBlob.slice(4))
assert.equal(objectUrl, `blob:${imageBlob.data.blobId}?offset=4&size=5`)
URL.revokeObjectURL(objectUrl)

// fetch keeps the response a native Blob, read as UTF-8 text or as bytes.
const blobResponse = await fetch('https://example.com/posts')
assert.deepEqual(await blobResponse.clone().json(), POSTS)
assert.equal((await blobResponse.clone().blob()).type, 'application/json')
assert.equal(new TextDecoder().decode(await blobResponse.arrayBuffer()), JSON.stringify(POSTS))

// A Blob as the body, alone or as a FormData file.
const photo = new File(['jpeg bytes'], 'photo.jpg', { type: 'image/jpeg' })
await fetch('https://example.com/upload', { method: 'POST', body: photo })
assert.deepEqual(fetchRequests.at(-1).body, { blob: photo.data })
const photoForm = new FormData()
photoForm.append('photo', photo)
photoForm.append('note', new Blob(['n']), 'note.txt')
await fetch('https://example.com/upload', { method: 'POST', body: photoForm })
assert.deepEqual(fetchRequests.at(-1).body.formData, [
  { name: 'photo', blob: photo.data, filename: 'photo.jpg', type: 'image/jpeg' },
  {
    name: 'note',
    blob: photoForm.get('note').data,
    filename: 'note.txt',
    type: 'application/octet-stream',
  },
])

// FormData: text fields and files, which native reads by uri into a multipart body.
const form = new FormData()
form.append('title', 'Trip')
form.append('photo', { uri: 'file:///photo.jpg', name: 'photo.jpg', type: 'image/jpeg' })
form.append('count', 2)
await fetch('https://example.com/upload', { method: 'POST', body: form })
assert.deepEqual(fetchRequests.at(-1).body, {
  formData: [
    { name: 'title', value: 'Trip' },
    { name: 'photo', uri: 'file:///photo.jpg', filename: 'photo.jpg', type: 'image/jpeg' },
    { name: 'count', value: '2' },
  ],
})

// AbortController: the promise rejects with an AbortError at once, and native cancels the request.
const controller = new AbortController()
const abortedRequest = fetch('https://example.com/slow', { signal: controller.signal })
controller.abort()
await assert.rejects(abortedRequest, { name: 'AbortError' })
assert.equal(abortedFetchIds.length, 1)
await settle() // the fake's late answer finds no request: nothing happens
await assert.rejects(fetch('https://example.com', { signal: controller.signal }), {
  name: 'AbortError',
})
assert.equal(abortedFetchIds.length, 1) // aborted before it started: native never heard of it

press(buttonTitled('Reset', dataId))
await settle()
assert.equal(storage.has('dataPageVisits'), false)

press(buttonTitled('Pause', dataId))
await settle()
assert.ok(viewsById[buttonTitled('Resume', dataId)])

function startStreamedResponse(requestId, url) {
  const report = (eventName, payload) => globalThis.__networkEvent(requestId, eventName, payload)
  streamedResponses.set(requestId, { report, streaming: false, kept: [] })
  setTimeout(() =>
    report('response', { status: 200, headers: { 'Content-Type': 'text/event-stream' }, url }),
  )
}

const lastStreamedResponse = () => [...streamedResponses.values()].at(-1)

function sendChunk(bytes) {
  const response = lastStreamedResponse()

  if (response.streaming) response.report('chunk', { data: new Uint8Array(bytes) })
  else response.kept.push(new Uint8Array(bytes))
}

function endStream() {
  const response = lastStreamedResponse()

  if (!response.streaming) {
    const bytes = Buffer.concat(response.kept.splice(0))
    response.report('data', {
      data: { blobId: storeBlob(bytes), offset: 0, size: bytes.length, type: '' },
    })
  }
  response.report('complete', { error: null, timedOut: false })
}

// fetch resolves with the headers; response.body streams the bytes as they arrive, those native already
// has first. A character split across chunks decodes whole with { stream: true }.
const streamed = await fetch('https://example.com/stream')
assert.equal(streamed.headers.get('content-type'), 'text/event-stream')
const streamedBody = streamed.body
assert.equal(streamed.bodyUsed, false) // getting the body doesn't use it
sendChunk(Buffer.from('data: hel'))
const streamedReader = streamedBody.getReader()
const decoder = new TextDecoder()
const firstRead = await streamedReader.read()
assert.equal(decoder.decode(firstRead.value, { stream: true }), 'data: hel')
assert.equal(streamed.bodyUsed, true)
const emoji = Buffer.from('lo 😀')
const nextRead = streamedReader.read()
sendChunk(emoji.subarray(0, 5))
assert.equal(decoder.decode((await nextRead).value, { stream: true }), 'lo ')
sendChunk(emoji.subarray(5))
assert.equal(decoder.decode((await streamedReader.read()).value, { stream: true }), '😀')
const lastRead = streamedReader.read()
endStream()
assert.equal((await lastRead).done, true)
await assert.rejects(streamed.text(), TypeError) // the body was used

// text() without streaming: native keeps the whole body, as for any response.
const whole = await fetch('https://example.com/stream')
sendChunk(Buffer.from('a'))
sendChunk(Buffer.from('b'))
const wholeText = whole.text()
endStream()
assert.equal(await wholeText, 'ab')

// clone(): both read the same bytes.
const original = await fetch('https://example.com/stream')
const copy = original.clone()
sendChunk(Buffer.from('same'))
const bothTexts = Promise.all([original.text(), copy.text()])
await settle()
endStream()
assert.deepEqual(await bothTexts, ['same', 'same'])

// Aborting mid-stream errors the read and cancels the request natively; so does reader.cancel().
const streamController = new AbortController()
const abortedStream = await fetch('https://example.com/stream', { signal: streamController.signal })
const abortedReader = abortedStream.body.getReader()
const pendingRead = abortedReader.read()
await settle()
const abortsBefore = abortedFetchIds.length
streamController.abort()
await assert.rejects(pendingRead, { name: 'AbortError' })
assert.equal(abortedFetchIds.length, abortsBefore + 1)
sendChunk(Buffer.from('late')) // dropped: the stream is done

const canceled = await fetch('https://example.com/stream')
const canceledReader = canceled.body.getReader()
const canceledRead = canceledReader.read()
await settle()
await canceledReader.cancel()
assert.equal((await canceledRead).done, true)
assert.equal(abortedFetchIds.length, abortsBefore + 2)

// A body is read once: after text(), `body` errors and text() still gets every byte.
const readOnce = await fetch('https://example.com/stream')
sendChunk(Buffer.from('once'))
const readOnceText = readOnce.text()
await assert.rejects(readOnce.body.getReader().read(), TypeError)
endStream()
assert.equal(await readOnceText, 'once')

// text() after taking `body` (unread) reads it through the stream.
const takenBody = await fetch('https://example.com/stream')
assert.ok(takenBody.body)
sendChunk(Buffer.from('taken'))
const takenText = takenBody.text()
await settle()
endStream()
assert.equal(await takenText, 'taken')

// A `body` taken before clone() is left locked; both clones still read every byte.
const beforeClone = await fetch('https://example.com/stream')
const oldBody = beforeClone.body
const clonedCopy = beforeClone.clone()
await assert.rejects(oldBody.getReader().read(), TypeError)
sendChunk(Buffer.from('both'))
const clonedTexts = Promise.all([beforeClone.text(), clonedCopy.text()])
await settle()
endStream()
assert.deepEqual(await clonedTexts, ['both', 'both'])

// Once the request ends, its signal no longer aborts it natively.
const settledController = new AbortController()
const settledResponse = await fetch('https://example.com/stream', {
  signal: settledController.signal,
})
const settledText = settledResponse.text()
endStream()
await settledText
const abortsBeforeLateAbort = abortedFetchIds.length
settledController.abort()
assert.equal(abortedFetchIds.length, abortsBeforeLateAbort)

// As before streaming: every method goes uppercase, a network failure is 'Network request failed', and
// an abort is an AbortError whatever the signal's reason.
for (const method of ['get', 'post', 'put', 'patch', 'delete', 'purge']) {
  await fetch('https://example.com/items', { method, body: method === 'get' ? undefined : '{}' })
  assert.equal(fetchRequests.at(-1).method, method.toUpperCase())
}
await assert.rejects(fetch('https://example.com/offline'), {
  name: 'TypeError',
  message: 'Network request failed',
})
await assert.rejects(fetch('https://example.com/stream', { signal: AbortSignal.timeout(0) }), {
  name: 'AbortError',
})

// ---------- Deep links and not found ----------

globalThis.__openURL('nativue://does/not/exist')
await settle()
assert.equal(titleOf(topRootScreenId()), 'Not found')
assert.ok(renderedTexts(topRootScreenId()).includes('Nothing at /does/not/exist'))

press(pressableContaining('Go to the start ›', topRootScreenId())) // <Link href="/">
await settle()
assert.equal(rootScreenIds().length, 1)
assert.equal(tabBar.props.selectedIndex, 0)

// ---------- Pull to refresh and the empty list ----------

await openList()
globalThis.__dispatch(listViewId, 'refresh')
await settle()
assert.equal(listView.props.refreshing, true)

await new Promise((resolve) => setTimeout(resolve, 900))
assert.equal(listView.props.refreshing, false)
assert.ok(listTexts().includes('1,000 ITEMS · 0 DONE'))

while (listWindow().children.length > 0) {
  const firstRowId = descendantOfType(listWindow().children[0], 'SwipeableView')
  press(descendantOfType(viewsById[firstRowId].children[1], 'PressableView')) // Delete
  await settle()
}
assert.ok(listTexts().includes('Nothing here. Pull to bring the items back.')) // #empty slot

// ---------- SectionList: sections, sticky headers, scrollToLocation ----------

const sectionsId = await open('explore/sections')
const sectionsViewId = descendantOfType(sectionsId, 'ScrollView')
const stickyCopies = () =>
  renderedViewIds(sectionsId).filter((id) => {
    const view = viewsById[id]

    return view.type === 'View' && view.style.position === 'absolute' && view.style.top === 0
  })
// Where a sticky copy sits in the content at scroll position y, from its curve, as native follows it.
const translationAt = (viewId, y) => {
  const curve = animated.nodes[animated.styles[viewId].transform[0].node]
  const { inputRange, outputRange } = curve
  const clamped = Math.min(Math.max(y, inputRange[0]), inputRange.at(-1))
  const segment = Math.max(inputRange.findIndex((input) => input >= clamped) - 1, 0)
  const progress = (clamped - inputRange[segment]) / (inputRange[segment + 1] - inputRange[segment])

  assert.equal(curve.parent, animated.events[sectionsViewId].scroll.visibleTop)

  return outputRange[segment] + progress * (outputRange[segment + 1] - outputRange[segment])
}

// Each section's header, its rows and the list's footer.
assert.ok(renderedTexts(sectionsId).includes('A'))
assert.ok(renderedTexts(sectionsId).includes('Ada'))
assert.ok(renderedTexts(sectionsId).includes('42 contacts'))

// Copies of A's header and of B's (5 rows down; rows are 50 points until measured) over the list,
// natively on their rows, then A's pinned at the top until B's arrives and pushes it up.
const [copyOfA, copyOfB] = stickyCopies()
assert.deepEqual(renderedTexts(copyOfA), ['A'])
assert.deepEqual(renderedTexts(copyOfB), ['B'])
assert.equal(translationAt(copyOfA, -30), 0)
assert.equal(translationAt(copyOfA, 120), 120)
assert.equal(translationAt(copyOfA, 220), 200)
assert.equal(translationAt(copyOfB, 0), 250)
assert.equal(translationAt(copyOfB, 220), 250)
assert.equal(translationAt(copyOfB, 300), 300)

// Far down, the pinned header's copy stays though its row has left the rendered window.
globalThis.__dispatch(sectionsViewId, 'scroll', { x: 0, y: 1500, width: 358, height: 600 })
await settle()
const [pinnedCopy] = stickyCopies()
assert.equal(translationAt(pinnedCopy, 1500), 1500)
assert.deepEqual(viewsById[pinnedCopy].props.accessibility, { hidden: true })

// The letters scroll to their section: B's header is the 6th row.
press(pressableContaining('B', sectionsId))
await settle()
assert.deepEqual(scrollCalls.at(-1)?.slice(0, 4), ['scrollTo', sectionsViewId, null, 250])

// ---------- Colors ----------

assert.equal(processColor('red'), 0xff0000ff)
assert.equal(processColor('#42b883'), 0x42b883ff)
assert.equal(processColor('#f80'), 0xff8800ff)
assert.equal(processColor('#ff000080'), 0xff000080)
assert.equal(processColor('rgba(255, 0, 0, 0.5)'), 0xff000080)
assert.equal(processColor('rgb(0, 128, 255)'), 0x0080ffff)
assert.equal(processColor('transparent'), 0x00000000)
assert.equal(processColor('not-a-color'), null)

// ---------- Saved state ----------

assert.deepEqual(JSON.parse(storage.get('items')), []) // the list was emptied above
assert.equal(storage.get('hideDoneItems'), 'false')

// ---------- Tailwind (@nativue/tailwind) ----------

// class="flex-1 items-center rounded-full border-2 py-2", plus the selected plan's colors (brand comes
// from the demo's src/tailwind.css).
const tailwindId = await open('explore/tailwind')
const planStyle = (plan) => viewsById[pressableContaining(plan, tailwindId)].style
const brandGreen = processColor('#0e9f84')
assert.deepEqual(planStyle('Pro'), {
  flex: 1,
  alignItems: 'center',
  borderRadius: 9999,
  borderWidth: 2,
  paddingVertical: 8,
  borderColor: brandGreen,
  backgroundColor: brandGreen,
})

press(pressableContaining('Team', tailwindId))
await settle()
assert.equal(planStyle('Team').backgroundColor, brandGreen)
assert.equal(planStyle('Pro').backgroundColor, processColor('#ffffff'))
assert.notEqual(planStyle('Pro').borderColor, brandGreen)

// style wins over class.
const styledBoxId = findViewId(
  (view) =>
    view.children.some((childId) => viewsById[childId].text === 'class="bg-sky-500", style purple'),
  tailwindId,
)
assert.equal(viewsById[styledBoxId].style.backgroundColor, processColor('#af52de'))

// Variants: active: while pressed, dark: with the system's scheme, ios: on the fake native's platform.
const pressMeId = pressableContaining('Press me', tailwindId)
const inkColor = processColor('#0b1220')
globalThis.__dispatch(pressMeId, 'pressin')
await settle()
assert.equal(viewsById[pressMeId].style.backgroundColor, inkColor)
assert.deepEqual(viewsById[pressMeId].style.transform, [{ scale: 0.95 }])
globalThis.__dispatch(pressMeId, 'pressout')
await waitForPressRelease()
assert.equal(viewsById[pressMeId].style.backgroundColor, brandGreen)
assert.equal(viewsById[pressMeId].style.transform, null)

// focus: while the input has focus, disabled: on a disabled Pressable (which the native view gets too).
const focusInputId = findViewId((view) => view.type === 'TextInput', tailwindId)
assert.equal(viewsById[focusInputId].style.borderColor, processColor('#e2e8f0'))
globalThis.__dispatch(focusInputId, 'focus')
await settle()
assert.equal(viewsById[focusInputId].style.borderColor, brandGreen)
globalThis.__dispatch(focusInputId, 'blur')
await settle()
assert.equal(viewsById[focusInputId].style.borderColor, processColor('#e2e8f0'))
const disabledId = pressableContaining('Disabled', tailwindId)
assert.equal(viewsById[disabledId].props.disabled, true)
assert.equal(viewsById[disabledId].style.backgroundColor, processColor('#cad5e2'))

const darkCardId = findViewId(
  (view) =>
    view.children.some((childId) => viewsById[childId].text === 'This card follows dark mode'),
  tailwindId,
)
assert.equal(viewsById[darkCardId].style.backgroundColor, processColor('#ffffff'))
// The demo's own styles (themedStyles in lib/theme.ts) follow the scheme too: the page's background.
const pageId = findViewId(
  (view) => view.type === 'ScrollView' && view.children.length > 0,
  tailwindId,
)
assert.equal(viewsById[pageId].style.backgroundColor, processColor('#f1f5f9'))
globalThis.__colorSchemeChanged('dark')
await settle()
assert.equal(viewsById[darkCardId].style.backgroundColor, inkColor)
assert.equal(viewsById[pageId].style.backgroundColor, inkColor)
globalThis.__colorSchemeChanged('light')
await settle()
assert.equal(viewsById[darkCardId].style.backgroundColor, processColor('#ffffff'))
assert.equal(viewsById[pageId].style.backgroundColor, processColor('#f1f5f9'))

// Text styles and one side's corners; uppercase changes the text sent, the same on both platforms.
const roundedTopId = findViewId((view) => view.style?.borderTopLeftRadius === 16, tailwindId)
assert.equal(viewsById[roundedTopId].style.borderTopRightRadius, 16)
assert.equal(viewsById[roundedTopId].style.borderBottomLeftRadius, undefined)
const shoutingId = findViewId((view) => view.text === 'ROUNDED ON TOP', tailwindId)
assert.equal(viewsById[shoutingId].style.letterSpacing, '0.1em')
const italicId = findViewId((view) => view.text === 'and italic below', tailwindId)
assert.equal(viewsById[italicId].style.fontStyle, 'italic')
const clampedId = findViewId((view) => view.style?.lineClamp === 2, tailwindId)
assert.equal(viewsById[clampedId].style.lineHeight, 24)
findViewId((view) => view.style?.lineClamp === 1, tailwindId)

const platformCardId = findViewId(
  (view) => view.children.some((childId) => viewsById[childId].text === 'Blue on iOS'),
  tailwindId,
)
assert.ok(viewsById[platformCardId].style.backgroundColor) // ios:bg-sky-100, not android:'s

// ---------- SVG: <svg> as on the web, drawn by one native view ----------

const svgScreenId = await open('explore/svg')
const [chartId, effectsId, illustrationId, badgeId, moreId] = renderedViewIds(svgScreenId).filter(
  (id) => viewsById[id].type === 'Svg',
)
const drawingOf = (id) => viewsById[id].props.drawing
const elementsTagged = (element, tag) => [
  ...(element[0] === tag ? [element] : []),
  ...(Array.isArray(element[2]) ? element[2].flatMap((child) => elementsTagged(child, tag)) : []),
]
// <text>'s content is its runs: its text and its <tspan>s.
const chartTitle = () =>
  elementsTagged(drawingOf(chartId), 'text')
    .at(-1)[2]
    .map((run) => run[2])
    .join('')

// A font-family list: native looks up its first family.
assert.equal(elementsTagged(drawingOf(chartId), 'text').at(-1)[1]['font-family'], 'system-ui')

// What's inside the <svg> never becomes a native view: the root gets it all as one drawing.
assert.equal(renderedViewIds(chartId).length, 1)
assert.deepEqual(drawingOf(chartId)[1].viewBox, [0, 0, 300, 170])
assert.equal(elementsTagged(drawingOf(chartId), 'stop')[0][1]['stop-opacity'], 0.45)
assert.equal(elementsTagged(drawingOf(chartId), 'stop')[0][1].offset, 0)
assert.deepEqual(viewsById[chartId].style.width, 320) // the width attribute sizes it
assert.equal(chartTitle(), 'Sun: 8,300 steps')

const circles = elementsTagged(drawingOf(chartId), 'circle')
assert.equal(circles.length, 7)
assert.ok(circles.every(([, attributes]) => typeof attributes.nodeId === 'number')) // they take presses
assert.equal(typeof circles[0][1].fill, 'number') // colors as 0xRRGGBBAA, like styles

globalThis.__dispatch(chartId, 'elementpress', { nodeIds: [circles[3][1].nodeId], x: 0, y: 0 })
await settle()
assert.equal(chartTitle(), 'Thu: 9,800 steps')
assert.equal(elementsTagged(drawingOf(chartId), 'circle')[3][1].r, 7)

// <Svg>, <Circle>, <G>: the same drawing, the transform as a matrix.
const group = elementsTagged(drawingOf(illustrationId), 'g')[0]
assert.equal(group[1].opacity, 0.85)
assert.deepEqual(
  group[1].transform.map((value) => Number(value.toFixed(3))),
  [0.966, 0.259, -0.259, 0.966, 80, 14],
)
assert.equal(elementsTagged(drawingOf(illustrationId), 'radialGradient')[0][1].id, 'sun')
// style="fill: ..." is a drawing attribute too.
assert.equal(elementsTagged(drawingOf(illustrationId), 'rect')[0][1].fill, 0x94a3b8ff)

// <use href="#star">: a copy of the symbol, moved and fitted, inheriting the <use>'s fill.
const effects = drawingOf(effectsId)
const stars = effects[2].filter(([tag, attributes]) => tag === 'g' && attributes.fill !== undefined)
assert.equal(stars.length, 3)
assert.deepEqual(stars[1][1].transform, [1, 0, 0, 1, 30, 84])
assert.equal(stars[1][2][0][0], 'g') // the symbol's viewBox, fitted into 22 by 22
assert.equal(elementsTagged(stars[1][2][0], 'path').length, 1)
// A gradient's href lends it the stops and attributes it doesn't set.
const across = elementsTagged(effects, 'linearGradient').find(
  ([, attributes]) => attributes.id === 'brandAcross',
)
assert.equal(elementsTagged(across, 'stop').length, 2)
assert.deepEqual([across[1].x2, across[1].y2], [1, 0])
// filter="url(#id)" with an feDropShadow: a shadow, [dx, dy, blur, color, inner].
const card = elementsTagged(effects, 'rect').find(([, attributes]) => attributes.shadows)
assert.deepEqual(card[1].shadows[0].slice(0, 3), [0, 3, 3])
assert.equal(card[1].filter, undefined)
// <text> and its <tspan>: runs, whitespace collapsed to single spaces and trimmed at the ends.
const [doneText] = elementsTagged(effects, 'text')
assert.deepEqual(
  doneText[2].map(([, , text]) => text),
  ['75% done ', "of today's goal"], // the space between them is one, as in SVG
)
const ring = () =>
  elementsTagged(drawingOf(effectsId), 'circle').find(
    ([, attributes]) => attributes['stroke-dashoffset'] !== undefined,
  )
assert.equal(Math.round(ring()[1]['stroke-dashoffset']), 47)
press(pressableContaining('More progress', svgScreenId))
await settle()
assert.equal(ring()[1]['stroke-dashoffset'], 0)

// An imported .svg is a component: its <style>'s rules applied to the elements they select, the more
// specific one winning (#badge .ring over .cls-1 order), and the <style> itself left out.
const badgeDrawing = drawingOf(badgeId)
const [badgeRing, badgeDisc] = elementsTagged(badgeDrawing, 'circle')
assert.equal(badgeRing[1].fill, 0x4af2aeff)
assert.equal(badgeDisc[1].fill, 0x0e9f84ff)
assert.equal(elementsTagged(badgeDrawing, 'path')[0][1]['stroke-width'], 4)
assert.equal(elementsTagged(badgeDrawing, 'style').length, 0)
assert.equal(viewsById[badgeId].style.width, 48)

// Design tools' shadows (feOffset, feGaussianBlur, feColorMatrix): in the matrix's color, and inside
// the element with an arithmetic feComposite.
const more = drawingOf(moreId)
const exportedCard = elementsTagged(more, 'rect').find(([, attributes]) => attributes.shadows)
assert.deepEqual(exportedCard[1].shadows, [
  [0, 4, 4, 0x0b122040, 0],
  [0, -3, 2, 0x4af2aeff, 1],
])
// feColorMatrix type="saturate": a color matrix on the element itself.
const grayscale = elementsTagged(more, 'image')[0][1].colorMatrix
assert.deepEqual(grayscale.slice(0, 3), [0.213, 0.715, 0.072])
// feGaussianBlur alone: a blur. Filters themselves aren't sent.
assert.equal(elementsTagged(more, 'circle')[0][1].blur, 4)
assert.equal(elementsTagged(more, 'filter').length, 0)
// Markers become groups at the vertices: an arrow at each end of the path, turned with it.
const markedPath = elementsTagged(more, 'g').find(([, , children]) => children[0]?.[0] === 'path')
assert.equal(markedPath[2].length, 3)
// A marker's content inherits from the <marker>, not from the path's stroke.
assert.equal(markedPath[2][1][1].stroke, 'none')
assert.ok(elementsTagged(more, 'circle').length >= 3) // the polyline's middle vertices
// <pattern> goes to native with its transform as a matrix; <image> with its source.
const [stripes] = elementsTagged(more, 'pattern')
assert.equal(stripes[1].patternTransform.length, 6)
assert.equal(typeof elementsTagged(more, 'image')[0][1].href, 'string')
// <textPath>: its run carries the path it follows.
const curveRun = elementsTagged(more, 'text').at(-1)[2][0]
assert.equal(curveRun[0], 'textPath')
assert.equal(curveRun[1].d, 'M20 215 Q150 150 280 215')
assert.equal(curveRun[1].startOffset, '50%')
assert.equal(curveRun[2], 'Text along a curve')

// ---------- backgroundImage: CSS gradients, parsed for native ----------

const gradientsScreenId = await open('explore/gradients')
const gradientsOf = (id) =>
  renderedViewIds(id)
    .map((viewId) => viewsById[viewId].style.backgroundImage)
    .filter(Boolean)
const [diagonal, threeStops, toCorner, circle, ellipse, tailwindLinear, tailwindRadial, layered] =
  gradientsOf(gradientsScreenId)

assert.deepEqual(diagonal, [
  {
    type: 'linear',
    angle: 135,
    colors: [processColor('#4af2ae'), processColor('#10b39b')],
    positions: [0, 1],
  },
])
assert.deepEqual(threeStops[0].positions, [0, 0.5, 1])
// "in oklab" is left out; a corner is native's to work out, at the view's size.
assert.deepEqual(toCorner[0].to, ['top', 'right'])
assert.deepEqual(circle[0].center, [
  [0, 0],
  [0, 0],
])
assert.equal(circle[0].shape, 'circle')
assert.equal(circle[0].extent, 'farthest-corner')
assert.equal(ellipse[0].extent, 'closest-side')
// transparent fades the color before it out, as CSS mixes colors: not through black.
assert.equal(ellipse[0].colors.at(-1), (processColor('#ff9500') & 0xffffff00) >>> 0)
// Layers, the first on top; a color function keeps its commas.
assert.equal(layered.length, 2)
assert.deepEqual(layered[0].center, [
  [0.8, 0],
  [0.2, 0],
])
assert.equal(layered[0].colors[0], processColor('rgba(255, 255, 255, 0.6)'))
assert.deepEqual(layered[0].positions, [0, 0.4])
assert.equal(layered[1].angle, 160)
// Tailwind's classes: their variables, from different classes, resolved for the element.
assert.deepEqual(tailwindLinear[0].to, ['right'])
assert.equal(tailwindLinear[0].colors.length, 3)
assert.deepEqual(tailwindLinear[0].positions, [0, 0.5, 1])
assert.deepEqual(tailwindRadial[0].center, [
  [0.25, 0],
  [0.25, 0],
])
assert.deepEqual(tailwindRadial[0].positions, [0, 0.75])
assert.equal(tailwindRadial[0].colors[0], processColor('#ffffff'))

// ---------- Native plugins (@nativue/haptics, @nativue/clipboard) ----------

const hapticsId = await open('explore/haptics')
globalThis.__dispatch(pressableContaining('heavy', hapticsId), 'press')
globalThis.__dispatch(pressableContaining('error', hapticsId), 'press')
globalThis.__dispatch(pressableContaining('selection', hapticsId), 'press')
assert.deepEqual(hapticsCalls, [['impact', 'heavy'], ['notification', 'error'], ['selection']])

const clipboardId = await open('explore/clipboard')
globalThis.__dispatch(pressableContaining('Copy', clipboardId), 'press')
await settle()
assert.deepEqual(copiedTexts, ['Hello from nativue'])
assert.ok(renderedTexts(clipboardId).includes('Copied'))

// @nativue/audio: an imported sound plays as a data: URL; the recorder's state follows native's events,
// and its file goes to a player.
const audioId = await open('explore/audio')
const createdPlayers = audioCalls.filter(([name]) => name === 'createPlayer')
const [dingPlayerId, dingSource] = createdPlayers[0].slice(1)
assert.ok(dingSource.uri.startsWith('data:audio/wav;base64,'))
assert.equal(
  createdPlayers[1][2].uri,
  'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
)
press(buttonTitled('Ding', audioId))
assert.deepEqual(audioCalls.slice(-2), [
  ['seek', dingPlayerId, 0],
  ['play', dingPlayerId],
])
press(buttonTitled('Record', audioId))
await settle()
const recorderId = audioCalls.find(([name]) => name === 'record')[1]
globalThis.__nativeEvent('audio.recorderEvent', { recorderId, isRecording: true, currentTime: 1.5 })
await settle()
assert.ok(renderedTexts(audioId).includes('Recording · 1.5 s'))
press(buttonTitled('Stop', audioId))
await settle()
const recordingPlayerId = createdPlayers[2][1]
assert.deepEqual(audioCalls.at(-1), [
  'replace',
  recordingPlayerId,
  { uri: 'file:///caches/nativue-audio/recording-1.m4a', headers: null },
])
assert.equal(await open('explore/clipboard'), clipboardId)
assert.deepEqual(
  audioCalls.filter(([name]) => name === 'releasePlayer' || name === 'releaseRecorder').length,
  4,
) // its screen closed: the players and the recorder go with it

// @nativue/image-picker: pick() and openCamera() pass their options on, and what comes back shows.
const imagePickerId = await open('explore/image-picker')
press(pressableContaining('Up to 5', imagePickerId))
await settle()
assert.deepEqual(pickCalls, [[5, 'all']])
assert.equal(
  renderedViewIds(imagePickerId).filter((id) => viewsById[id].type === 'Image').length,
  2,
)
assert.ok(renderedTexts(imagePickerId).includes('image 400×300, 2 KB'))
press(pressableContaining('Video', imagePickerId))
await settle()
assert.deepEqual(cameraCalls, [['videos', 30, 'high']])
assert.ok(renderedTexts(imagePickerId).includes('video 400×300, 2 KB, 4.3 s'))
// @nativue/file-system: a note saved, appended to and read back, and a download with its progress.
const fileSystemId = await open('explore/file-system')
press(pressableContaining('Save', fileSystemId))
await settle()
await settle()
assert.equal(files.get('file:///app/Documents/notes/note.txt'), 'Hello from nativue')
press(pressableContaining('Read', fileSystemId))
await settle()
assert.ok(renderedTexts(fileSystemId).includes('Hello from nativue'))
press(pressableContaining('Download', fileSystemId))
await settle()
await settle()
assert.deepEqual(transfers, [
  ['download', 'https://picsum.photos/id/1018/3000/2000', 'file:///app/Caches/photo.jpg'],
])
assert.ok(renderedTexts(fileSystemId).includes('200: 2 KB saved'))

// @nativue/device, localization and crypto: their sync native functions.
const deviceId = await open('explore/device')
const deviceTexts = renderedTexts(deviceId)
assert.ok(deviceTexts.includes('1.2.0 (12)'))
assert.ok(deviceTexts.includes('Apple iPhone17,1'))
assert.ok(deviceTexts.includes('pt-BR'))
assert.ok(deviceTexts.some((text) => text.includes('America/Sao_Paulo')))
assert.ok(deviceTexts.includes('1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed'))
assert.ok(deviceTexts.includes('019ad2c4-6f3b-7c1e-9a4f-3b2e8d1c0a77'))
assert.ok(deviceTexts.includes('SHA-256: sha256(nativue)'))

// @nativue/network: the state as read, then as it changes.
const networkId = await open('explore/network')
await settle()
assert.ok(renderedTexts(networkId).includes('Wi-Fi'))
globalThis.__nativeEvent('network.change', {
  isConnected: false,
  isInternetReachable: false,
  type: 'none',
  isExpensive: false,
})
await settle()
assert.ok(renderedTexts(networkId).includes('Offline'))

// @nativue/auth-session: the redirect's params come back, the state checks out and the code is exchanged.
const authSessionId = await open('explore/auth-session')
press(pressableContaining('Sign in', authSessionId))
for (let step = 0; step < 6; step++) await settle()
assert.equal(openedSessions[0][1], 'nativue://oauth')
assert.ok(openedSessions[0][0].includes('code_challenge=challenge'))
const tokenRequest = fetchRequests.find(({ url }) => url.endsWith('/connect/token'))
assert.ok(tokenRequest.body.string.includes('code=the-code'))
assert.ok(tokenRequest.body.string.includes('code_verifier=verifier'))
// @nativue/biometrics: the device's status shows, and a cancel is an answer, not an error.
const biometricsId = await open('explore/biometrics')
await settle()
assert.ok(renderedTexts(biometricsId).some((text) => text.includes('Available')))
press(pressableContaining('Or passcode', biometricsId))
await settle()
assert.deepEqual(authenticationOptions, [
  {
    reason: 'Unlock the demo’s secrets',
    title: 'It’s you?',
    cancelLabel: '',
    allowDeviceCredential: true,
  },
])
assert.ok(renderedTexts(biometricsId).includes('Not unlocked: canceled'))
// @nativue/share: what's shared reaches the native side whole, and the chosen app shows.
const shareId = await open('explore/share')
press(pressableContaining('A link', shareId))
await settle()
await settle() // the content, then the share
assert.deepEqual(sharedContents, [
  {
    text: 'Vue, but truly native.',
    url: 'https://github.com/nativue/nativue',
    files: [],
    subject: 'Have a look at nativue',
    dialogTitle: '',
    mimeType: '',
  },
])
assert.ok(renderedTexts(shareId).includes('Shared with com.example.mail'))

// @nativue/camera: the view shows once the permission is granted; its props, a scanned code, and a
// photo taken through the ref, which waits for the view to register.
const cameraScreenId = await open('explore/camera')
assert.ok(!renderedViewIds(cameraScreenId).some((id) => viewsById[id].type === 'CameraView'))
press(pressableContaining('Allow the camera', cameraScreenId))
await settle()
const cameraViewId = descendantOfType(cameraScreenId, 'CameraView')
const cameraProps = () => viewsById[cameraViewId].props
assert.equal(cameraProps().facing, 'back')
assert.equal(cameraProps().mode, 'picture')
assert.equal(cameraProps().zoom, 0)
assert.deepEqual(cameraProps().barcodeTypes, ['qr', 'ean13'])
press(pressableContaining('Flip', cameraScreenId))
press(pressableContaining('Take photo', cameraScreenId))
await settle()
assert.equal(cameraProps().facing, 'front')
assert.equal(takenPictureCameraIds.length, 0) // the view hasn't said it's registered yet
globalThis.__dispatch(cameraViewId, 'registered')
globalThis.__dispatch(cameraViewId, 'ready')
globalThis.__dispatch(cameraViewId, 'barcodescanned', {
  type: 'qr',
  data: 'https://nativue.dev',
  bounds: { x: 10, y: 20, width: 100, height: 100 },
  cornerPoints: [],
})
await settle()
await settle()
assert.deepEqual(takenPictureCameraIds, [cameraProps().cameraId])
assert.ok(renderedTexts(cameraScreenId).includes('Ready'))
assert.ok(renderedTexts(cameraScreenId).includes('qr: https://nativue.dev'))
assert.ok(renderedTexts(cameraScreenId).includes('3024×4032'))

// @nativue/webview: the source splits into the native props, events reach the screen, and the methods
// reach the view by its id.
const webViewScreenId = await open('explore/webview')
const webViewId = descendantOfType(webViewScreenId, 'WebView')
const webViewProps = () => viewsById[webViewId].props
assert.equal(webViewProps().url, 'https://vuejs.org')
assert.equal(webViewProps().html, null)
assert.equal(webViewProps().javaScriptEnabled, true)
press(pressableContaining('Read title', webViewScreenId))
await settle()
assert.equal(webViewCommands.length, 0) // the view hasn't said it's registered yet
globalThis.__dispatch(webViewId, 'registered')
await settle()
await settle()
assert.equal(webViewCommands.length, 1)
webViewCommands.length = 0
globalThis.__dispatch(webViewId, 'navigationstatechange', {
  url: 'https://vuejs.org/guide',
  title: 'Guide',
  loading: false,
  canGoBack: true,
  canGoForward: false,
})
globalThis.__dispatch(webViewId, 'message', { data: 'hi' })
await settle()
assert.ok(renderedTexts(webViewScreenId).includes('https://vuejs.org/guide'))
assert.ok(renderedTexts(webViewScreenId).includes('The page sent: hi'))
press(pressableContaining('Back', webViewScreenId))
press(pressableContaining('Read title', webViewScreenId))
await settle()
await settle()
assert.ok(renderedTexts(webViewScreenId).includes('document.title: Vue.js'))
assert.equal(webViewCommands[0][0], 'goBack')
assert.equal(webViewCommands[1][1], webViewProps().webViewId)
assert.ok(webViewCommands[1][2].includes('JSON.stringify({ value: (document.title) })'))
press(pressableContaining('HTML', webViewScreenId))
await settle()
assert.equal(webViewProps().url, null)
assert.ok(webViewProps().html.includes('window.nativueWebView.postMessage'))

// @nativue/location: the permission's fields, a position, and a watch whose updates reach only it, until
// the screen stops it.
const locationId = await open('explore/location')
await settle()
await settle()
assert.ok(renderedTexts(locationId).includes('granted, precise, whenInUse'))
assert.ok(renderedTexts(locationId).includes('Location is on'))
press(pressableContaining('Always', locationId))
press(pressableContaining('Current', locationId))
press(pressableContaining('Last known', locationId))
await settle()
await settle()
assert.deepEqual(locationCalls.shift(), ['stopAllWatches']) // as the module loaded
assert.deepEqual(locationCalls.slice(0, 2), [
  ['requestPermission', true],
  ['getCurrentPosition', 'high', 30000],
])
assert.ok(renderedTexts(locationId).includes('granted, always'))
assert.ok(renderedTexts(locationId).includes('None known'))
press(pressableContaining('Start', locationId))
await settle()
const [, watchId, watchOptions] = locationCalls.find(([name]) => name === 'startWatching')
assert.deepEqual(watchOptions, { accuracy: 'high', distanceInterval: 5, timeInterval: 5000 })
globalThis.__nativeEvent('location.watch', { watchId: watchId + 1, position: POSITION })
globalThis.__nativeEvent('location.watch', { watchId, position: POSITION })
await settle()
assert.equal(renderedTexts(locationId).filter((text) => text.startsWith('-23.55052')).length, 1)
globalThis.__nativeEvent('location.watch', {
  watchId,
  code: 'ERR_PERMISSION_DENIED',
  message: 'Taken away',
})
await settle()
assert.ok(renderedTexts(locationId).includes('ERR_PERMISSION_DENIED: Taken away'))
// Native ended it: nothing left to stop, the screen can start another.
assert.ok(!locationCalls.some(([name]) => name === 'stopWatching'))
press(pressableContaining('Start', locationId))
await settle()
assert.equal(locationCalls.filter(([name]) => name === 'startWatching').length, 2)
await open('explore')
await settle()
assert.deepEqual(locationCalls.at(-1), ['stopWatching', watchId + 1])

// @nativue/maps: the children reach native as changes, only what changed; presses come back with the
// markers' own ids; a cluster press zooms in; Vue content renders for native to draw.
assert.deepEqual(mapCalls.shift(), ['releaseAll']) // as the module loaded
const mapsScreenId = await open('explore/maps')
await settle()
const mapId = descendantOfType(mapsScreenId, 'NativueMap')
const mapProps = () => viewsById[mapId].props
const { added } = mapProps().changes
const markers = added.filter(({ kind }) => kind === 'marker')
assert.equal(markers.length, 404)
assert.deepEqual(
  added.filter(({ kind }) => kind !== 'marker').map(({ kind }) => kind),
  ['polyline', 'polygon', 'circle'],
)
assert.equal(mapProps().clustering.radius, 60)
assert.deepEqual(mapProps().initialCamera.center, { latitude: -23.5614, longitude: -46.6459 })
const contents = renderedViewIds(mapId).filter(
  (id) => viewsById[id].type === 'NativueMapMarkerContent',
)
assert.equal(contents.length, 3)
assert.ok(renderedTexts(contents[0]).includes('R$ 120'))
const priceMarker = markers.find(({ hasContent }) => hasContent)
assert.deepEqual(priceMarker.anchor, { x: 0.5, y: 1 })
assert.equal(priceMarker.cluster, false)
globalThis.__dispatch(mapId, 'registered', {
  provider: '@nativue/maps-maplibre',
  unsupported: ['mapType'],
  missingProvider: null,
})
globalThis.__dispatch(mapId, 'mapready')
await settle()
// MapLibre draws it: the screen offers styles, not Apple's map types.
assert.ok(
  renderedTexts(mapsScreenId).some((text) => text.startsWith('Drawn by @nativue/maps-maplibre')),
)
assert.ok(renderedTexts(mapsScreenId).includes('Style'))
assert.ok(!renderedTexts(mapsScreenId).some((text) => text.startsWith('Type:')))
assert.equal(mapProps().mapStyle, 'https://tiles.openfreemap.org/styles/liberty')
globalThis.__dispatch(mapId, 'markerpress', { id: priceMarker.id })
await settle()
assert.ok(renderedTexts(mapsScreenId).some((text) => text.startsWith('Marker price-0')))
// Selecting it renders its content again, and changes nothing native has.
const renderCount = viewsById[contents[0]].props.renderCount
assert.ok(renderCount > 1)
const scattered = markers.filter(({ cluster, hasContent }) => cluster && !hasContent)
globalThis.__dispatch(mapId, 'clusterpress', {
  markerIds: [scattered[0].id, scattered[1].id, 'removed'],
  coordinate: scattered[0].coordinate,
})
await settle()
await settle()
assert.ok(renderedTexts(mapsScreenId).some((text) => text.startsWith('Cluster of 2')))
assert.deepEqual(mapCalls.at(-1), [
  'fitToCoordinates',
  mapProps().mapId,
  [scattered[0].coordinate, scattered[1].coordinate],
  { top: 64, right: 64, bottom: 64, left: 64 },
  true,
])
// The #cluster slot draws the counts native asks for.
globalThis.__dispatch(mapId, 'clustercounts', { counts: [3, 12] })
await settle()
const clusterContents = renderedViewIds(mapId)
  .map((id) => viewsById[id])
  .filter((view) => view.type === 'NativueMapMarkerContent' && view.props.clusterCount)
assert.deepEqual(
  clusterContents.map((view) => view.props.clusterCount),
  [3, 12],
)
press(pressableContaining('Fly to Paulista', mapsScreenId))
await settle()
assert.deepEqual(mapCalls.at(-1), [
  'animateCamera',
  mapProps().mapId,
  { center: { latitude: -23.5614, longitude: -46.6559 }, zoom: 15, bearing: 30, pitch: 45 },
  1500,
])
press(pressableContaining('Clusters on', mapsScreenId))
await settle()
assert.equal(mapProps().clustering, null)
await open('explore')
await settle()
await settle()
assert.deepEqual(mapCalls.at(-1), ['release', mapProps().mapId])

// @nativue/secure-store: saves, reads and deletes through its native side.
const secureStoreId = await open('explore/secure-store')
press(pressableContaining('Save', secureStoreId))
await settle()
await settle() // saved, then read back
assert.deepEqual([...secureItems], [['demo-token', 's3cr3t-t0ken']])
assert.ok(renderedTexts(secureStoreId).includes('Stored: s3cr3t-t0ken'))
press(pressableContaining('Delete', secureStoreId))
await settle()
await settle()
assert.equal(secureItems.size, 0)
assert.ok(renderedTexts(secureStoreId).includes('Nothing stored'))

// @nativue/sqlite: its async plugin function, and named parameters numbered before they're sent.
const sqliteId = await open('explore/sqlite')
await settle()
assert.ok(renderedTexts(sqliteId).includes('Nothing yet: add one above.'))
assert.ok(sqliteQueries.some(([sql]) => sql.startsWith('CREATE TABLE IF NOT EXISTS todos')))

globalThis.__dispatch(descendantOfType(sqliteId, 'TextInput'), 'changetext', {
  text: 'Buy milk',
  eventCount: 1,
})
press(pressableContaining('Add', sqliteId))
await settle()
assert.deepEqual(
  sqliteQueries.find(([sql]) => sql.startsWith('INSERT')),
  ['INSERT INTO todos (title) VALUES (?1)', ['Buy milk']],
)

// System: Platform.Version, Linking.openURL, and <StatusBar> while its screen is focused.
const systemId = await open('explore/system')
await settle()

// Alert.alert: the buttons go to native with their styles; the pressed one's onPress runs, and a dismissed
// alert runs the cancel button's.
press(buttonTitled('Show an alert', systemId))
await settle()
await settle()
assert.deepEqual(shownAlerts.at(-1), {
  title: 'Delete the photo?',
  message: "It can't be undone.",
  buttons: [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive' },
  ],
  cancelable: true,
})
// The Delete button's onPress is async: Alert.alert resolves once it's done.
await new Promise((resolve) => setTimeout(resolve, 150))
await settle()
assert.ok(renderedTexts(systemId).includes('Deleted, and the alert is done'))
nextAlertAnswer = -1
press(buttonTitled('Show an alert', systemId))
await settle()
await settle()
assert.ok(renderedTexts(systemId).includes('Kept, and the alert is done'))
nextAlertAnswer = 1
assert.ok(renderedTexts(systemId).includes('ios 18.2'))
assert.deepEqual(statusBarCalls.at(-1), ['auto', false])
press(pressableContaining('light', systemId))
await settle()
assert.deepEqual(statusBarCalls.at(-1), ['light', false])
press(pressableContaining('An app that isn’t installed', systemId))
await settle()
await settle()
assert.equal(openedURLs.at(-1), 'nativue-missing-app://open')
assert.ok(
  renderedTexts(systemId).includes('ERR_UNAVAILABLE: No app can open nativue-missing-app://open'),
)
await open('explore')
await settle()
assert.deepEqual(statusBarCalls.at(-1), ['auto', false])

// ---------- Errors ----------

const errorsId = await open('explore/errors')
press(pressableContaining('Throw in a press handler', errorsId))
assert.equal(reportedErrors.at(-1).message, 'Error: Something went wrong in a press handler')

press(pressableContaining('Break the render', errorsId))
await settle()
const renderError = reportedErrors.at(-1)
assert.match(renderError.message, /^TypeError/)
assert.ok(renderError.details.startsWith('render function\n'))
assert.ok(renderError.details.includes('  in src/app/(tabs)/explore/errors.vue\n'))

// An alert button's onPress that fails reaches the error screen too, though nothing awaits the alert.
nextAlertAnswer = 0
press(pressableContaining("Throw in an alert's button", errorsId))
await settle()
await settle()
assert.equal(reportedErrors.at(-1).message, 'Error: The draft could not be saved')
assert.ok(reportedErrors.at(-1).details.startsWith('Alert: the "Save" button\'s onPress'))
nextAlertAnswer = 1

// ---------- Source maps ----------

// "AAAA;AACA;AACA": the bundle's lines 1 to 3 come from the same lines of the source. Frames outside
// the app's src/ collapse.
const symbolicate = createSymbolicator({
  'main.bundle.js': {
    sourceMap: {
      version: 3,
      sources: ['../../src/app/index.vue', '../../node_modules/vue/index.js'],
      names: [],
      mappings: 'AAAA;AACA;ACCA',
    },
    directory: 'ios/App',
  },
  'hmr_patch_1.js': {
    sourceMap: { version: 3, sources: ['../../src/app/detail.vue'], names: [], mappings: 'AAAA' },
    directory: 'ios/App',
  },
})
assert.equal(
  symbolicate('Error: boom\n    at setup (hmr_patch_1.js:1:1)'),
  'Error: boom\n    at setup (src/app/detail.vue:1:1)',
)
// Hermes' native frames count as framework frames.
assert.equal(
  symbolicate(
    'Error: boom\n    at throwInHandler (main.bundle.js:2:1)\n    at apply (native)\n    at call (main.bundle.js:3:1)',
  ),
  'Error: boom\n    at throwInHandler (src/app/index.vue:2:1)\n… 2 framework frame(s)',
)

console.log('ok')
