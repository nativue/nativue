package dev.nativue.crypto

import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry
import java.security.MessageDigest
import java.util.UUID

/** Crypto (src/index.ts). */
class CryptoPlugin : NativuePlugin {
    override fun register(registry: PluginRegistry) {
        registry.addFunction("crypto.randomUUID") { _ -> UUID.randomUUID().toString() }

        registry.addFunction("crypto.sha256") { arguments ->
            val digest = MessageDigest.getInstance("SHA-256").digest((arguments[0] as String).toByteArray())

            digest.joinToString("") { "%02x".format(it) }
        }
    }
}
