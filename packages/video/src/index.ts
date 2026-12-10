import {
  addNativeListener,
  defineComponent,
  h,
  onScopeDispose,
  requireNativeFunction,
  shallowReactive,
  type PropType,
} from '@nativue/core'

/** An http(s) URL, or a file on the device (file://, as @nativue/file-system and the image picker give). */
export type VideoSource = string | { uri: string; headers?: Record<string, string> }

/**
 * 'idle': nothing loaded yet. 'loading': opening the source, or buffering. 'readyToPlay': it plays
 * (or would, paused). 'error': the source can't play; `error` says why.
 */
export type VideoPlayerStatus = 'idle' | 'loading' | 'readyToPlay' | 'error'

export interface VideoPlayerEvents {
  playingChange: { playing: boolean }
  statusChange: { status: VideoPlayerStatus; error: string | null }
  /** Every `timeUpdateEventInterval` seconds while it plays. */
  timeUpdate: { currentTime: number }
  /** Reached the end; with `loop`, each time it starts over. */
  playToEnd: Record<string, never>
}

type NativeEvent = { playerId: number } & (
  | ({ type: 'playingChange' } & VideoPlayerEvents['playingChange'])
  | ({ type: 'statusChange'; duration: number } & VideoPlayerEvents['statusChange'])
  | ({ type: 'timeUpdate' } & VideoPlayerEvents['timeUpdate'])
  | { type: 'playToEnd' }
)

const nativeCreate =
  requireNativeFunction<(playerId: number, source: NativeSource | null) => void>('video.create')
const nativeReplace =
  requireNativeFunction<(playerId: number, source: NativeSource | null) => void>('video.replace')
const nativeRelease = requireNativeFunction<(playerId: number) => void>('video.release')
const nativeReleaseAll = requireNativeFunction<() => void>('video.releaseAll')
const nativePlay = requireNativeFunction<(playerId: number) => void>('video.play')
const nativePause = requireNativeFunction<(playerId: number) => void>('video.pause')
const nativeSeek = requireNativeFunction<(playerId: number, seconds: number) => void>('video.seek')
const nativeSet =
  requireNativeFunction<(playerId: number, option: string, value: unknown) => void>('video.set')

type NativeSource = { uri: string; headers: Record<string, string> | null }

const playersById = new Map<number, VideoPlayer>()
let lastPlayerId = 0

// A reload's new JavaScript has no players yet: those of the one before were never released.
nativeReleaseAll()

addNativeListener<NativeEvent>('video.event', (event) =>
  playersById.get(event.playerId)?.receive(event),
)

function nativeSource(source: VideoSource | null): NativeSource | null {
  if (source === null) return null
  if (typeof source === 'string') return { uri: source, headers: null }

  return { uri: source.uri, headers: source.headers ?? null }
}

/**
 * A video player: what <VideoView> shows. Its state (`playing`, `status`, `currentTime`, `duration`)
 * is reactive; the options (`loop`, `muted`...) are read and set like properties. It plays without a
 * view too, for sound only.
 */
export class VideoPlayer {
  /** Native's handle; <VideoView :player> passes it on. */
  readonly id = ++lastPlayerId

  private readonly state = shallowReactive({
    playing: false,
    status: 'idle' as VideoPlayerStatus,
    error: null as string | null,
    currentTime: 0,
    duration: 0,
    loop: false,
    muted: false,
    volume: 1,
    playbackRate: 1,
    timeUpdateEventInterval: 1,
  })

  private readonly listeners = new Map<keyof VideoPlayerEvents, Set<(payload: never) => void>>()
  private isReleased = false

  constructor(source: VideoSource | null = null) {
    playersById.set(this.id, this)
    nativeCreate(this.id, nativeSource(source))
  }

  get playing(): boolean {
    return this.state.playing
  }

  get status(): VideoPlayerStatus {
    return this.state.status
  }

  /** Why it can't play, while `status` is 'error'. */
  get error(): string | null {
    return this.state.error
  }

  /** In seconds; 0 until the source is ready. */
  get duration(): number {
    return this.state.duration
  }

  /** In seconds, updated every `timeUpdateEventInterval`; setting it seeks there. */
  get currentTime(): number {
    return this.state.currentTime
  }

  set currentTime(seconds: number) {
    this.state.currentTime = seconds
    nativeSeek(this.id, seconds)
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

  play(): void {
    nativePlay(this.id)
  }

  pause(): void {
    nativePause(this.id)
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
  replace(source: VideoSource | null): void {
    Object.assign(this.state, { currentTime: 0, duration: 0 })
    nativeReplace(this.id, nativeSource(source))
  }

  /** Listens to an event; the returned function stops listening. */
  addListener<Event extends keyof VideoPlayerEvents>(
    event: Event,
    listener: (payload: VideoPlayerEvents[Event]) => void,
  ): () => void {
    const listeners = this.listeners.get(event) ?? new Set()

    this.listeners.set(event, listeners)
    listeners.add(listener as (payload: never) => void)

    return () => listeners.delete(listener as (payload: never) => void)
  }

  /** Stops it and frees it; useVideoPlayer's does this when its component unmounts. */
  release(): void {
    if (this.isReleased) return

    this.isReleased = true
    playersById.delete(this.id)
    nativeRelease(this.id)
  }

  /** @internal A native event for this player. */
  receive(event: NativeEvent): void {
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
    nativeSet(this.id, option, value)
  }

  private emit<Event extends keyof VideoPlayerEvents>(
    event: Event,
    payload: VideoPlayerEvents[Event],
  ) {
    this.listeners.get(event)?.forEach((listener) => listener(payload as never))
  }
}

/** A player that lives as long as the component, or the effect scope, that made it. */
export function useVideoPlayer(
  source: VideoSource | null,
  setup?: (player: VideoPlayer) => void,
): VideoPlayer {
  const player = new VideoPlayer(source)

  setup?.(player)
  onScopeDispose(() => player.release())

  return player
}

/** A player you release yourself, when it outlives a component. */
export function createVideoPlayer(source: VideoSource | null = null): VideoPlayer {
  return new VideoPlayer(source)
}

export const VideoView = defineComponent({
  name: 'VideoView',
  props: {
    player: { type: Object as PropType<VideoPlayer>, required: true },
    /** The system's controls: play, the timeline, fullscreen. */
    nativeControls: { type: Boolean, default: true },
    /** 'contain' shows it whole, 'cover' fills the view, cropping it, 'fill' stretches it. */
    contentFit: { type: String as PropType<'contain' | 'cover' | 'fill'>, default: 'contain' },
    /**
     * Keeps it playing in a corner over other apps: iOS's controls have a button for it; on Android it
     * goes there when the user leaves the app while it plays. Needs pictureInPicture in the plugin.
     */
    allowsPictureInPicture: Boolean,
  },
  emits: {
    fullscreenEnter: () => true,
    fullscreenExit: () => true,
  },
  setup(props, { emit }) {
    const eventForwarders = {
      onFullscreenenter: () => emit('fullscreenEnter'),

      onFullscreenexit: () => emit('fullscreenExit'),
    }

    return () =>
      h('VideoView', {
        ...eventForwarders,
        playerId: props.player.id,
        nativeControls: props.nativeControls,
        contentFit: props.contentFit,
        allowsPictureInPicture: props.allowsPictureInPicture,
      })
  },
})
