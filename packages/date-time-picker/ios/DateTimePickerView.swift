import Nativue
import UIKit

/// A UIDatePicker taking <DateTimePicker>'s props. It reports its size, which only it knows, for the
/// component to lay it out by.
final class DateTimePickerView: UIDatePicker, PluginView {
    private let sendEvent: PluginRegistry.SendEvent
    private var reportedSize: CGSize?
    private var hasPendingSize = false
    private var laidOutWidth: CGFloat = 0

    init(sendEvent: @escaping PluginRegistry.SendEvent) {
        self.sendEvent = sendEvent
        super.init(frame: .zero)

        preferredDatePickerStyle = .compact
        addAction(UIAction { [unowned self] _ in
            sendEvent("change", date.timeIntervalSince1970 * 1000)
            scheduleSize() // the compact button is as wide as what it says
        }, for: .valueChanged)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func setProp(_ key: String, value: Any?) {
        switch key {
        case "value": if let date = Date(milliseconds: value) { self.date = date }
        case "mode": datePickerMode = Self.mode(value as? String)
        case "display": preferredDatePickerStyle = Self.style(value as? String)
        case "minimumDate": minimumDate = Date(milliseconds: value)
        case "maximumDate": maximumDate = Date(milliseconds: value)
        case "minuteInterval": minuteInterval = value as? Int ?? 1
        case "disabled": isEnabled = !(value as? Bool ?? false)
        default: return
        }

        scheduleSize()
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        scheduleSize() // a larger text size makes a larger picker
    }

    // Props come one by one: the size once they're all in.
    private func scheduleSize() {
        guard !hasPendingSize else { return }

        hasPendingSize = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }

            hasPendingSize = false
            let size = measuredSize()

            guard size != reportedSize else { return }

            reportedSize = size
            sendEvent("contentsize", ["width": size.width, "height": size.height])
        }
    }

    // The calendar and the wheels fill the width they're given, and the calendar's height depends on it.
    private func measuredSize() -> CGSize {
        guard preferredDatePickerStyle != .compact, bounds.width > 0 else {
            return systemLayoutSizeFitting(UIView.layoutFittingCompressedSize)
        }

        return systemLayoutSizeFitting(
            CGSize(width: bounds.width, height: 0),
            withHorizontalFittingPriority: .required,
            verticalFittingPriority: .fittingSizeLevel
        )
    }

    override func layoutSubviews() {
        super.layoutSubviews()

        guard bounds.width != laidOutWidth else { return }

        laidOutWidth = bounds.width
        scheduleSize()
    }

    static func mode(_ name: String?) -> UIDatePicker.Mode {
        switch name {
        case "time": .time
        case "datetime": .dateAndTime
        default: .date
        }
    }

    private static func style(_ name: String?) -> UIDatePickerStyle {
        switch name {
        case "inline": .inline
        case "spinner": .wheels
        default: .compact
        }
    }
}

extension Date {
    /// JavaScript's time: milliseconds since 1970.
    init?(milliseconds: Any?) {
        guard let milliseconds = milliseconds as? Double else { return nil }

        self.init(timeIntervalSince1970: milliseconds / 1000)
    }
}
