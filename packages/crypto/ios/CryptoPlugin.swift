import CryptoKit
import Foundation
import Nativue

/// Crypto (src/index.ts).
public final class CryptoPlugin: NativuePlugin {
    public init() {}

    public func register(in registry: PluginRegistry) {
        registry.addFunction("crypto.randomUUID") { _ in
            UUID().uuidString.lowercased()
        }

        registry.addFunction("crypto.sha256") { arguments in
            let digest = SHA256.hash(data: Data((arguments[0] as? String ?? "").utf8))

            return digest.map { String(format: "%02x", $0) }.joined()
        }
    }
}
