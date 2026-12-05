import UIKit

/// The fonts the app bundles (resources with `font: true`), as `fontFamily` finds them: for packages'
/// views too, so a font has the same name everywhere.
public enum BundledFonts {
    private static var missingNames: Set<String> = []

    /// A family's face closest to the weight and style ("Inter" in bold is Inter-Bold), or a font by its
    /// PostScript name ("Anton-Regular"); nil, warning once, when there's none.
    public static func font(
        named name: String,
        size: CGFloat,
        weight: UIFont.Weight = .regular,
        isItalic: Bool = false
    ) -> UIFont? {
        let faces = UIFont.fontNames(forFamilyName: name).compactMap { UIFont(name: $0, size: size) }
        let closestFace = faces.min { distance($0, weight, isItalic) < distance($1, weight, isItalic) }
        guard let font = closestFace ?? UIFont(name: name, size: size) else {
            if missingNames.insert(name).inserted {
                print("[nativue] no font named \(name): add it to the app's resources, with font: true")
            }
            return nil
        }

        return font
    }

    /// The weight's difference, the style's counting more.
    private static func distance(_ font: UIFont, _ weight: UIFont.Weight, _ isItalic: Bool) -> CGFloat {
        let traits = font.fontDescriptor.object(forKey: .traits) as? [UIFontDescriptor.TraitKey: Any]
        let faceWeight = traits?[.weight] as? CGFloat ?? 0
        let isFaceItalic = font.fontDescriptor.symbolicTraits.contains(.traitItalic)

        return abs(faceWeight - weight.rawValue) + (isFaceItalic == isItalic ? 0 : 10)
    }
}
