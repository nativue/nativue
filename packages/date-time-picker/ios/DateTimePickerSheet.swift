import UIKit

/// openDateTimePicker's sheet: the calendar (or, for a time, the wheels) with Cancel and Done.
final class DateTimePickerSheet: UIViewController, UIAdaptivePresentationControllerDelegate {
    private let picker = UIDatePicker()
    private let onFinish: (Date?) -> Void
    private var hasFinished = false
    /// The sheet's height: the whole picker and no more.
    private var contentHeight: CGFloat?

    static func present(_ options: [String: Any], over presenter: UIViewController, onFinish: @escaping (Date?) -> Void) {
        let sheet = DateTimePickerSheet(options, onFinish: onFinish)
        let navigation = UINavigationController(rootViewController: sheet)

        navigation.presentationController?.delegate = sheet
        if #available(iOS 16, *), let sheetController = navigation.sheetPresentationController {
            sheet.contentHeight = sheet.estimatedHeight(width: presenter.view.bounds.width, navigationBar: navigation.navigationBar)
            sheetController.detents = [.custom { [weak sheet] _ in sheet?.contentHeight }]
        }
        presenter.present(navigation, animated: true)
    }

    private init(_ options: [String: Any], onFinish: @escaping (Date?) -> Void) {
        self.onFinish = onFinish
        super.init(nibName: nil, bundle: nil)

        picker.datePickerMode = DateTimePickerView.mode(options["mode"] as? String)
        picker.preferredDatePickerStyle = picker.datePickerMode == .time ? .wheels : .inline
        picker.minimumDate = Date(milliseconds: options["minimumDate"])
        picker.maximumDate = Date(milliseconds: options["maximumDate"])
        picker.minuteInterval = options["minuteInterval"] as? Int ?? 1
        picker.date = Date(milliseconds: options["value"]) ?? Date()

        navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .cancel, primaryAction: UIAction { [unowned self] _ in
            dismiss(answering: nil)
        })
        navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [unowned self] _ in
            dismiss(answering: picker.date)
        })
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()

        view.backgroundColor = .systemBackground
        picker.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(picker)
        NSLayoutConstraint.activate([
            picker.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            picker.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            picker.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
        ])
    }

    /// Before the sheet is laid out: its navigation bar's real height is only known after.
    private func estimatedHeight(width: CGFloat, navigationBar: UINavigationBar) -> CGFloat {
        let pickerSize = picker.systemLayoutSizeFitting(
            CGSize(width: width - 2 * view.layoutMargins.left, height: 0),
            withHorizontalFittingPriority: .required,
            verticalFittingPriority: .fittingSizeLevel
        )

        return pickerSize.height + navigationBar.sizeThatFits(.zero).height
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()

        let height = picker.frame.maxY

        guard height != contentHeight else { return }

        contentHeight = height
        if #available(iOS 16, *), let sheetController = navigationController?.sheetPresentationController {
            sheetController.animateChanges { sheetController.invalidateDetents() }
        }
    }

    private func dismiss(answering date: Date?) {
        dismiss(animated: true)
        finish(date)
    }

    // Closed some other way, as when the screen under it goes: canceled. UIKit tells the delegate only of a swipe.
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)

        if navigationController?.isBeingDismissed ?? true { finish(nil) }
    }

    // Swiped down: canceled.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finish(nil)
    }

    private func finish(_ date: Date?) {
        guard !hasFinished else { return }

        hasFinished = true
        onFinish(date)
    }
}
