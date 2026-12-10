import {
  addNativeListener,
  NativeError,
  onScopeDispose,
  Platform,
  requireNativeFunction,
  shallowReactive,
  type PermissionResponse,
} from '@nativue/core'

/**
 * An http(s) URL, a file on the device (file://, as recordings and @nativue/file-system give), or a
 * sound imported into the app's code (`import ding from './ding.mp3'`).
 */
export type AudioSource = string | { uri: string; headers?: Record<string, string> }

/**
 * 'idle': nothing loaded yet. 'loading': opening the source, or buffering. 'readyToPlay': it plays
 * (or would, paused). 'error': the source can't play; `error` says why.
 */
export type AudioPlayerStatus = 'idle' | 'loading' | 'readyToPlay' | 'error'

export interface AudioPlayerEvents {
  playingChange: { playing: boolean }
  statusChange: { status: AudioPlayerStatus; error: string | null }
  /** Every `timeUpdateEventInterval` seconds while it plays. */
  timeUpdate: { currentTime: number }
  /** Reached the end; with `loop`, each time it starts over. */
  playToEnd: Record<string, never>
}

export interface AudioMode {
  /** iOS: plays with the ring/silent switch on silent. true by default. */
  playsInSilentMode?: boolean
  /** 'doNotMix' (the default) stops other apps' sound, such as music; 'mixWithOthers' plays over it. */
  interruptionMode?: 'doNotMix' | 'mixWithOthers'
  /**
   * Keeps playing (and, on iOS, recording) with the app in the background; false (the default) pauses
   * them. iOS also needs `audio({ background: true })` in nativue.config.ts.
   */
  playsInBackground?: boolean
}

type PlayerEvent = { playerId: number } & (
  | ({ type: 'playingChange' } & AudioPlayerEvents['playingChange'])
  | ({ type: 'statusChange'; duration: number } & AudioPlayerEvents['statusChange'])
  | ({ type: 'timeUpdate' } & AudioPlayerEvents['timeUpdate'])
  | { type: 'playToEnd' }
)

type RecorderEvent = { recorderId: number; isRecording: boolean; currentTime: number }

type NativeSource = { uri: string; headers: Record<string, string> | null }

const native = {
  createPlayer:
    requireNativeFunction<(playerId: number, source: NativeSource | null) => void>(
      'audio.createPlayer',
    ),
  replace:
    requireNativeFunction<(playerId: number, source: NativeSource | null) => void>('audio.replace'),
  releasePlayer: requireNativeFunction<(playerId: number) => void>('audio.releasePlayer'),
  play: requireNativeFunction<(playerId: number) => void>('audio.play'),
  pause: requireNativeFunction<(playerId: number) => void>('audio.pause'),
  seek: requireNativeFunction<(playerId: number, seconds: number) => void>('audio.seek'),
  set: requireNativeFunction<(playerId: number, option: string, value: unknown) => void>(
    'audio.set',
  ),
  record: requireNativeFunction<(recorderId: number) => Promise<void>>('audio.record'),
  pauseRecording: requireNativeFunction<(recorderId: number) => void>('audio.pauseRecording'),
  stopRecording:
    requireNativeFunction<(recorderId: number) => Promise<string | null>>('audio.stopRecording'),
  releaseRecorder: requireNativeFunction<(recorderId: number) => void>('audio.releaseRecorder'),
  setMode:
    requireNativeFunction<(playsInSilentMode: boolean, mixWithOthers: boolean) => void>(
      'audio.setMode',
    ),
  getRecordingPermission: requireNativeFunction<() => Promise<PermissionResponse>>(
    'audio.getRecordingPermission',
  ),
  requestRecordingPermission: requireNativeFunction<() => Promise<PermissionResponse>>(
    'audio.requestRecordingPermission',
  ),
}

const playersById = new Map<number, AudioPlayer>()
const recordersById = new Map<number, AudioRecorder>()
let lastPlayerId = 0
let lastRecorderId = 0
let playsInBackground = false

// A reload's new JavaScript has no players or recorders yet: those of the one before were never released.
requireNativeFunction<() => void>('audio.releaseAll')()

addNativeListener<PlayerEvent>('audio.playerEvent', (event) =>
  playersById.get(event.playerId)?.receive(event),
)

addNativeListener<RecorderEvent>('audio.recorderEvent', (event) =>
  recordersById.get(event.recorderId)?.receive(event),
)

