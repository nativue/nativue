// Types shared by the framework and apps: styles, native events and the bridge to the native side.
import type { AnimatedNode } from './animated'
import type { LogLevel } from './console'

type Dimension = number | 'auto' | `${number}%`
type Edge = '' | 'Top' | 'Right' | 'Bottom' | 'Left' | 'Horizontal' | 'Vertical' | 'Start' | 'End'
type ColorValue = string

export type TransformStep =
  | { translateX: number | AnimatedNode }
  | { translateY: number | AnimatedNode }
  | { scale: number | AnimatedNode }
  | { scaleX: number | AnimatedNode }
  | { scaleY: number | AnimatedNode }
  | { rotate: string | number | AnimatedNode } // '45deg', or radians

// Yoga's flexbox (column by default), plus the visual and text properties.
export type Style = {
  [property in `margin${Edge}` | `padding${Edge}`]?: Dimension
} & {
  display?: 'flex' | 'none'
  position?: 'relative' | 'absolute' | 'static'
  top?: Dimension
  right?: Dimension
  bottom?: Dimension
  left?: Dimension
  width?: Dimension
  height?: Dimension
  minWidth?: Dimension
  minHeight?: Dimension
  maxWidth?: Dimension
  maxHeight?: Dimension
  aspectRatio?: number
  flex?: number
  flexGrow?: number
  flexShrink?: number
  flexBasis?: Dimension
  flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse'
  flexWrap?: 'wrap' | 'nowrap' | 'wrap-reverse'
  justifyContent?:
    'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around' | 'space-evenly'
  alignItems?: 'flex-start' | 'flex-end' | 'center' | 'stretch' | 'baseline'
  alignSelf?: 'auto' | 'flex-start' | 'flex-end' | 'center' | 'stretch' | 'baseline'
  alignContent?: 'flex-start' | 'flex-end' | 'center' | 'stretch' | 'space-between' | 'space-around'
  gap?: number
  rowGap?: number
  columnGap?: number
  overflow?: 'visible' | 'hidden' | 'scroll'

  backgroundColor?: ColorValue
  /**
   * CSS gradients over backgroundColor, the first on top: 'linear-gradient(135deg, #4af2ae, #10b39b)',
   * 'radial-gradient(circle at top, white, transparent 70%)'. On iOS, on a View: not on a Text or Image.
   */
  backgroundImage?: string
  borderColor?: ColorValue
  borderWidth?: number
  borderRadius?: number
  /** One corner's radius, over borderRadius. On iOS, the rounded corners share the largest radius. */
  borderTopLeftRadius?: number
  borderTopRightRadius?: number
  borderBottomLeftRadius?: number
  borderBottomRightRadius?: number
  opacity?: number | AnimatedNode
  transform?: TransformStep[]
  shadowColor?: ColorValue
  shadowOpacity?: number
  shadowRadius?: number
  shadowOffset?: { width: number; height: number }

  color?: ColorValue
  fontSize?: number
  fontWeight?:
    'normal' | 'bold' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900'
  textAlign?: 'auto' | 'left' | 'right' | 'center' | 'justify'
  textDecorationLine?: 'none' | 'underline' | 'line-through' | 'underline line-through'
  fontStyle?: 'normal' | 'italic'
  /** A font the app bundles (resources with `font: true`): its family, 'Anton'. Without it, the system's. */
  fontFamily?: string
  /** 'tabular-nums': digits of one width, so a changing number doesn't shift sideways. */
  fontVariant?: 'tabular-nums'[]
  textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize'
  /** In points, or in ems of the font size: '0.05em'. <Text> only. */
  letterSpacing?: number | `${number}em`
  /** The height of a line, in points, or in ems of the font size: '1.5em'. <Text> only. */
  lineHeight?: number | `${number}em`
  /** At most this many lines, the last one ending in an ellipsis. */
  lineClamp?: number
}

export type GestureState = 'began' | 'changed' | 'ended' | 'cancelled' | 'failed'

