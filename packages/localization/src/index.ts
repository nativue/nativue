import { requireNativeFunction } from '@nativue/core'

export interface Locale {
  /** BCP 47: 'pt-BR', 'en-US', 'zh-Hans-CN'. */
  languageTag: string
  /** 'pt', 'en', 'zh'. */
  languageCode: string
  /** 'BR', 'US', 'CN'; null when the language has none. */
  regionCode: string | null
}

export interface LocalizationSettings {
  /** The user's languages, preferred first. */
  locales: Locale[]
  /** The region in the system's settings ('BR'): formats, currency, units. Null when unset. */
  region: string | null
  /** IANA: 'America/Sao_Paulo'. */
  timeZone: string
  /** The system's clock setting: 14:00 rather than 2:00 PM. */
  uses24HourClock: boolean
}

const getSettings = requireNativeFunction<() => LocalizationSettings>('localization.get')

export const Localization = {
  /** Read now: the user can change them while the app runs (the time zone, when travelling). */
  get(): LocalizationSettings {
    return getSettings()
  },
}
