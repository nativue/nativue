//   SplashScreen.preventAutoHide()   in src/app.ts or the root layout, before the first render
//   SplashScreen.hide()              once the first screen has what it shows
export const SplashScreen = {
  /** Keeps the splash screen after the first render, until hide(). Does nothing once it's gone. */
  preventAutoHide(): void {
    __native.keepSplashScreen(true)
  },

  hide(): void {
    __native.keepSplashScreen(false)
  },
}
