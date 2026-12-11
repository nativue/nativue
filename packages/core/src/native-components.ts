// Types of the native components (<View>, <Text>...) so templates get autocomplete and checks.
// Events are listed as on* props: @press is onPress, @change-text is onChangeText.
import type { DefineComponent } from '@vue/runtime-core'
import type { AnimatedEvent } from './animated'
import type { FlatList, ImageBackground, Pressable, SectionList, Swipeable } from './components'
import type { StatusBar } from './status-bar'
import type { LayoutEvent, PanEvent, PinchEvent, RotateEvent, ScrollEvent, Style } from './types'

type NativeComponent<Props = {}> = DefineComponent<
  Props & { style?: Style; onLayout?: (event: LayoutEvent) => void } & AccessibilityProps
>
type BooleanAttribute = boolean | 'true' | 'false'
// As on the web: what a screen reader says about the view. See docs/accessibility.md.
export interface AccessibilityProps {
  role?: 'button' | 'link' | 'heading' | 'img' | 'text' | 'switch' | 'checkbox' | 'none'
  /** What the screen reader says. Without one, a view with a role reads the text inside it. */
  'aria-label'?: string
  /** Said after the label: what happens when it's activated. */
  'aria-description'?: string
  /** Hides it, and everything inside it, from the screen reader. */
  'aria-hidden'?: BooleanAttribute
  'aria-disabled'?: BooleanAttribute
  'aria-selected'?: BooleanAttribute
  /** For role="switch" and role="checkbox". */
  'aria-checked'?: BooleanAttribute
}
type EventHandler<Payload> = ((payload: Payload) => void) | AnimatedEvent<Payload>
type ModelProps<Value> = { modelValue?: Value; 'onUpdate:modelValue'?: (value: Value) => void }

declare module '@vue/runtime-core' {
  export interface GlobalComponents {
    View: NativeComponent<{
      onPan?: EventHandler<PanEvent>
      onPinch?: EventHandler<PinchEvent>
      onRotate?: EventHandler<RotateEvent>
    }>
    Text: NativeComponent
    SafeAreaView: NativeComponent<{
      /** The edges it pads, all four by default: ['top'] lets content run under a tab bar. */
      edges?: ('top' | 'right' | 'bottom' | 'left')[]
    }>
    KeyboardAvoidingView: NativeComponent
    Button: NativeComponent<{ title: string; disabled?: boolean; onPress?: () => void }>
    ScrollView: NativeComponent<{
      horizontal?: boolean
      pagingEnabled?: boolean
      showsHorizontalScrollIndicator?: boolean
      showsVerticalScrollIndicator?: boolean
      refreshing?: boolean
      keyboardDismissMode?: 'none' | 'on-drag' | 'interactive'
      keyboardShouldPersistTaps?: 'never' | 'always' | 'handled'
      contentInsetAdjustmentBehavior?: 'automatic' | 'scrollableAxes' | 'never' | 'always'
      /** The keyboard insets the content, and the focused input scrolls above it. */
      automaticallyAdjustKeyboardInsets?: boolean
      /** At most one @scroll per this many milliseconds (the last position always comes); 0, every frame. */
      scrollEventThrottle?: number
      onScroll?: EventHandler<ScrollEvent>
      onRefresh?: () => void
    }>
    TextInput: NativeComponent<
      ModelProps<string> & {
        value?: string
        placeholder?: string
        /** The placeholder's color; the system's, which follows its light or dark mode, without it. */
        placeholderTextColor?: string
        keyboardType?: 'default' | 'numeric' | 'decimal-pad' | 'email-address' | 'phone-pad' | 'url'
        secureTextEntry?: boolean
        /** Default 'sentences'; 'none' for email and URL keyboards. */
        autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters'
        /** Off by default for email and URL keyboards on iOS. */
        autoCorrect?: boolean
        /** What the system autofills: a saved password for 'current-password', a strong one for 'new-password'. */
        autoComplete?:
          | 'off'
          | 'email'
          | 'name'
          | 'given-name'
          | 'family-name'
          | 'username'
          | 'current-password'
          | 'new-password'
          | 'one-time-code'
          | 'tel'
          | 'postal-code'
        /** 'next' keeps the keyboard up on return: focus the next field from @submit-editing. */
        returnKeyType?: 'done' | 'go' | 'next' | 'search' | 'send'
        onChangeText?: (text: string) => void
        disabled?: boolean
        onSubmitEditing?: (text: string) => void
        onFocus?: () => void
        onBlur?: () => void
        /** Merged over `style` while the input has focus. */
        focusedStyle?: Style
      }
    >
    Image: NativeComponent<{
      source: string | { uri: string }
      /** What the image shows, for screen readers. Leave it out for decorative images. */
      alt?: string
      resizeMode?: 'cover' | 'contain' | 'stretch' | 'center'
      /** Where downloads are kept: on disk and in memory (the default), in memory only, or not at all. */
      cache?: 'disk' | 'memory' | 'none'
    }>
    Switch: NativeComponent<
      ModelProps<boolean> & { value?: boolean; onValueChange?: (value: boolean) => void }
    >
    ActivityIndicator: NativeComponent<{
      animating?: boolean
      color?: string
      size?: 'small' | 'large'
    }>
    Modal: NativeComponent<{
      visible?: boolean
      animationType?: 'none' | 'slide' | 'fade'
      presentationStyle?: 'fullScreen' | 'pageSheet' | 'formSheet' | 'overFullScreen'
      transparent?: boolean
      onRequestClose?: () => void
      onShow?: () => void
      onDismiss?: () => void
    }>
    Pressable: typeof Pressable
    FlatList: typeof FlatList
    SectionList: typeof SectionList
    Swipeable: typeof Swipeable
    ImageBackground: typeof ImageBackground
    StatusBar: typeof StatusBar
  }
}
