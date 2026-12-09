import UIKit

/// Single-line text field behind <TextInput>.
final class TextInputView: UITextField {
    static let keyboardTypes: [String: UIKeyboardType] = [
        "default": .default,
        "numeric": .numberPad,
        "decimal-pad": .decimalPad,
        "email-address": .emailAddress,
        "phone-pad": .phonePad,
        "url": .URL,
    ]

    static let capitalizationTypes: [String: UITextAutocapitalizationType] = [
        "none": .none,
        "sentences": .sentences,
        "words": .words,
        "characters": .allCharacters,
    ]

    static let contentTypes: [String: UITextContentType] = [
        "email": .emailAddress,
        "name": .name,
        "given-name": .givenName,
        "family-name": .familyName,
        "username": .username,
        "current-password": .password,
        "new-password": .newPassword,
        "one-time-code": .oneTimeCode,
        "tel": .telephoneNumber,
        "postal-code": .postalCode,
    ]

    static let returnKeyTypes: [String: UIReturnKeyType] = [
        "done": .done,
        "go": .go,
        "next": .next,
        "search": .search,
        "send": .send,
    ]

    var onSubmit: (() -> Void)?

    var autoCapitalize: String? {
        didSet { updateTextTraits() }
    }

    var autoCorrect: Bool? {
        didSet { updateTextTraits() }
    }

    override var keyboardType: UIKeyboardType {
        didSet { updateTextTraits() }
    }

    override var returnKeyType: UIReturnKeyType {
        didSet { reloadKeyboardIfEditing() }
    }

    /// Yoga's computed padding; the text is drawn inside it.
    var contentPadding: UIEdgeInsets = .zero {
        didSet { setNeedsLayout() }
    }

    var placeholderText: String? {
        didSet { updatePlaceholder() }
    }

    /// Without one, UIKit's placeholder color, which follows the light or dark mode.
    var placeholderColor: UIColor? {
        didSet { updatePlaceholder() }
    }

    override var font: UIFont? {
        didSet { updatePlaceholder() }
    }

    /// How many changes this field has sent to JS.
    private(set) var eventCount = 0
    /// Changes made from JS aren't sent back as typing.
    private(set) var isSettingTextFromJavaScript = false

    init() {
        super.init(frame: .zero)
        delegate = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func textRect(forBounds bounds: CGRect) -> CGRect {
        bounds.inset(by: contentPadding)
    }

    override func editingRect(forBounds bounds: CGRect) -> CGRect {
        bounds.inset(by: contentPadding)
    }

    override func placeholderRect(forBounds bounds: CGRect) -> CGRect {
        bounds.inset(by: contentPadding)
    }

    private func updatePlaceholder() {
        guard let placeholderText else {
            attributedPlaceholder = nil
            return
        }

        var attributes: [NSAttributedString.Key: Any] = [.foregroundColor: placeholderColor ?? .placeholderText]

        if let font { attributes[.font] = font }

        attributedPlaceholder = NSAttributedString(string: placeholderText, attributes: attributes)
    }

    /// Emails and URLs aren't sentences: without autoCapitalize or autoCorrect, they get neither.
    private func updateTextTraits() {
        let isAddress = keyboardType == .emailAddress || keyboardType == .URL
        let correction: UITextAutocorrectionType = autoCorrect.map { $0 ? .yes : .no } ?? (isAddress ? .no : .default)

        autocapitalizationType = Self.capitalizationTypes[autoCapitalize ?? (isAddress ? "none" : "sentences")] ?? .sentences
        autocorrectionType = correction
        spellCheckingType = correction == .no ? .no : .default
        reloadKeyboardIfEditing()
    }

    /// The open keyboard keeps the traits it opened with.
    private func reloadKeyboardIfEditing() {
        if isFirstResponder { reloadInputViews() }
    }

    func nextEventCount() -> Int {
        eventCount += 1

        return eventCount
    }

    /// JS sets a value with the number of changes it had seen. Fewer than this field sent: the user typed
    /// since, and it's a late echo of older text (v-model, :value), ignored. Otherwise it's applied, a value
    /// typed before included (clearing after send), and the keyboard is told, so the word it was composing
    /// and its suggestions don't come back into the new text.
    @discardableResult
    func setTextFromJavaScript(_ newText: String, seenEventCount: Int) -> Bool {
        guard seenEventCount >= eventCount, newText != text else { return false }

        isSettingTextFromJavaScript = true
        unmarkText()
        inputDelegate?.textWillChange(self)
        text = newText
        inputDelegate?.textDidChange(self)
        isSettingTextFromJavaScript = false

        return true
    }
}

extension TextInputView: UITextFieldDelegate {
    /// The return key ends editing, as single-line inputs do. "next" keeps the keyboard up: @submit-editing
    /// focuses the next field.
    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        onSubmit?()
        if returnKeyType != .next { resignFirstResponder() }

        return false
    }
}
