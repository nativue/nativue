// Sound imports, as data: URLs for useAudioPlayer: /// <reference types="@nativue/audio/client" /> in src/env.d.ts.
declare module '*.mp3' {
  const source: string
  export default source
}

declare module '*.wav' {
  const source: string
  export default source
}

declare module '*.m4a' {
  const source: string
  export default source
}

declare module '*.aac' {
  const source: string
  export default source
}
