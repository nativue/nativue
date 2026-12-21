@preconcurrency import AVFoundation
import Nativue
import UIKit

/// <CameraView>: an AVCaptureSession its layer previews, with an output for photos or videos (as `mode` says)
/// and one for codes. The session is set up and started on its own queue: starting it blocks.
final class NativueCameraView: UIView, PluginView, AVCaptureMetadataOutputObjectsDelegate {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }

    /// Past this, the zoom is only digital and too blurry to be of use.
    private static let maximumZoomFactor: CGFloat = 10
    private static let metadataTypesByBarcodeType: [String: AVMetadataObject.ObjectType] = {
        var types: [String: AVMetadataObject.ObjectType] = [
            "aztec": .aztec,
            "code39": .code39,
            "code93": .code93,
            "code128": .code128,
            "datamatrix": .dataMatrix,
            "ean8": .ean8,
            "ean13": .ean13,
            "itf14": .itf14,
            "pdf417": .pdf417,
            "qr": .qr,
            // iOS reads a UPC-A as the EAN-13 it is, with a leading 0.
            "upc_a": .ean13,
            "upc_e": .upce,
        ]

        if #available(iOS 15.4, *) { types["codabar"] = .codabar }

        return types
    }()

    private let sendEvent: PluginRegistry.SendEvent
    private let register: (Int, NativueCameraView) -> Void
    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "dev.nativue.camera.session")
    private let photoOutput = AVCapturePhotoOutput()
    private let movieOutput = AVCaptureMovieFileOutput()
    private let metadataOutput = AVCaptureMetadataOutput()
    private var observers: [NSObjectProtocol] = []
    /// On the main thread: the props, applied together once they're all in.
    private var settings = Settings()
    private var hasPendingChanges = false
    /// The photos and the recording under way: their outputs don't keep their delegates.
    private var captures: [NSObject] = []
    /// On the session queue.
    private var videoInput: AVCaptureDeviceInput?
    private var audioInput: AVCaptureDeviceInput?
    private var appliedSettings: Settings?

    private var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }

    private struct Settings: Equatable {
        var facing = AVCaptureDevice.Position.back
        var flash = AVCaptureDevice.FlashMode.off
        var torch = false
        var zoom: CGFloat = 0
        var isVideoMode = false
        var isActive = true
        var isInWindow = false
        var barcodeTypes: [String] = []
    }

    init(sendEvent: @escaping PluginRegistry.SendEvent, register: @escaping (Int, NativueCameraView) -> Void) {
        self.sendEvent = sendEvent
        self.register = register
        super.init(frame: .zero)

        backgroundColor = .black
        previewLayer.session = session
        previewLayer.videoGravity = .resizeAspectFill
        metadataOutput.setMetadataObjectsDelegate(self, queue: .main)
        observers = [
            NotificationCenter.default.addObserver(forName: .AVCaptureSessionDidStartRunning, object: session, queue: .main) { [weak self] _ in
                self?.sendEvent("ready", nil)
            },
            NotificationCenter.default.addObserver(forName: .AVCaptureSessionRuntimeError, object: session, queue: .main) { [weak self] notification in
                let error = notification.userInfo?[AVCaptureSessionErrorKey] as? Error

                self?.sendEvent("mounterror", ["message": error?.localizedDescription ?? "The camera stopped"])
            },
        ]
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    deinit {
        observers.forEach(NotificationCenter.default.removeObserver)

        let session = session

        sessionQueue.async { session.stopRunning() }
    }

    func setProp(_ key: String, value: Any?) {
        var next = settings

        switch key {
        case "cameraId":
            guard let id = value as? Int else { return }

            register(id, self)
            sendEvent("registered", nil)
            return
        case "facing": next.facing = value as? String == "front" ? .front : .back
        case "flash": next.flash = ["on": .on, "auto": .auto][value as? String ?? ""] ?? .off
        case "torch": next.torch = value as? Bool ?? false
        case "zoom": next.zoom = CGFloat((value as? NSNumber)?.doubleValue ?? 0)
        case "mode": next.isVideoMode = value as? String == "video"
        case "active": next.isActive = value as? Bool ?? true
        case "barcodeTypes": next.barcodeTypes = value as? [String] ?? []
        default: return
        }

        // A template's inline array is a new one on every render: the same types change nothing.
        guard next != settings else { return }

        settings = next
        scheduleChanges()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()

        settings.isInWindow = window != nil
        scheduleChanges()
    }

    override func layoutSubviews() {
        super.layoutSubviews()

        if let connection = previewLayer.connection, connection.isVideoOrientationSupported {
            connection.videoOrientation = videoOrientation
        }
    }

    private func scheduleChanges() {
        guard !hasPendingChanges else { return }

        hasPendingChanges = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }

            hasPendingChanges = false
            let settings = settings

            sessionQueue.async { [weak self] in self?.apply(settings) }
        }
    }

    // On the session queue.
    private func apply(_ settings: Settings) {
        guard settings != appliedSettings else { return }

        do {
            try configureSession(settings)
            appliedSettings = settings
        } catch {
            appliedSettings = nil
            if session.isRunning { session.stopRunning() }
            DispatchQueue.main.async { [weak self] in
                self?.sendEvent("mounterror", ["message": error.localizedDescription])
            }

            return
        }

        if settings.isActive && settings.isInWindow {
            if !session.isRunning { session.startRunning() }
        } else if session.isRunning {
            session.stopRunning()
        }

        // After it starts: a stopped session turns the torch off.
        if let device = videoInput?.device { configureDevice(device, settings) }
    }

    private func configureSession(_ settings: Settings) throws {
        session.beginConfiguration()
        defer { session.commitConfiguration() }

        if videoInput?.device.position != settings.facing {
            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: settings.facing) else {
                throw PluginError(code: "ERR_UNAVAILABLE", message: "This device has no camera")
            }
            guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
                throw PluginError(code: "ERR_PERMISSION_DENIED", message: "The camera permission isn't granted")
            }

            let input = try AVCaptureDeviceInput(device: device)

            videoInput.map(session.removeInput)
            videoInput = nil
            guard session.canAddInput(input) else {
                throw PluginError(code: "ERR_UNAVAILABLE", message: "The camera can't be used")
            }

            session.addInput(input)
            videoInput = input
        }

        // The microphone stays on while its input is there.
        if !settings.isVideoMode, let audioInput {
            session.removeInput(audioInput)
            self.audioInput = nil
        }

        let outputs: [AVCaptureOutput] = [settings.isVideoMode ? movieOutput : photoOutput]
            + (settings.barcodeTypes.isEmpty ? [] : [metadataOutput])
        let preset: AVCaptureSession.Preset = settings.isVideoMode ? .high : .photo

        // The other mode's output goes before the preset changes: .photo can't take a movie output.
        session.outputs.filter { !outputs.contains($0) }.forEach(session.removeOutput)
        if session.canSetSessionPreset(preset) { session.sessionPreset = preset }
        outputs.filter { !session.outputs.contains($0) && session.canAddOutput($0) }.forEach(session.addOutput)

        // The types are set once the output is in the session, which knows which it can read.
        if session.outputs.contains(metadataOutput) {
            let requested = Set(settings.barcodeTypes.compactMap { Self.metadataTypesByBarcodeType[$0] })

            metadataOutput.metadataObjectTypes = metadataOutput.availableMetadataObjectTypes.filter(requested.contains)
        }
    }

    private func configureDevice(_ device: AVCaptureDevice, _ settings: Settings) {
        guard (try? device.lockForConfiguration()) != nil else { return }

        device.videoZoomFactor = Self.zoomFactor(settings.zoom, for: device)
        if device.isTorchModeSupported(.on) { device.torchMode = settings.torch && session.isRunning ? .on : .off }
        device.unlockForConfiguration()
    }

    /// Linear in the width of what shows, as Android's: halfway shows half as much as at 0, give or take.
    private static func zoomFactor(_ zoom: CGFloat, for device: AVCaptureDevice) -> CGFloat {
        let minimum = device.minAvailableVideoZoomFactor
        let maximum = min(device.maxAvailableVideoZoomFactor, minimum * maximumZoomFactor)

        return 1 / (1 / minimum - zoom * (1 / minimum - 1 / maximum))
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
        for object in metadataObjects {
            guard let code = previewLayer.transformedMetadataObject(for: object) as? AVMetadataMachineReadableCodeObject,
                  let data = code.stringValue
            else { continue }

            let isUPCA = code.type == .ean13 && data.hasPrefix("0") && settings.barcodeTypes.contains("upc_a")
            let type = isUPCA ? "upc_a" : Self.metadataTypesByBarcodeType.first { $0.key != "upc_a" && $0.value == code.type }?.key
            guard let type, settings.barcodeTypes.contains(type) else { continue }

            sendEvent("barcodescanned", [
                "type": type,
                "data": isUPCA ? String(data.dropFirst()) : data,
                "bounds": [
                    "x": code.bounds.minX,
                    "y": code.bounds.minY,
                    "width": code.bounds.width,
                    "height": code.bounds.height,
                ],
                "cornerPoints": code.corners.map { ["x": $0.x, "y": $0.y] },
            ])
        }
    }

    func takePicture() async throws -> [String: Any] {
        guard !settings.isVideoMode else {
            throw PluginError(code: "ERR_UNAVAILABLE", message: "takePicture needs mode 'picture'")
        }
        try checkRunning()

        let delegate = PhotoDelegate()
        let orientation = videoOrientation
        let flash = settings.flash
        let isFront = settings.facing == .front

        captures.append(delegate)
        defer { captures.removeAll { $0 === delegate } }

        let data = try await delegate.capture { [photoOutput, sessionQueue] delegate in
            sessionQueue.async {
                let photoSettings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])

                if photoOutput.supportedFlashModes.contains(flash) { photoSettings.flashMode = flash }
                guard let connection = photoOutput.connection(with: .video), connection.isActive else {
                    return delegate.fail(Self.notReady)
                }

                Self.orient(connection, orientation, isMirrored: isFront)
                photoOutput.capturePhoto(with: photoSettings, delegate: delegate)
            }
        }

        return try CameraFiles.savePhoto(data)
    }

    func recordVideo(maxDuration: Double, mute: Bool) async throws -> [String: Any] {
        guard settings.isVideoMode else {
            throw PluginError(code: "ERR_UNAVAILABLE", message: "recordVideo needs mode 'video'")
        }
        // Set as it's asked for: the output says it's recording only once it starts, on the session queue.
        guard !captures.contains(where: { $0 is RecordingDelegate }) else {
            throw PluginError(code: "ERR_UNAVAILABLE", message: "This CameraView is already recording")
        }
        try checkRunning()

        let delegate = RecordingDelegate()
        let file = try CameraFiles.newFile(extension: "mov")
        let orientation = videoOrientation
        let isFront = settings.facing == .front

        captures.append(delegate)
        defer { captures.removeAll { $0 === delegate } }

        let video = try await delegate.record { [weak self, movieOutput, sessionQueue] delegate in
            sessionQueue.async {
                if !mute { self?.addAudioInput() }
                movieOutput.connection(with: .audio)?.isEnabled = !mute
                movieOutput.maxRecordedDuration = maxDuration > 0 ? CMTime(seconds: maxDuration, preferredTimescale: 600) : .invalid
                guard let connection = movieOutput.connection(with: .video), connection.isActive else {
                    return delegate.fail(Self.notReady)
                }

                Self.orient(connection, orientation, isMirrored: isFront)
                movieOutput.startRecording(to: file, recordingDelegate: delegate)
            }
        }

        return ["uri": video.absoluteString]
    }

    func stopRecording() {
        sessionQueue.async { [movieOutput] in movieOutput.stopRecording() }
    }

    /// On the session queue: added when it's first needed, so a camera that records nothing never turns the microphone on.
    private func addAudioInput() {
        guard audioInput == nil, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized,
              let microphone = AVCaptureDevice.default(for: .audio),
              let input = try? AVCaptureDeviceInput(device: microphone)
        else { return }

        session.beginConfiguration()
        if session.canAddInput(input) {
            session.addInput(input)
            audioInput = input
        }
        session.commitConfiguration()
    }

    private static let notReady = PluginError(code: "ERR_UNAVAILABLE", message: "The camera isn't running")

    private func checkRunning() throws {
        guard session.isRunning else { throw Self.notReady }
    }

    private var videoOrientation: AVCaptureVideoOrientation {
        switch window?.windowScene?.interfaceOrientation {
        case .landscapeLeft: .landscapeLeft
        case .landscapeRight: .landscapeRight
        case .portraitUpsideDown: .portraitUpsideDown
        default: .portrait
        }
    }

    /// Front camera photos and videos are mirrored, as the preview is.
    private static func orient(_ connection: AVCaptureConnection?, _ orientation: AVCaptureVideoOrientation, isMirrored: Bool) {
        guard let connection else { return }

        if connection.isVideoOrientationSupported { connection.videoOrientation = orientation }
        if connection.isVideoMirroringSupported {
            connection.automaticallyAdjustsVideoMirroring = false
            connection.isVideoMirrored = isMirrored
        }
    }
}

