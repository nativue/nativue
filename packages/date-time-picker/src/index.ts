import {
  defineComponent,
  h,
  Platform,
  ref,
  requireNativeFunction,
  type PropType,
  type Style,
} from '@nativue/core'

export type DateTimePickerMode = 'date' | 'time' | 'datetime'

/**
 * How iOS shows the picker: 'compact', a button that opens a calendar or a clock; 'inline', the calendar
 * itself; 'spinner', the wheels. Android always shows a field that opens the system's dialogs.
 */
export type DateTimePickerDisplay = 'compact' | 'inline' | 'spinner'

export interface DateTimePickerOptions {
  /** Where the picker starts: now by default. */
  value?: Date
  /** 'datetime' asks for the date, then the time. */
  mode?: DateTimePickerMode
  minimumDate?: Date
  maximumDate?: Date
  /** iOS: the minutes the picker offers, every this many (a divisor of 60). */
  minuteInterval?: number
}

type NativeOptions = {
  value: number
  mode: DateTimePickerMode
  minimumDate: number | null
  maximumDate: number | null
  minuteInterval: number
}

type ContentSize = { width: number; height: number }

const nativeOpen =
  requireNativeFunction<(options: NativeOptions) => Promise<number | null>>('dateTimePicker.open')

/**
 * Asks for a date or a time in the system's picker: the dialogs on Android, a sheet on iOS. Resolves
 * what was picked, or null when it was canceled.
 */
export async function openDateTimePicker(
  options: DateTimePickerOptions = {},
): Promise<Date | null> {
  const picked = await nativeOpen({
    value: (options.value ?? new Date()).getTime(),
    mode: options.mode ?? 'date',
    minimumDate: options.minimumDate?.getTime() ?? null,
    maximumDate: options.maximumDate?.getTime() ?? null,
    minuteInterval: options.minuteInterval ?? 1,
  })

  return picked === null ? null : new Date(picked)
}

/**
 * The system's date and time picker, bound with v-model to a Date: UIDatePicker on iOS, a field that
 * opens the system's dialogs on Android. It sizes itself; `class` and `style` place it.
 */
export const DateTimePicker = defineComponent({
  name: 'DateTimePicker',
  inheritAttrs: false,
  props: {
    modelValue: { type: Date, required: true },
    mode: { type: String as PropType<DateTimePickerMode>, default: 'date' },
    display: { type: String as PropType<DateTimePickerDisplay>, default: 'compact' },
    minimumDate: Date,
    maximumDate: Date,
    /** iOS: the minutes the picker offers, every this many (a divisor of 60). */
    minuteInterval: { type: Number, default: 1 },
    disabled: Boolean,
  },
  emits: {
    'update:modelValue': (_value: Date) => true,
  },
  setup(props, { attrs, emit }) {
    // Native measures the picker, which only it can: until it has, the picker takes no room.
    const contentSize = ref<ContentSize>({ width: 0, height: 0 })

    return () => {
      const { class: className, style, ...pickerAttributes } = attrs
      // iOS's calendar and wheels fill the width they're given, as UIKit lays them out.
      const fillsWidth = Platform.OS === 'ios' && props.display !== 'compact'
      const pickerStyle: Style = fillsWidth
        ? { height: contentSize.value.height }
        : { ...contentSize.value }

      // A wrapper takes class and style, as a style set here would override the class's.
      return h('View', { class: className, style }, [
        h('DateTimePicker', {
          ...pickerAttributes,
          style: pickerStyle,
          value: props.modelValue.getTime(),
          mode: props.mode,
          display: props.display,
          minimumDate: props.minimumDate?.getTime() ?? null,
          maximumDate: props.maximumDate?.getTime() ?? null,
          minuteInterval: props.minuteInterval,
          disabled: props.disabled,
          onChange: (value: number) => emit('update:modelValue', new Date(value)),
          onContentSize: (size: ContentSize) => (contentSize.value = size),
        }),
      ])
    }
  },
})
