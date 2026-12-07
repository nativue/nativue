// fetch, Headers, Request and Response. Headers and Request are whatwg-fetch's (the browser polyfill);
// fetch and its Response are this file's: it resolves once the headers are in, and the body stays native
// (a Blob) unless `response.body` is read, which then streams it chunk by chunk. ./networking goes first:
// it puts what whatwg-fetch looks for on globalThis.
import './networking'
import 'whatwg-fetch'
import { Blob } from './blob'
import { namedError } from './events'
import { ReadableStream, type ReadableStreamDefaultController } from './streams'
import type { NetworkEventPayloads } from './types'
import { URLSearchParams } from './url'
import { forgetRequest, nativeBody, startRequest, type NetworkListener } from './xhr'

type HeadersInit = Headers | Record<string, string> | [string, string][]
type BodyInit = import('./xhr').XMLHttpRequestBody

interface RequestInit {
  method?: string
  headers?: HeadersInit
  body?: BodyInit
  signal?: AbortSignal | null
  /** 'same-origin' (the default) and 'include' send cookies; 'omit' doesn't. */
  credentials?: 'include' | 'same-origin' | 'omit'
}

interface ResponseInit {
  status?: number
  statusText?: string
  headers?: HeadersInit
  url?: string
}

interface Body {
  readonly bodyUsed: boolean
  text(): Promise<string>
  // `any` like the DOM's: type it at the call site.
  json(): Promise<any>
  blob(): Promise<Blob>
  arrayBuffer(): Promise<ArrayBuffer>
  formData(): Promise<FormData>
}

declare global {
  interface Headers {
    append(name: string, value: string): void
    delete(name: string): void
    get(name: string): string | null
    has(name: string): boolean
    set(name: string, value: string): void
    forEach(callback: (value: string, name: string, headers: Headers) => void): void
    keys(): IterableIterator<string>
    values(): IterableIterator<string>
    entries(): IterableIterator<[string, string]>
    [Symbol.iterator](): IterableIterator<[string, string]>
  }
  var Headers: { new (init?: HeadersInit): Headers; prototype: Headers }

  interface Request extends Body {
    readonly url: string
    readonly method: string
    readonly headers: Headers
    readonly credentials: 'include' | 'same-origin' | 'omit'
    readonly signal: AbortSignal
    clone(): Request
  }
  var Request: { new (input: string | Request, init?: RequestInit): Request; prototype: Request }

  interface Response extends Body {
    /** The bytes as they arrive: read it, or text(), json()... once. */
    readonly body: ReadableStream<Uint8Array> | null
    readonly status: number
    readonly statusText: string
    readonly ok: boolean
    readonly headers: Headers
    readonly url: string
    clone(): Response
  }
  var Response: {
    new (body?: BodyInit, init?: ResponseInit): Response
    prototype: Response
    error(): Response
    redirect(url: string, status?: number): Response
  }

  function fetch(
    input: string | { toString(): string } | Request,
    init?: RequestInit,
  ): Promise<Response>

  var XMLHttpRequest: typeof import('./xhr').XMLHttpRequest
  type XMLHttpRequest = import('./xhr').XMLHttpRequest
  var FormData: typeof import('./xhr').FormData
  type FormData = import('./xhr').FormData
  var Blob: typeof import('./blob').Blob
  type Blob = import('./blob').Blob
  var File: typeof import('./blob').File
  type File = import('./blob').File
  var FileReader: typeof import('./blob').FileReader
  type FileReader = import('./blob').FileReader
  var AbortController: typeof import('./events').AbortController
  type AbortController = import('./events').AbortController
  var AbortSignal: typeof import('./events').AbortSignal
  type AbortSignal = import('./events').AbortSignal
  var Event: typeof import('./events').Event
  type Event = import('./events').Event
  var EventTarget: typeof import('./events').EventTarget
  type EventTarget = import('./events').EventTarget
  var ProgressEvent: typeof import('./events').ProgressEvent
  type ProgressEvent = import('./events').ProgressEvent
  var URL: typeof import('./url').URL
  type URL = import('./url').URL
  var URLSearchParams: typeof import('./url').URLSearchParams
  type URLSearchParams = import('./url').URLSearchParams
  var ReadableStream: typeof import('./streams').ReadableStream
  type ReadableStream<Chunk = Uint8Array> = import('./streams').ReadableStream<Chunk>
  var ReadableStreamDefaultReader: typeof import('./streams').ReadableStreamDefaultReader
  type ReadableStreamDefaultReader<Chunk> = import('./streams').ReadableStreamDefaultReader<Chunk>
  type RequestInit = import('./fetch').RequestInit

  // Hermes's own, UTF-8: decode a streamed body with { stream: true }, so a character split across
  // chunks comes out whole.
  interface TextDecoder {
    readonly encoding: string
    decode(input?: ArrayBuffer | ArrayBufferView, options?: { stream?: boolean }): string
  }
  var TextDecoder: {
    new (label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean }): TextDecoder
    prototype: TextDecoder
  }
  interface TextEncoder {
    readonly encoding: string
    encode(input?: string): Uint8Array
  }
  var TextEncoder: { new (): TextEncoder; prototype: TextEncoder }
}

