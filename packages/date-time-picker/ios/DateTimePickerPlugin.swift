import Nativue
import UIKit

/// <DateTimePicker> and openDateTimePicker (src/index.ts).
public final class DateTimePickerPlugin: NativuePlugin {
    private weak var registry: PluginRegistry?

    public init() {}

    public func register(in registry: PluginRegistry) {
        self.registry = registry

        registry.addView("DateTimePicker") { sendEvent in
            DateTimePickerView(sendEvent: sendEvent)
        }

        registry.addAsyncFunction("dateTimePicker.open") { [unowned self] arguments in
            try await open(arguments[0] as! [String: Any])
        }
    }

    @MainActor
    private func open(_ options: [String: Any]) async throws -> Any? {
        guard let presenter = registry?.topViewController else {
            throw PluginError(code: "ERR_UNAVAILABLE", message: "The app has no screen to show the picker on")
        }

        // UIKit silently drops a presentation over a screen still coming or going: the sheet would never show.
        guard !presenter.isBeingPresented, !presenter.isBeingDismissed else {
            throw PluginError(code: "ERR_UNAVAILABLE", message: "The picker can't open while the screen is changing")
        }

        let picked = await withCheckedContinuation { (continuation: CheckedContinuation<Date?, Never>) in
            DateTimePickerSheet.present(options, over: presenter) { continuation.resume(returning: $0) }
        }

        return picked.map { $0.timeIntervalSince1970 * 1000 }
    }
}
