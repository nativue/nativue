/// <reference types="@nativue/audio/client" />
/// <reference types="@nativue/svg/client" />

// Asset imports (import logo from './assets/logo.png').
declare module '*.png' {
  const source: string
  export default source
}