export type { RequestInit }

/** Where a response's bytes come from: the request native runs, or one side of a clone's tee(). */
interface BodySource {
  /** The same stream every time. */
  stream(): ReadableStream<Uint8Array>
  blob(type: string): Promise<Blob>
}

interface NativeFetchCallbacks {
  onResponse(response: Response): void
  onNetworkError(error: unknown): void
  /** It ended, failed or was aborted: nothing more comes. */
  onSettled(): void
}

/**
 * A fetch's request, as native reports it. The body stays native (a Blob, at the end) until it's streamed:
 * then each chunk comes to JS as it arrives, the ones native already has first.
 */
class NativeFetch implements NetworkListener, BodySource {
  private readonly requestId: number
  // Held until the request ends, so a Blob being uploaded isn't collected (and released) meanwhile.
  private sentBody: unknown
  private wholeBody: Blob | null = null
  private failure: unknown = null
  private ended = false
  private responded = false
  private readonly endWaiters: (() => void)[] = []
  private bodyStream: ReadableStream<Uint8Array> | null = null
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null
  private streamClosed = false
  private arrivalWaiter: (() => void) | null = null

  constructor(
    request: Request & { _bodyInit?: unknown },
    private readonly callbacks: NativeFetchCallbacks,
  ) {
    const headers: Record<string, string> = {}

    request.headers.forEach((value, name) => (headers[name] = value))
    this.sentBody = request._bodyInit
    this.requestId = startRequest(this, {
      method: request.method.toUpperCase(),
      url: request.url,
      headers,
      body: nativeBody(request._bodyInit as BodyInit),
      responseType: 'blob',
      incrementalUpdates: false,
      timeout: 0,
      withCredentials: request.credentials !== 'omit',
    })
  }

  handleNetworkEvent<Name extends keyof NetworkEventPayloads>(
    eventName: Name,
    payload: NetworkEventPayloads[Name],
  ): void {
    const event = payload as NetworkEventPayloads[keyof NetworkEventPayloads]

    if (eventName === 'response') {
      const { status, headers, url } = event as NetworkEventPayloads['response']

      this.responded = true
      this.callbacks.onResponse(new FetchResponse(this, { status, headers, url }))
    } else if (eventName === 'data') {
      this.receiveWholeBody(Blob.fromNative((event as NetworkEventPayloads['data']).data as never))
    } else if (eventName === 'chunk') {
      this.enqueue((event as NetworkEventPayloads['chunk']).data)
    } else if (eventName === 'complete') {
      const { error } = event as NetworkEventPayloads['complete']

      // The message whatwg-fetch has always given, which code may check.
      if (error) this.fail(new TypeError('Network request failed', { cause: error }))
      else this.end()
    }
  }

  /** Before the response: fetch rejects; after it, the body does. */
  abort(reason: unknown): void {
    forgetRequest(this.requestId, { abort: true })
    this.fail(reason)
  }

  stream(): ReadableStream<Uint8Array> {
    this.bodyStream ??= this.createStream()

    return this.bodyStream
  }

  async blob(): Promise<Blob> {
    await this.untilEnded()
    if (this.failure !== null) throw this.failure

    return this.wholeBody ?? new Blob()
  }

  private createStream(): ReadableStream<Uint8Array> {
    let isFirstPull = true

    return new ReadableStream<Uint8Array>({
      // Chunks arrive on their own: a pull waits for the next one, the first pull asks for them.
      pull: (controller) => {
        if (!isFirstPull) return this.nextArrival()

        isFirstPull = false
        if (this.ended) return this.readEnded(controller)

        this.controller = controller
        globalThis.__native.streamResponse(this.requestId)

        return this.nextArrival()
      },
      cancel: () => {
        this.streamClosed = true
        forgetRequest(this.requestId, { abort: true })
        this.settle()
      },
    })
  }

  private readEnded(controller: ReadableStreamDefaultController<Uint8Array>) {
    if (this.failure !== null) return controller.error(this.failure)
    if (this.wholeBody && this.wholeBody.size > 0) controller.enqueue(this.wholeBody.readBytes())
    controller.close()
  }

  // Streaming was asked for after native had sent the whole body: it goes as one chunk.
  private receiveWholeBody(blob: Blob) {
    this.wholeBody = blob
    if (this.controller && blob.size > 0) this.enqueue(blob.readBytes())
  }

  // Late chunks, after a cancel or an abort, are dropped.
  private enqueue(bytes: Uint8Array) {
    if (this.streamClosed || !this.controller) return

    this.controller.enqueue(bytes)
    this.arrived()
  }

  private end() {
    forgetRequest(this.requestId, { abort: false })
    if (this.controller && !this.streamClosed) {
      this.streamClosed = true
      this.controller.close()
    }
    this.settle()
  }

  private fail(error: unknown) {
    if (this.ended) return

    this.failure = error
    if (!this.responded) this.callbacks.onNetworkError(error)
    if (this.controller && !this.streamClosed) {
      this.streamClosed = true
      this.controller.error(error)
    }
    this.settle()
  }

