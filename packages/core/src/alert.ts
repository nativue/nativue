import { asyncCaller } from './native-functions'

export interface AlertButton {
  text?: string
  /** 'cancel' is on the left on Android and bold on iOS; 'destructive' is red. */
  style?: 'default' | 'cancel' | 'destructive'
  /** May be async: Alert.alert resolves once it's done. */
  onPress?: () => unknown
}

export interface AlertOptions {
  /** Android: a tap outside the alert or back dismisses it; true by default. */
  cancelable?: boolean
  onDismiss?: () => unknown
}

const showAlert = asyncCaller(__native.alert as (...args: unknown[]) => unknown)

//   Alert.alert('Delete the photo?', "It can't be undone.", [
//     { text: 'Cancel', style: 'cancel' },
//     { text: 'Delete', style: 'destructive', onPress: deletePhoto },
//   ])
export const Alert = {
  /**
   * The system's alert, with an OK button when given none. Resolves once it's closed and the pressed
   * button's onPress has finished, async ones included. Closed without a button (dismissed on Android, or
   * gone with the modal it was over), it runs onDismiss and the cancel button's onPress. Rejects with
   * ERR_UNAVAILABLE when there's no screen to show it on.
   */
  async alert(
    title: string,
    message?: string,
    buttons: AlertButton[] = [],
    options: AlertOptions = {},
  ): Promise<void> {
    const shownButtons = buttons.map(({ text, style }) => ({ text, style }))
    const index = (await showAlert(
      title,
      message ?? null,
      shownButtons,
      options.cancelable ?? true,
    )) as number

    const pressedButton =
      index === -1 ? buttons.find(({ style }) => style === 'cancel') : buttons[index]

    if (index === -1) await runHandler(options.onDismiss, 'onDismiss')
    await runHandler(
      pressedButton?.onPress,
      `the "${pressedButton?.text ?? 'OK'}" button's onPress`,
    )
  },
}

// An error in a handler reaches the error screen, as an event handler's does: few calls await the alert,
// and an unhandled rejection would go unnoticed.
async function runHandler(handler: (() => unknown) | undefined, name: string) {
  try {
    await handler?.()
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    const stack = error instanceof Error ? (error.stack ?? '') : ''

    __native.reportError(message, [`Alert: ${name}`, '', stack].join('\n'))
  }
}
