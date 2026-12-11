import AVFoundation
import Nativue
import UIKit

/// <CameraView> (src/index.ts), the commands its methods send to the view whose component gave it that id,
/// and the camera's and microphone's permissions.
public final class CameraPlugin: NativuePlugin {
    /// On the main thread.
    private let camerasById = NSMapTable<NSNumber, NativueCameraView>.strongToWeakObjects()

    public init() {}

    public func register(in registry: PluginRegistry) {
        registry.addView("CameraView") { [unowned self] sendEvent in
            NativueCameraView(sendEvent: sendEvent) { [unowned self] id, camera in
                camerasById.setObject(camera, forKey: id as NSNumber)
            }
        }

        registry.addAsyncFunction("camera.takePicture") { [unowned self] arguments in
            try await camera(arguments[0]).takePicture()
        }

        registry.addAsyncFunction("camera.recordVideo") { [unowned self] arguments in
            let camera = try await camera(arguments[0])

            return try await camera.recordVideo(maxDuration: (arguments[1] as! NSNumber).doubleValue, mute: arguments[2] as! Bool)
        }

        registry.addAsyncFunction("camera.stopRecording") { [unowned self] arguments in
            try await camera(arguments[0]).stopRecording()

            return nil
        }

        addPermission(for: .video, named: "camera.getPermission", "camera.requestPermission", in: registry)
        addPermission(for: .audio, named: "camera.getMicrophonePermission", "camera.requestMicrophonePermission", in: registry)
    }

    private func addPermission(for mediaType: AVMediaType, named get: String, _ request: String, in registry: PluginRegistry) {
        registry.addAsyncFunction(get) { _ in Self.permission(for: mediaType) }

        registry.addAsyncFunction(request) { _ in
            _ = await AVCaptureDevice.requestAccess(for: mediaType)

            return Self.permission(for: mediaType)
        }
    }

    @MainActor
    private func camera(_ id: Any) throws -> NativueCameraView {
        guard let camera = camerasById.object(forKey: (id as! NSNumber)) else {
            throw PluginError(code: "ERR_UNAVAILABLE", message: "That CameraView isn't on screen")
        }

        return camera
    }

    private static func permission(for mediaType: AVMediaType) -> [String: Any] {
        switch AVCaptureDevice.authorizationStatus(for: mediaType) {
        case .authorized: permissionResponse(.granted)
        case .notDetermined: permissionResponse(.undetermined)
        default: permissionResponse(.denied)
        }
    }
}