// Both delegates' continuation is set before the capture starts, and read once when it ends, on the output's queue.
private final class PhotoDelegate: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    private var continuation: CheckedContinuation<Data, Error>?

    func capture(_ start: @escaping (PhotoDelegate) -> Void) async throws -> Data {
        try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            start(self)
        }
    }

    func fail(_ error: Error) {
        continuation?.resume(throwing: error)
        continuation = nil
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        if let data = photo.fileDataRepresentation(), error == nil {
            continuation?.resume(returning: data)
        } else {
            continuation?.resume(throwing: error ?? PluginError(code: "ERR_UNAVAILABLE", message: "The photo wasn't taken"))
        }
        continuation = nil
    }
}

private final class RecordingDelegate: NSObject, AVCaptureFileOutputRecordingDelegate, @unchecked Sendable {
    private var continuation: CheckedContinuation<URL, Error>?

    func record(_ start: @escaping (RecordingDelegate) -> Void) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            start(self)
        }
    }

    func fail(_ error: Error) {
        continuation?.resume(throwing: error)
        continuation = nil
    }

    // Reaching maxDuration, or the session stopping, ends it with an error that says it was saved.
    func fileOutput(_ output: AVCaptureFileOutput, didFinishRecordingTo outputFileURL: URL, from connections: [AVCaptureConnection], error: Error?) {
        let isSaved = error == nil || (error as NSError?)?.userInfo[AVErrorRecordingSuccessfullyFinishedKey] as? Bool == true

        if isSaved {
            continuation?.resume(returning: outputFileURL)
        } else {
            continuation?.resume(throwing: error!)
        }
        continuation = nil
    }
}

/// Photos and videos in the app's caches.
private enum CameraFiles {
    private static let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("nativue-camera", isDirectory: true)

    static func newFile(extension fileExtension: String) throws -> URL {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

        return directory.appendingPathComponent(UUID().uuidString).appendingPathExtension(fileExtension)
    }

    /// Its size as shown: EXIF orientations 5 to 8 turn it a quarter.
    static func savePhoto(_ data: Data) throws -> [String: Any] {
        let file = try newFile(extension: "jpg")

        try data.write(to: file)

        let properties = CGImageSourceCreateWithData(data as CFData, nil)
            .flatMap { CGImageSourceCopyPropertiesAtIndex($0, 0, nil) as? [CFString: Any] } ?? [:]
        let width = properties[kCGImagePropertyPixelWidth] as? Int ?? 0
        let height = properties[kCGImagePropertyPixelHeight] as? Int ?? 0
        let isTurned = (5...8).contains(properties[kCGImagePropertyOrientation] as? Int ?? 1)

        return ["uri": file.absoluteString, "width": isTurned ? height : width, "height": isTurned ? width : height]
    }
}
