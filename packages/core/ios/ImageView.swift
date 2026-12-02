import CryptoKit
import UIKit
import yoga

/// Image view behind <Image>. Loads `source` (an http(s) or data: url). With `cache` "disk" (the default),
/// downloads are kept on disk and decoded images in memory; "memory" keeps only the decoded images, so
/// one that comes back on screen (a list row) shows at once; "none" keeps nothing.
/// A picture is decoded no bigger than the view shows it, so a 12-megapixel photo in a thumbnail takes
/// the thumbnail's memory, not 48 MB. Its size in points stays the picture's own, a point per pixel.
final class ImageView: UIImageView {
    static let resizeModes: [String: UIView.ContentMode] = [
        "cover": .scaleAspectFill,
        "contain": .scaleAspectFit,
        "stretch": .scaleToFill,
        "center": .center,
    ]

    /// NSCache also empties itself when memory runs low.
    private static let decodedImages: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.totalCostLimit = decodedImagesByteLimit

        return cache
    }()

    private static let decodedImagesByteLimit = 64 * 1024 * 1024

    /// The last image decoded for each source, while something still holds it: a view whose source changes
    /// back shows it at once, whatever size it was decoded for, and loads one that fits if it needs to.
    private static let latestImages = NSMapTable<NSString, UIImage>.strongToWeakObjects()

    /// Its own cache only: URLCache would keep a second copy of each download.
    private static let session = URLSession(configuration: {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil

        return configuration
    }())

    /// The image changed, and with it the size the view measures.
    var onImageChange: (() -> Void)?

    /// "disk", "memory" or "none". Read once loading starts, so it applies even when set after `source`.
    var cachePolicy = "disk"

    override var contentMode: UIView.ContentMode {
        didSet { setNeedsLayout() }
    }

    private var source: String?
    private var requestedTarget: DecodeTarget?
    private var loadingTask: Task<Void, Never>?

    override init(frame: CGRect) {
        super.init(frame: frame)

        contentMode = .scaleAspectFill // resizeMode defaults to "cover"
        clipsToBounds = true
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    /// A picture in memory shows at once, so the first layout already has its size. Loading starts at the
    /// next layout pass, when the view, without the previous picture, knows the size to decode this one for.
    func load(_ source: String?) {
        guard source != self.source else { return }

        loadingTask?.cancel()
        loadingTask = nil
        self.source = source
        requestedTarget = nil
        show(source.flatMap { Self.latestImage(for: $0, cachePolicy: cachePolicy) })
        setNeedsLayout()
    }

    /// Also loads an image that fits when the view's size changed past what the shown one was decoded for,
    /// once the current load is done: a view resizing on every frame doesn't load the picture on every frame.
    override func layoutSubviews() {
        super.layoutSubviews()

        guard let source, loadingTask == nil else { return }

        let target = currentTarget()

        if target == requestedTarget || image?.fits(target) == true { return }

        start(source, for: target)
    }

    private func currentTarget() -> DecodeTarget {
        DecodeTarget(viewSize: bounds.size, scale: window?.screen.scale ?? UIScreen.main.scale, contentMode: contentMode)
    }

    private func start(_ source: String, for target: DecodeTarget) {
        requestedTarget = target

        if let cachedImage = Self.cachedImage(for: source, fitting: target, cachePolicy: cachePolicy) { return show(cachedImage) }
        guard let url = URL(string: source) else { return show(nil) }

        // An image of the same picture that fits replaces the one shown when it's ready.
        loadingTask = Task { [weak self] in
            guard let cachePolicy = self?.cachePolicy else { return }

            let image = await Self.image(for: source, from: url, fitting: target, cachePolicy: cachePolicy)

            guard !Task.isCancelled, let self else { return }

            loadingTask = nil
            if let image { show(image) }
            // The view may have changed size while this loaded.
            setNeedsLayout()
        }
    }

    /// An image as <Image> loads it, whole, as packages size it by its pixels: from memory, the disk cache or
    /// its url, then kept as `cachePolicy` says.
    static func image(for source: String, cachePolicy: String = "disk") async -> UIImage? {
        let target = DecodeTarget.whole

        if let cachedImage = cachedImage(for: source, fitting: target, cachePolicy: cachePolicy) { return cachedImage }
        guard let url = URL(string: source) else { return nil }

        return await image(for: source, from: url, fitting: target, cachePolicy: cachePolicy)
    }

    private static func cachedImage(for source: String, fitting target: DecodeTarget, cachePolicy: String) -> UIImage? {
        guard cachePolicy != "none" else { return nil }

        return decodedImages.object(forKey: target.cacheKey(for: source))
    }

    private static func latestImage(for source: String, cachePolicy: String) -> UIImage? {
        guard cachePolicy != "none" else { return nil }

        return latestImages.object(forKey: source as NSString)
    }

    private static func image(for source: String, from url: URL, fitting target: DecodeTarget, cachePolicy: String) async -> UIImage? {
        let cachedData = cachePolicy == "disk" ? await Task.detached { ImageDiskCache.data(for: source) }.value : nil
        let downloadedData = cachedData == nil ? await download(source, from: url) : nil
        guard
            let data = cachedData ?? downloadedData,
            let image = await Task.detached(operation: { await decode(data, fitting: target) }).value
        else { return nil }

        store(image, downloadedData: downloadedData, source: source, target: target, cachePolicy: cachePolicy)

        return image
    }

    /// Off the main thread. A picture the target needs whole (or whose size ImageIO can't tell) decodes as
    /// before; a bigger one, straight to the target's size, turned upright as its EXIF orientation says.
    private nonisolated static func decode(_ data: Data, fitting target: DecodeTarget) async -> UIImage? {
        guard
            let imageSource = CGImageSourceCreateWithData(data as CFData, nil),
            let naturalSize = orientedPixelSize(of: imageSource)
        else { return await UIImage(data: data)?.byPreparingForDisplay() }

        let scaleFactor = target.scaleFactor(forNaturalSize: naturalSize)

        if scaleFactor >= 1 { return await UIImage(data: data)?.byPreparingForDisplay() }

        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: ceil(max(naturalSize.width, naturalSize.height) * scaleFactor),
        ] as CFDictionary
        guard let thumbnail = CGImageSourceCreateThumbnailAtIndex(imageSource, 0, options) else {
            return await UIImage(data: data)?.byPreparingForDisplay()
        }

        // Fewer pixels per point, so its size in points stays the picture's.
        return UIImage(cgImage: thumbnail, scale: CGFloat(thumbnail.width) / naturalSize.width, orientation: .up)
    }

    /// Width and height as shown: EXIF orientations 5 to 8 turn the picture a quarter.
    private nonisolated static func orientedPixelSize(of imageSource: CGImageSource) -> CGSize? {
        guard
            let properties = CGImageSourceCopyPropertiesAtIndex(imageSource, 0, nil) as? [CFString: Any],
            let width = properties[kCGImagePropertyPixelWidth] as? CGFloat,
            let height = properties[kCGImagePropertyPixelHeight] as? CGFloat
        else { return nil }

        let orientation = properties[kCGImagePropertyOrientation] as? UInt32 ?? 1

        return orientation >= 5 ? CGSize(width: height, height: width) : CGSize(width: width, height: height)
    }

    /// A big image decoded for a view isn't kept: it would push out many small ones, like a list's. A package's
    /// whole one is, as before.
    private static func store(_ image: UIImage, downloadedData: Data?, source: String, target: DecodeTarget, cachePolicy: String) {
        guard cachePolicy != "none" else { return }

        let byteCount = byteCount(of: image)

        latestImages.setObject(image, forKey: source as NSString)
        if target == .whole || byteCount <= decodedImagesByteLimit / 4 {
            decodedImages.setObject(image, forKey: target.cacheKey(for: source), cost: byteCount)
        }

        guard cachePolicy == "disk", let downloadedData, !isInMemory(source) else { return }
        Task.detached(priority: .utility) { ImageDiskCache.store(downloadedData, for: source) }
    }

    /// Without a width or height, the image takes its own size, a pixel per point; given one of them, the
    /// other follows its aspect ratio, as on the web.
    func measuredSize(width: Float, widthMode: YGMeasureMode, height: Float, heightMode: YGMeasureMode) -> YGSize {
        let naturalWidth = Float(image?.size.width ?? 0)
        let naturalHeight = Float(image?.size.height ?? 0)
        let maxWidth = widthMode == .undefined ? .infinity : width
        let maxHeight = heightMode == .undefined ? .infinity : height

        if widthMode == .exactly && heightMode == .exactly { return YGSize(width: width, height: height) }
        if naturalWidth == 0 || naturalHeight == 0 {
            return YGSize(width: widthMode == .exactly ? width : 0, height: heightMode == .exactly ? height : 0)
        }

        let aspectRatio = naturalWidth / naturalHeight
        if widthMode == .exactly { return YGSize(width: width, height: min(width / aspectRatio, maxHeight)) }
        if heightMode == .exactly { return YGSize(width: min(height * aspectRatio, maxWidth), height: height) }

        let scale = min(1, maxWidth / naturalWidth, maxHeight / naturalHeight)

        return YGSize(width: naturalWidth * scale, height: naturalHeight * scale)
    }

    private func show(_ nextImage: UIImage?) {
        guard nextImage !== image else { return }

        image = nextImage
        onImageChange?()
    }

    /// A blob: URL's bytes are in the BlobStore; URLSession reads data: URLs itself.
    private static func download(_ source: String, from url: URL) async -> Data? {
        if source.hasPrefix("blob:") { return BlobStore.shared.data(forURL: source) }

        return try? await session.data(from: url).0
    }

    /// data: and blob: images are already on the device: nothing to keep on disk.
    private static func isInMemory(_ source: String) -> Bool {
        source.hasPrefix("data:") || source.hasPrefix("blob:")
    }

    private static func byteCount(of image: UIImage) -> Int {
        guard let cgImage = image.cgImage else { return 0 }

        return cgImage.bytesPerRow * cgImage.height
    }
}

