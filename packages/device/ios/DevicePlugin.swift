import Foundation
import Nativue

/// Device (src/index.ts): the app's Info.plist and the hardware's model.
public final class DevicePlugin: NativuePlugin {
    public init() {}

    public func register(in registry: PluginRegistry) {
        registry.addFunction("device.info") { _ in
            let info = Bundle.main.infoDictionary ?? [:]

            return [
                "appVersion": info["CFBundleShortVersionString"] as? String ?? "",
                "buildNumber": info["CFBundleVersion"] as? String ?? "",
                "applicationId": Bundle.main.bundleIdentifier ?? "",
                "manufacturer": "Apple",
                "model": Self.modelIdentifier(),
                "isEmulator": Self.isSimulator,
            ]
        }
    }

    #if targetEnvironment(simulator)
    private static let isSimulator = true
    #else
    private static let isSimulator = false
    #endif

    /// "iPhone17,1". The simulator's own hardware is the Mac's: it names the model it simulates instead.
    private static func modelIdentifier() -> String {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }

        var system = utsname()

        uname(&system)

        return withUnsafeBytes(of: &system.machine) { bytes in
            String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
        }
    }
}
