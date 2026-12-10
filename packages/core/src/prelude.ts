// The web APIs JavaScript engines don't have, built on the native bridge: console and timers; and the
// tracking of unhandled promise rejections. Runs first, before any other module. Engines (and Node, in
// tests) that have them keep theirs.
import { createConsole, reportToDebugger } from './console'
import { reportError } from './errors'

const timerCallbacks = new Map<number, () => void>()
let nextTimerId = 1

function armTimer(timerId: number, callback: () => void, delay: number) {
  timerCallbacks.set(timerId, callback)
  __native.setTimer(timerId, delay)
}

function millisecondsOf(delay: number | undefined) {
  return Math.max(0, Math.round(delay ?? 0))
}

// In development, the dev server's hot client also prints it in the terminal.
globalThis.console ??= createConsole((level, text) => {
  __native.log(text, level)
  globalThis.__nativueOnLog?.(level, text)
})
if (globalThis.__nativueDebuggerConsole) {
  reportToDebugger(globalThis.console, globalThis.__nativueDebuggerConsole)
}

globalThis.setTimeout ??= (callback, delay, ...args) => {
  const timerId = nextTimerId++
  armTimer(timerId, () => callback(...args), millisecondsOf(delay))

  return timerId
}

// Re-arms before running the callback, so clearInterval inside it still stops the interval.
globalThis.setInterval ??= (callback, delay, ...args) => {
  const timerId = nextTimerId++
  const interval = millisecondsOf(delay)
  const tick = () => {
    armTimer(timerId, tick, interval)
    callback(...args)
  }
  armTimer(timerId, tick, interval)

  return timerId
}

globalThis.clearTimeout ??= (timerId) => {
  if (timerId != null) timerCallbacks.delete(timerId)
}

globalThis.clearInterval ??= globalThis.clearTimeout

// Native calls it when a timer's delay has passed.
globalThis.__fireTimer = (timerId) => {
  const callback = timerCallbacks.get(timerId)
  timerCallbacks.delete(timerId)
  callback?.()
}

type PromiseRejectionTracker = (options: {
  allRejections: boolean
  onUnhandled: (id: number, error: unknown) => void
  onHandled: (id: number) => void
}) => void

const hermesInternal = (
  globalThis as { HermesInternal?: { enablePromiseRejectionTracker?: PromiseRejectionTracker } }
).HermesInternal

// A promise rejected with nothing to catch it (an async function nobody awaits) is an error too. Hermes
// tells on a timer, up to 2 s after the rejection: a catch added later finds the error already reported.
hermesInternal?.enablePromiseRejectionTracker?.({
  allRejections: true,
  onUnhandled: (_id, error) => reportError(error, ['Unhandled promise rejection']),
  onHandled: () => console.warn('A promise reported as unhandled was caught after all'),
})