/// The pixels an image needs to look sharp in a view: its size times the screen's scale, and how the
/// picture fills it. A view without a size yet (one that takes the picture's) gets the screen's.
struct DecodeTarget: Equatable, Sendable {
    static let whole = DecodeTarget(pixelSize: .zero, fills: false, keepsNaturalSize: true)

    /// No bigger than the screen's longest side, whatever its shape.
    @MainActor
    static var screen: DecodeTarget {
        let screen = UIScreen.main
        let longestSide = max(screen.nativeBounds.width, screen.nativeBounds.height)

        return DecodeTarget(pixelSize: CGSize(width: longestSide, height: longestSide), fills: false, keepsNaturalSize: false)
    }

    let pixelSize: CGSize
    /// Covered (cover, stretch) rather than fitted (contain).
    let fills: Bool
    /// center shows the picture at its own size, and packages size things by its pixels.
    let keepsNaturalSize: Bool

    init(pixelSize: CGSize, fills: Bool, keepsNaturalSize: Bool) {
        self.pixelSize = pixelSize
        self.fills = fills
        self.keepsNaturalSize = keepsNaturalSize
    }

    @MainActor
    /// With one side only (a column stretches an image that takes the picture's size), fitted to it.
    init(viewSize: CGSize, scale: CGFloat, contentMode: UIView.ContentMode) {
        if viewSize.width == 0 && viewSize.height == 0 {
            self = .screen

            return
        }

        if viewSize.width == 0 || viewSize.height == 0 {
            let side = { (length: CGFloat) in length == 0 ? CGFloat.infinity : ceil(length * scale) }

            self.init(pixelSize: CGSize(width: side(viewSize.width), height: side(viewSize.height)), fills: false, keepsNaturalSize: false)

            return
        }

        self.init(
            pixelSize: CGSize(width: ceil(viewSize.width * scale), height: ceil(viewSize.height * scale)),
            fills: contentMode != .scaleAspectFit,
            keepsNaturalSize: contentMode == .center
        )
    }

