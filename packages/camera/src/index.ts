import {
  defineComponent,
  h,
  requireNativeFunction,
  type PermissionResponse,
  type PropType,
} from '@nativue/core'

export type CameraFacing = 'back' | 'front'
export type CameraFlash = 'off' | 'on' | 'auto'
export type CameraMode = 'picture' | 'video'

export type BarcodeType =
  | 'aztec'
  | 'codabar'
  | 'code39'
  | 'code93'
  | 'code128'
  | 'datamatrix'
  | 'ean8'
  | 'ean13'
  | 'itf14'
  | 'pdf417'
  | 'qr'
  | 'upc_a'
  | 'upc_e'

export interface Point {
  x: number
  y: number
}

/** A code in the preview. Positions are in the view's points, from its top left corner. */
export interface ScannedBarcode {
  type: BarcodeType
  /** What the code holds, as text. */
  data: string
  bounds: { x: number; y: number; width: number; height: number }
  /** Its corners as seen: a code at an angle isn't a rectangle. */
  cornerPoints: Point[]
}

/** A JPEG in the app's cache, which the system may empty: copy what must stay. */
export interface CameraPicture {
  /** A file:// url: show it with <Image :source="picture.uri" />. */
  uri: string
  /** In pixels, as the photo is shown: turned as its orientation says. */
  width: number
  height: number
}

export interface RecordVideoOptions {
  /** The longest it can be, in seconds; it stops by itself then. 0 (the default) for no limit. */
  maxDuration?: number
  /** Without sound, and without asking for the microphone. */
  mute?: boolean
}

/** A video in the app's cache (MP4 on Android, QuickTime on iOS), which the system may empty. */
export interface CameraVideo {
  uri: string
}

/** The methods a ref to <CameraView> has. */
export interface CameraViewMethods {
  /** Takes a photo, in 'picture' mode. Front camera photos are mirrored, as the preview is. */
  takePicture(): Promise<CameraPicture>
  /**
   * Starts recording, in 'video' mode, and resolves once it stops: with stopRecording(), the
   * maxDuration, or the view going away. Records sound when the microphone permission is granted.
   */
  recordVideo(options?: RecordVideoOptions): Promise<CameraVideo>
  stopRecording(): Promise<void>
}

type NativeCommand<Result> = (cameraId: number) => Promise<Result>

const nativeTakePicture = requireNativeFunction<NativeCommand<CameraPicture>>('camera.takePicture')
const nativeRecordVideo =
  requireNativeFunction<
    (cameraId: number, maxDuration: number, mute: boolean) => Promise<CameraVideo>
  >('camera.recordVideo')
const nativeStopRecording = requireNativeFunction<NativeCommand<void>>('camera.stopRecording')

let lastCameraId = 0

/**
 * Permissions, for usePermission: `usePermission(Camera.getPermission, Camera.requestPermission)`.
 * <CameraView> doesn't ask: render it once the camera's is granted.
 */
export const Camera = {
  getPermission: requireNativeFunction<() => Promise<PermissionResponse>>('camera.getPermission'),
  requestPermission: requireNativeFunction<() => Promise<PermissionResponse>>(
    'camera.requestPermission',
  ),
  /** For recordVideo's sound. */
  getMicrophonePermission: requireNativeFunction<() => Promise<PermissionResponse>>(
    'camera.getMicrophonePermission',
  ),
  requestMicrophonePermission: requireNativeFunction<() => Promise<PermissionResponse>>(
    'camera.requestMicrophonePermission',
  ),
}

export const CameraView = defineComponent({
  name: 'CameraView',
  inheritAttrs: false,
  props: {
    facing: { type: String as PropType<CameraFacing>, default: 'back' },
    /** For photos: 'off' (the default), 'on' or 'auto'. */
    flash: { type: String as PropType<CameraFlash>, default: 'off' },
    /** The flashlight, on while it's true. */
    torch: Boolean,
    /** From 0, the widest, to 1, the most the camera zooms. */
    zoom: { type: Number, default: 0 },
    /** 'picture' (the default) for takePicture, 'video' for recordVideo. */
    mode: { type: String as PropType<CameraMode>, default: 'picture' },
    /** false stops the camera, keeping the view: for a screen that's out of sight. */
    active: { type: Boolean, default: true },
    /** The codes @barcode-scanned reports; none (the default) scans none. */
    barcodeTypes: { type: Array as PropType<BarcodeType[]>, default: () => [] },
  },
  emits: {
    /** The preview shows. */
    ready: () => true,
    /** The camera can't start: no camera (a simulator) or no permission; iOS, also a camera error. */
    mountError: (_error: { message: string }) => true,
    /** A code of barcodeTypes is in the preview: again for every frame it's in, many times a second. */
    barcodeScanned: (_barcode: ScannedBarcode) => true,
  },
  setup(props, { attrs, emit, expose }) {
    const cameraId = ++lastCameraId
    // Native finds the view by its id once the view is made: a method called sooner waits for it.
    let markRegistered = () => {}
    const registered = new Promise<void>((resolve) => (markRegistered = resolve))

    const methods: CameraViewMethods = {
      async takePicture() {
        await registered

        return nativeTakePicture(cameraId)
      },

      async recordVideo({ maxDuration = 0, mute = false } = {}) {
        if (!(maxDuration >= 0)) {
          throw new TypeError(
            'CameraView.recordVideo: maxDuration is a number of seconds, 0 or more',
          )
        }
        await registered

        return nativeRecordVideo(cameraId, maxDuration, mute)
      },

      async stopRecording() {
        await registered

        return nativeStopRecording(cameraId)
      },
    }

    expose(methods)

    const eventForwarders = {
      onRegistered: () => markRegistered(),

      onReady: () => emit('ready'),

      onMountError: (error: { message: string }) => emit('mountError', error),

      onBarcodeScanned: (barcode: ScannedBarcode) => emit('barcodeScanned', barcode),
    }

    return () =>
      h('CameraView', {
        ...attrs,
        ...props,
        ...eventForwarders,
        cameraId,
        zoom: Math.min(Math.max(props.zoom, 0), 1),
      })
  },
})
