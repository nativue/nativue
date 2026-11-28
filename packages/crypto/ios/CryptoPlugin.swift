import CryptoKit
import Foundation
import Nativue

/// Crypto (src/index.ts).
public final class CryptoPlugin: NativuePlugin {
    public init() {}

    public func register(in registry: PluginRegistry) {
        registry.addFunction("crypto.randomUUID") { arguments in
            let version = (arguments.first as? NSNumber)?.intValue ?? 4
            let uuid = version == 7 ? Self.uuidVersion7() : UUID()

            return uuid.uuidString.lowercased()
        }

        registry.addFunction("crypto.sha256") { arguments in
            let digest = SHA256.hash(data: Data((arguments[0] as? String ?? "").utf8))

            return digest.map { String(format: "%02x", $0) }.joined()
        }
    }

    /// RFC 9562: 48 bits of Unix time in milliseconds, the version and variant bits, the rest random.
    private static func uuidVersion7() -> UUID {
        // A version 4 UUID's bytes are already from the secure random generator.
        var bytes = withUnsafeBytes(of: UUID().uuid) { Array($0) }
        let milliseconds = UInt64(Date().timeIntervalSince1970 * 1000)

        for index in 0..<6 {
            bytes[index] = UInt8(truncatingIfNeeded: milliseconds >> (40 - 8 * index))
        }
        bytes[6] = 0x70 | (bytes[6] & 0x0F)
        bytes[8] = 0x80 | (bytes[8] & 0x3F)

        return NSUUID(uuidBytes: bytes) as UUID
    }
}
