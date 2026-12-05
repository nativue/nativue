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

    // Limitation: A value JS sets on purpose that equals text typed earlier in the same editing session is
    // ignored too; tag each change with a counter if that ever matters.
    private var textsSentToJavaScript: Set<String> = []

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

    func recordTextSentToJavaScript() {
        textsSentToJavaScript.insert(text ?? "")
    }

    func endEditingSession() {
        textsSentToJavaScript.removeAll()
    }

    /// JS echoes every keystroke back (v-model / :value). A late echo would overwrite characters typed
    /// meanwhile, so values this field already sent are ignored; only real changes from JS are applied.
    func setTextFromJavaScript(_ newText: String) {
        guard newText != text, !textsSentToJavaScript.contains(newText) else { return }

        text = newText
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
