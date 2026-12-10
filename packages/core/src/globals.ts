// What the JavaScript engine has globally: the bridge, the hooks native calls into, and the web APIs
// prelude.ts (timers, console) and fetch.ts provide. No DOM.
import type { ColorScheme, EdgeInsets, WindowSize } from './appearance'
import type { createConsole, LogLevel } from './console'
import type { LayoutEvent, NativeModule, NetworkEventPayloads } from './types'

declare global {
  var __native: NativeModule
  var __NATIVUE_HOT__: { clientId: string; serverURL: string } | undefined
  var __dispatch: (nodeId: number, eventName: string, payload: unknown) => void
  var __layoutsChanged: (layouts: ({ id: number } & LayoutEvent)[]) => void
  var __openURL: (url: string) => void
  var __fireTimer: (timerId: number) => void
  var __colorSchemeChanged: (colorScheme: ColorScheme) => void
  var __windowSizeChanged: (windowSize: WindowSize) => void
  var __safeAreaInsetsChanged: (insets: EdgeInsets) => void
  var __asyncFunctionFinished: (
    callId: number,
    value: unknown,
    errorMessage: string | null,
    errorCode: string | null,
  ) => void
  var __nativeEvent: (eventName: string, payload: unknown) => void
  var __animationFinished: (animationId: number, finished: boolean) => void
  var __networkEvent: <Name extends keyof NetworkEventPayloads>(
    requestId: number,
    eventName: Name,
    payload: NetworkEventPayloads[Name],
  ) => void
  /** From the runtime (not __native): an object whose garbage collection releases the blob's bytes. */
  var __blobCollector: ((blobId: string) => object) | undefined

  var console: ReturnType<typeof createConsole>
  /** Development builds: from the runtime, a console call for Chrome DevTools. */
  var __nativueDebuggerConsole: ((type: string, ...values: unknown[]) => void) | undefined
  /** Development: the hot client's, sending what the console prints to the dev server. */
  var __nativueOnLog: ((level: LogLevel, text: string) => void) | undefined
  /** Development: what the dev server's commands (`nativue tree`, `press`, `navigate`) call. */
  var __nativueDevTools: Record<string, (...args: never[]) => unknown> | undefined

  function setTimeout<Args extends unknown[]>(
    callback: (...args: Args) => void,
    delay?: number,
    ...args: Args
  ): number
  function clearTimeout(timerId: number | undefined | null): void
  function setInterval<Args extends unknown[]>(
    callback: (...args: Args) => void,
    delay?: number,
    ...args: Args
  ): number
  function clearInterval(timerId: number | undefined | null): void
}

export {}