// @layout: the view's box in its parent, in points.
export interface LayoutEvent {
  x: number
  y: number
  width: number
  height: number
}

export interface ScrollEvent {
  x: number
  y: number
  /** The content's y at the top of what shows, below bars that inset it (iOS); `y` on Android. */
  visibleTop: number
  width: number
  height: number
}

export interface PanEvent {
  state: GestureState
  translationX: number
  translationY: number
  velocityX: number
  velocityY: number
}

export interface PinchEvent {
  state: GestureState
  scale: number
  velocity: number
}

export interface RotateEvent {
  state: GestureState
  rotation: number // radians
  velocity: number
}

/** A <TextInput>'s template ref: `useTemplateRef<TextInputMethods>('password')`. */
export interface TextInputMethods {
  /** Focuses the field and opens the keyboard: from @submit-editing, the next field of a form. */
  focus(): void
  blur(): void
  /** Empties the field, even while typing, and its v-model with it: after sending a message. */
  clear(): void
}

/** A <ScrollView>'s template ref: `useTemplateRef<ScrollViewMethods>('list')`. */
export interface ScrollViewMethods {
  /** To an offset in points: { y: 0 } is the top. An axis left out stays; animated by default. */
  scrollTo(options: { x?: number; y?: number; animated?: boolean }): void
  /** To the bottom (the right end, horizontal): after a new message in a chat. */
  scrollToEnd(options?: { animated?: boolean }): void
}

/** A <FlatList>'s template ref: a ScrollView's, and its rows by index. */
export interface FlatListMethods extends ScrollViewMethods {
  /** Brings the row to the top (the left, horizontal). */
  scrollToIndex(options: { index: number; animated?: boolean }): void
}

/** A <SectionList>'s template ref: a ScrollView's, and its sections' items. */
export interface SectionListMethods extends ScrollViewMethods {
  /** Brings the item to the top; without itemIndex, the section's header. */
  scrollToLocation(options: { sectionIndex: number; itemIndex?: number; animated?: boolean }): void
}

export interface LayoutAnimationConfig {
  type: 'easeInEaseOut' | 'linear' | 'spring'
  duration: number
  springDamping?: number
}

/** Functions the native side exposes as globalThis.__native (see Bridge.swift). */
export interface NativeModule {
  log(message: string, level: LogLevel): void
  reportError(message: string, details: string): void
  windowSize(): { width: number; height: number }
  safeAreaInsets(): { top: number; right: number; bottom: number; left: number }
  platform(): 'ios' | 'android'
  /** iOS: the system's version ('18.2'); Android: its API level (35). */
  platformVersion(): string | number
  colorScheme(): 'light' | 'dark'
  appState(): 'active' | 'background'
  /** false: the device has no settings page for the app (Android; iOS always has one). */
  openSettings(): boolean
  /** (callId, url): settles with whether an app opened it, through __asyncFunctionFinished. */
  openURL(callId: number, url: string): void
  alert(
    callId: number,
    title: string,
    message: string | null,
    buttons: { text?: string; style?: string }[],
    cancelable: boolean,
  ): void
  /** style 'auto' follows the screen's color scheme; 'light' is light icons, for dark backgrounds. */
  setStatusBar(style: 'auto' | 'light' | 'dark', hidden: boolean): void
  /** true: the splash screen stays after the first render, until it's called with false. */
  keepSplashScreen(keep: boolean): void
  /** Development: the navigation saveNavigation kept, which outlives the JavaScript runtime. */
  savedNavigation(): string | null
  saveNavigation(routes: string): void
  /** Debug builds: the URL the app was opened with, once, unless the navigation is saved. */
  urlToReopen(): string | null
  accessibilityInfo(): { screenReaderEnabled: boolean; reduceMotionEnabled: boolean }
  announce(message: string): void
  create(id: number, type: string): void
  insert(parentId: number, childId: number, index: number): void
  /** Detaches the view `id`; `subtreeIds` (it and every native descendant) are forgotten. */
  remove(id: number, subtreeIds: number[]): void
  setProp(id: number, key: string, value: unknown): void
  setText(id: number, text: string): void
  setTimer(timerId: number, delay: number): void
  dismissKeyboard(): void
  setInputFocused(id: number, focused: boolean): void
  /** In points; null keeps that axis where it is. */
  scrollTo(id: number, x: number | null, y: number | null, animated: boolean): void
  scrollToEnd(id: number, animated: boolean): void
  reselectTab(id: number): void
  configureNextLayoutAnimation(config: LayoutAnimationConfig): void

