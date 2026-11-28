import { asyncCaller, NativeError } from './native-functions'

const openURL = asyncCaller(__native.openURL as (...args: unknown[]) => unknown)

//   await Linking.openURL('https://nativue.dev')
//   await Linking.openURL('tel:+5511999999999')   mailto:, sms:, https://wa.me/5511999999999
export const Linking = {
  /** Opens the URL in the app that handles it. Rejects with ERR_UNAVAILABLE when none does. */
  async openURL(url: string): Promise<void> {
    if (!(await openURL(url))) throw new NativeError(`No app can open ${url}`, 'ERR_UNAVAILABLE')
  },
}