addNativeListener('app.state', (state) => {
  if (state !== 'background') return
  if (!playsInBackground) playersById.forEach((player) => player.pause())
  // Android records silence in the background, without a foreground service.
  if (!playsInBackground || Platform.OS === 'android') {
    recordersById.forEach((recorder) => recorder.isRecording && recorder.pause())
  }
})

function nativeSource(source: AudioSource | null): NativeSource | null {
  if (source === null) return null
  if (typeof source === 'string') return { uri: source, headers: null }

  return { uri: source.uri, headers: source.headers ?? null }
}

/** How this app's sound goes with the device's silent switch, other apps' sound and the background. */
export function setAudioMode(mode: AudioMode): void {
  playsInBackground = mode.playsInBackground ?? false
  native.setMode(mode.playsInSilentMode ?? true, mode.interruptionMode === 'mixWithOthers')
}

/** The microphone's, for recording; with usePermission(getRecordingPermission, requestRecordingPermission). */
export const getRecordingPermission = native.getRecordingPermission

export const requestRecordingPermission = native.requestRecordingPermission

/**
 * A sound player. Its state (`playing`, `status`, `currentTime`, `duration`) is reactive; the options
 * (`loop`, `muted`...) are read and set like properties.
 */
export class AudioPlayer {
  readonly id = ++lastPlayerId

  private readonly state = shallowReactive({
    playing: false,
    status: 'idle' as AudioPlayerStatus,
    error: null as string | null,
    currentTime: 0,
    duration: 0,
    loop: false,
    muted: false,
    volume: 1,
    playbackRate: 1,
    timeUpdateEventInterval: 1,
  })

  private readonly listeners = new Map<keyof AudioPlayerEvents, Set<(payload: never) => void>>()
  private isReleased = false

  constructor(source: AudioSource | null = null) {
    playersById.set(this.id, this)
    native.createPlayer(this.id, nativeSource(source))
  }

  get playing(): boolean {
    return this.state.playing
  }

  get status(): AudioPlayerStatus {
    return this.state.status
  }

  /** Why it can't play, while `status` is 'error'. */
  get error(): string | null {
    return this.state.error
  }

  /** In seconds; 0 until the source is ready, and for a live stream. */
  get duration(): number {
    return this.state.duration
  }

  /** In seconds, updated every `timeUpdateEventInterval`; setting it seeks there. */
  get currentTime(): number {
    return this.state.currentTime
  }

  set currentTime(seconds: number) {
    this.state.currentTime = seconds
    native.seek(this.id, seconds)
  }

  get loop(): boolean {
    return this.state.loop
  }

  set loop(loop: boolean) {
    this.setOption('loop', loop)
  }

  get muted(): boolean {
    return this.state.muted
  }

  set muted(muted: boolean) {
    this.setOption('muted', muted)
  }

  /** From 0 to 1, within the device's volume. */
  get volume(): number {
    return this.state.volume
  }

  set volume(volume: number) {
    this.setOption('volume', Math.min(Math.max(volume, 0), 1))
  }

  /** 1 is normal speed; 2 twice as fast. Above 0. */
  get playbackRate(): number {
    return this.state.playbackRate
  }

  set playbackRate(rate: number) {
    if (!(rate > 0 && Number.isFinite(rate))) return

    this.setOption('playbackRate', rate)
  }

  /** Seconds between `currentTime` updates while it plays; 0 stops them. */
  get timeUpdateEventInterval(): number {
    return this.state.timeUpdateEventInterval
  }

  set timeUpdateEventInterval(seconds: number) {
    this.setOption('timeUpdateEventInterval', Math.max(seconds, 0))
  }

  /** From where it is; from the start again once it reached the end. */
  play(): void {
    native.play(this.id)
  }

  pause(): void {
    native.pause(this.id)
  }

  /** From the start. */
  replay(): void {
    this.currentTime = 0
    this.play()
  }

  /** Forward, or back with a negative number of seconds. */
  seekBy(seconds: number): void {
    const time = Math.max(this.state.currentTime + seconds, 0)

    // duration is 0 for a live stream, and until the source is ready.
    this.currentTime = this.state.duration > 0 ? Math.min(time, this.state.duration) : time
  }

  /** Another source, in place of this one; it plays if this one was playing. */
  replace(source: AudioSource | null): void {
    Object.assign(this.state, { currentTime: 0, duration: 0 })
    native.replace(this.id, nativeSource(source))
  }