  createAnimatedNode(id: number, config: object): void
  dropAnimatedNode(id: number): void
  setAnimatedValue(id: number, value: number): void
  startAnimation(animationId: number, nodeId: number, config: object): void
  stopAnimation(nodeId: number): void
  setAnimatedStyle(viewId: number, binding: object | null): void
  setAnimatedEvent(viewId: number, eventName: string, mapping: Record<string, number> | null): void

  storageGet(key: string): string | null
  storageSet(key: string, value: string): void
  storageRemove(key: string): void
  storageKeys(): string[]
  storageClear(): void

  /** Starts an HTTP request; its progress comes back through __networkEvent. */
  sendRequest(requestId: number, request: NativeRequest): void
  abortRequest(requestId: number): void
  /**
   * From now on, the response's bytes come as `chunk` events, starting with those already in; a request
   * that has already ended still sends its `data`.
   */
  streamResponse(requestId: number): void

  /** Joins the parts into new native bytes; null if a part's blob has been released. */
  blobCreate(parts: NativeBlobPart[]): { blobId: string; size: number } | null
  /** UTF-8 text, base64 (for data URLs) or the bytes themselves; null once released. */
  blobRead(blobId: string, offset: number, size: number, encoding: 'text' | 'base64'): string | null
  blobRead(blobId: string, offset: number, size: number, encoding: 'bytes'): Uint8Array | null
  blobRelease(blobId: string): void
}

/** Bytes held natively: a Blob's, or a slice of them. */
export interface NativeBlob {
  blobId: string
  offset: number
  size: number
  type: string
}

export type NativeBlobPart = { string: string } | { bytes: Uint8Array } | { blob: NativeBlob }

export interface NativeRequest {
  method: string
  url: string
  headers: Record<string, string>
  body: NativeRequestBody
  /** 'bytes' for arraybuffer responses; 'blob' keeps the bytes native. */
  responseType: 'text' | 'bytes' | 'blob'
  /** Send the text as it arrives (incrementaldata) and download progress, not just the whole at the end. */
  incrementalUpdates: boolean
  /** In milliseconds; 0 for the platform's. */
  timeout: number
  withCredentials: boolean
}

// Text, bytes, a file native reads by uri, or the parts of a multipart/form-data body.
export type NativeRequestBody =
  | null
  | { string: string }
  | { bytes: Uint8Array }
  | { uri: string }
  | { blob: NativeBlob }
  | { formData: NativeFormDataPart[] }

export type NativeFormDataPart =
  | { name: string; value: string }
  | { name: string; uri: string; filename: string; type: string }
  | { name: string; blob: NativeBlob; filename: string; type: string }

/** What native reports about a request, by event name. */
export interface NetworkEventPayloads {
  uploadprogress: { loaded: number; total: number }
  response: { status: number; headers: Record<string, string>; url: string }
  /** The whole response, once: text, the bytes for 'bytes', a NativeBlob for 'blob'. Not sent after incrementaldata. */
  data: { data: string | Uint8Array | NativeBlob }
  incrementaldata: { text: string; loaded: number; total: number }
  /** After streamResponse: the bytes that came since the last one. No `data` follows. */
  chunk: { data: Uint8Array }
  progress: { loaded: number; total: number }
  /** The end: `error` set when it failed. */
  complete: { error: string | null; timedOut: boolean }
}
