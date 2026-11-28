import Foundation
import Nativue

/// Localization (src/index.ts): the user's settings, read on each call.
public final class LocalizationPlugin: NativuePlugin {
    public init() {}

    public func register(in registry: PluginRegistry) {
        registry.addFunction("localization.get") { _ in
            let current = Locale.autoupdatingCurrent

            return [
                "locales": Locale.preferredLanguages.map(Self.locale),
                "region": current.regionCode as Any,
                // autoupdatingCurrent: TimeZone.current is cached until the app restarts.
                "timeZone": TimeZone.autoupdatingCurrent.identifier,
                "uses24HourClock": Self.uses24HourClock(current),
            ]
        }
    }

    private static func locale(_ languageTag: String) -> [String: Any] {
        let locale = Locale(identifier: languageTag)

        return [
            "languageTag": languageTag,
            "languageCode": locale.languageCode ?? languageTag,
            "regionCode": locale.regionCode as Any,
        ]
    }

    /// The hour format for the user's settings: "H" and "k" are 24-hour hours. Not the AM/PM marker: some
    /// 12-hour formats use a day period ("B") instead.
    private static func uses24HourClock(_ locale: Locale) -> Bool {
        let format = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: locale) ?? ""

        return format.contains("H") || format.contains("k")
    }
}