  private settle() {
    if (this.ended) return

    this.ended = true
    this.sentBody = null
    this.arrived()
    this.endWaiters.splice(0).forEach((resolve) => resolve())
    this.callbacks.onSettled()
  }

  private nextArrival(): Promise<void> {
    return new Promise((resolve) => (this.arrivalWaiter = resolve))
  }

  private arrived() {
    const waiter = this.arrivalWaiter

    this.arrivalWaiter = null
    waiter?.()
  }

  private untilEnded(): Promise<void> {
    return this.ended ? Promise.resolve() : new Promise((resolve) => this.endWaiters.push(resolve))
  }
}

async function readAll(stream: ReadableStream<Uint8Array>, type: string): Promise<Blob> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []

  for (let result = await reader.read(); !result.done; result = await reader.read()) {
    chunks.push(result.value)
  }

  return new Blob(chunks, { type })
}

/** One side of a clone: the bytes the tee gives it. */
class StreamSource implements BodySource {
  constructor(private readonly source: ReadableStream<Uint8Array>) {}

  stream(): ReadableStream<Uint8Array> {
    return this.source
  }

  blob(type: string): Promise<Blob> {
    return readAll(this.source, type)
  }
}

interface FetchResponseInit {
  status: number
  headers: Record<string, string>
  url: string
}

const BaseResponse = globalThis.Response as unknown as new (
  body: null,
  init: { status: number; headers: Record<string, string>; url: string },
) => Response

function usedBodyError(method: string): TypeError {
  return new TypeError(`Failed to execute '${method}' on 'Response': body is already used`)
}

/**
 * The body is read once: through `body`, or with text(), json()... A body read without `body` stays native
 * until then; `body` then is a stream that errors.
 */
class FetchResponse extends BaseResponse {
  private source: BodySource
  private stream: ReadableStream<Uint8Array> | null = null
  private used = false

  constructor(source: BodySource, init: FetchResponseInit) {
    super(null, init)
    this.source = source
  }

  // Getting it doesn't use the body: reading it does.
  get body(): ReadableStream<Uint8Array> {
    this.stream ??= this.used ? this.erroredStream() : this.markedUsedOnRead(this.source.stream())

    return this.stream
  }

  get bodyUsed(): boolean {
    return this.used
  }

  // whatwg-fetch's Response constructor assigns it.
  set bodyUsed(used: boolean) {
    this.used ||= used
  }

  async blob(): Promise<Blob> {
    const type = this.headers.get('content-type') ?? ''

    if (this.used || this.stream?.locked) throw usedBodyError('blob')
    if (this.stream) return readAll(this.stream, type)

    this.used = true

    return this.source.blob(type)
  }

  async text(): Promise<string> {
    return (await this.blob()).text()
  }

  async json(): Promise<any> {
    return JSON.parse(await this.text())
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    return (await this.blob()).arrayBuffer()
  }

  // As browsers do for a urlencoded body; multipart bodies aren't parsed.
  async formData(): Promise<FormData> {
    const formData = new FormData()

    new URLSearchParams(await this.text()).forEach((value, name) => formData.append(name, value))

    return formData
  }

  // Both sides read the source's stream through a tee: a `body` taken before is left locked.
  clone(): Response {
    if (this.used || this.stream?.locked) throw usedBodyError('clone')

    const [own, other] = this.source.stream().tee()
    const { status, url } = this
    const headers: Record<string, string> = {}

    this.headers.forEach((value, name) => (headers[name] = value))
    this.source = new StreamSource(own)
    this.stream = null

    return new FetchResponse(new StreamSource(other), { status, headers, url })
  }

  private erroredStream(): ReadableStream<Uint8Array> {
    return new ReadableStream<Uint8Array>({
      start: (controller) => controller.error(usedBodyError('body')),
    })
  }

  private markedUsedOnRead(source: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
    let reader: ReturnType<typeof source.getReader> | null = null

    return new ReadableStream<Uint8Array>({
      // The reader first: a stream a clone's tee has locked fails without using this response's body.
      pull: async (controller) => {
        reader ??= source.getReader()
        this.used = true

        const result = await reader.read()

        if (result.done) controller.close()
        else controller.enqueue(result.value)
      },
      cancel: (reason) => {
        reader ??= source.getReader()
        this.used = true

        return reader.cancel(reason)
      },
    })
  }
}

// An AbortError whatever the reason (AbortSignal.timeout's too), as fetch has always rejected.
function abortError(): Error {
  return namedError('AbortError', 'Aborted')
}

function fetch(
  input: string | { toString(): string } | Request,
  init?: RequestInit,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = new Request(input as string, init) as Request & { _bodyInit?: unknown }
    const { signal } = request

    if (signal?.aborted) return reject(abortError())

    const onAbort = () => nativeFetch.abort(abortError())
    const nativeFetch = new NativeFetch(request, {
      onResponse: resolve,
      onNetworkError: reject,
      onSettled: () => signal?.removeEventListener('abort', onAbort),
    })

    signal?.addEventListener('abort', onAbort)
  })
}

globalThis.fetch = fetch as typeof globalThis.fetch