  /** Listens to an event; the returned function stops listening. */
  addListener<Event extends keyof AudioPlayerEvents>(
    event: Event,
    listener: (payload: AudioPlayerEvents[Event]) => void,
  ): () => void {
    const listeners = this.listeners.get(event) ?? new Set()

    this.listeners.set(event, listeners)
    listeners.add(listener as (payload: never) => void)

    return () => listeners.delete(listener as (payload: never) => void)
  }

  /** Stops it and frees it; useAudioPlayer's does this when its component unmounts. */
  release(): void {
    if (this.isReleased) return

    this.isReleased = true
    playersById.delete(this.id)
    native.releasePlayer(this.id)
  }

  /** @internal A native event for this player. */
  receive(event: PlayerEvent): void {
    switch (event.type) {
      case 'playingChange':
        this.state.playing = event.playing
        this.emit('playingChange', { playing: event.playing })
        break
      case 'statusChange':
        Object.assign(this.state, { status: event.status, error: event.error })
        if (event.duration > 0) this.state.duration = event.duration
        this.emit('statusChange', { status: event.status, error: event.error })
        break
      case 'timeUpdate':
        this.state.currentTime = event.currentTime
        this.emit('timeUpdate', { currentTime: event.currentTime })
        break
      case 'playToEnd':
        this.emit('playToEnd', {})
        break
    }
  }

  private setOption<
    Option extends 'loop' | 'muted' | 'volume' | 'playbackRate' | 'timeUpdateEventInterval',
  >(option: Option, value: (typeof this.state)[Option]) {
    this.state[option] = value
    native.set(this.id, option, value)
  }

  private emit<Event extends keyof AudioPlayerEvents>(
    event: Event,
    payload: AudioPlayerEvents[Event],
  ) {
    this.listeners.get(event)?.forEach((listener) => listener(payload as never))
  }
}

/**
 * Records the microphone into an AAC .m4a file. Its state (`isRecording`, `currentTime`, `uri`) is
 * reactive.
 */
export class AudioRecorder {
  readonly id = ++lastRecorderId

  private readonly state = shallowReactive({
    isRecording: false,
    currentTime: 0,
    uri: null as string | null,
  })

  private isReleased = false
  /** Counts record() and stop() calls: a stop() while record() asks for the permission cancels it. */
  private lastRequest = 0

  constructor() {
    recordersById.set(this.id, this)
  }

  get isRecording(): boolean {
    return this.state.isRecording
  }

  /** Seconds recorded so far, updated every half second while it records. */
  get currentTime(): number {
    return this.state.currentTime
  }

  /** The last recording's file (file://), once stopped. */
  get uri(): string | null {
    return this.state.uri
  }

  /**
   * Starts a new recording, or resumes a paused one. Asks for the microphone permission first, if it
   * wasn't asked yet; rejects with ERR_PERMISSION_DENIED without it.
   */
  async record(): Promise<void> {
    const request = ++this.lastRequest
    const permission = await requestRecordingPermission()

    if (!permission.granted) {
      throw new NativeError('The microphone permission was refused', 'ERR_PERMISSION_DENIED')
    }
    if (this.isReleased || request !== this.lastRequest) return

    await native.record(this.id)
  }

  /** Until record() again, in the same file. */
  pause(): void {
    native.pauseRecording(this.id)
  }

  /** Finishes the recording: its file, also in `uri`; null if nothing was recorded. */
  async stop(): Promise<string | null> {
    this.lastRequest++
    const uri = await native.stopRecording(this.id)

    if (uri) this.state.uri = uri

    return uri
  }

  /** Stops it and frees it, keeping the files; useAudioRecorder's does this when its component unmounts. */
  release(): void {
    if (this.isReleased) return

    this.isReleased = true
    recordersById.delete(this.id)
    native.releaseRecorder(this.id)
  }

  /** @internal A native event for this recorder. */
  receive(event: RecorderEvent): void {
    Object.assign(this.state, { isRecording: event.isRecording, currentTime: event.currentTime })
  }
}

/** A player that lives as long as the component, or the effect scope, that made it. */
export function useAudioPlayer(
  source: AudioSource | null,
  setup?: (player: AudioPlayer) => void,
): AudioPlayer {
  const player = new AudioPlayer(source)

  setup?.(player)
  onScopeDispose(() => player.release())

  return player
}

/** A player you release yourself, when it outlives a component. */
export function createAudioPlayer(source: AudioSource | null = null): AudioPlayer {
  return new AudioPlayer(source)
}

/** A recorder that lives as long as the component, or the effect scope, that made it. */
export function useAudioRecorder(): AudioRecorder {
  const recorder = new AudioRecorder()

  onScopeDispose(() => recorder.release())

  return recorder
}