    /// How much to shrink a picture of naturalSize pixels: 1 or more keeps it whole.
    func scaleFactor(forNaturalSize naturalSize: CGSize) -> CGFloat {
        if keepsNaturalSize { return 1 }

        let widthRatio = pixelSize.width / naturalSize.width
        let heightRatio = pixelSize.height / naturalSize.height

        return fills ? max(widthRatio, heightRatio) : min(widthRatio, heightRatio)
    }

    func cacheKey(for source: String) -> NSString {
        "\(source) \(pixelSize.width)x\(pixelSize.height) \(fills) \(keepsNaturalSize)" as NSString
    }
}

private extension UIImage {
    /// Enough pixels for the target, and at most twice as many on a side: a small view doesn't hold on to an
    /// image decoded for a big one. Its size in points is the picture's in pixels; sides are compared by the
    /// longest, as a picture decoded whole may still be turned by its EXIF orientation.
    func fits(_ target: DecodeTarget) -> Bool {
        guard let cgImage else { return true }

        let neededSide = max(size.width, size.height) * min(1, target.scaleFactor(forNaturalSize: size))
        let side = CGFloat(max(cgImage.width, cgImage.height))

        // A rounded layout can ask for a pixel or two more: not worth decoding again.
        return side >= (neededSide * 0.98).rounded(.down) && side <= neededSide * 2
    }
}

/// An image loaded and cached as <Image> does it, whole: for a package's views.
public func loadImage(_ source: String) async -> UIImage? {
    await ImageView.image(for: source)
}

/// Downloaded images by url, in the system's caches folder, which iOS may empty when storage runs low. Past
/// its limit, the images used least recently go first.
private enum ImageDiskCache {
    static let maxByteCount = 100 * 1024 * 1024

    private static let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("nativue-images", isDirectory: true)

    static func data(for source: String) -> Data? {
        let file = fileURL(for: source)
        guard let data = try? Data(contentsOf: file) else { return nil }

        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: file.path)

        return data
    }

    static func store(_ data: Data, for source: String) {
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? data.write(to: fileURL(for: source), options: .atomic)
        trim()
    }

    private static func fileURL(for source: String) -> URL {
        let hash = SHA256.hash(data: Data(source.utf8)).map { String(format: "%02x", $0) }.joined()

        return directory.appendingPathComponent(hash)
    }

    private static func trim() {
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .fileSizeKey]
        guard let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys)) else { return }

        let entries = files.compactMap { file -> (file: URL, usedAt: Date, size: Int)? in
            guard let values = try? file.resourceValues(forKeys: keys) else { return nil }

            return (file, values.contentModificationDate ?? .distantPast, values.fileSize ?? 0)
        }
        var totalSize = entries.reduce(0) { $0 + $1.size }

        for entry in entries.sorted(by: { $0.usedAt < $1.usedAt }) where totalSize > maxByteCount {
            try? FileManager.default.removeItem(at: entry.file)
            totalSize -= entry.size
        }
    }
}
