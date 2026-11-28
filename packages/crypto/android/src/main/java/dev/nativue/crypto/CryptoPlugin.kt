package dev.nativue.crypto

import dev.nativue.NativuePlugin
import dev.nativue.PluginRegistry
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID

/** Crypto (src/index.ts). */
class CryptoPlugin : NativuePlugin {
    private val random = SecureRandom()

    override fun register(registry: PluginRegistry) {
        registry.addFunction("crypto.randomUUID") { arguments ->
            val version = (arguments.firstOrNull() as? Number)?.toInt() ?: 4
            val uuid = if (version == 7) uuidVersion7() else UUID.randomUUID()

            uuid.toString()
        }

        registry.addFunction("crypto.sha256") { arguments ->
            val digest = MessageDigest.getInstance("SHA-256").digest((arguments[0] as String).toByteArray())

            digest.joinToString("") { "%02x".format(it) }
        }
    }

    /** RFC 9562: 48 bits of Unix time in milliseconds, the version and variant bits, the rest random. */
    private fun uuidVersion7(): UUID {
        val bytes = ByteArray(16).also(random::nextBytes)
        val milliseconds = System.currentTimeMillis()

        for (index in 0 until 6) bytes[index] = (milliseconds shr (40 - 8 * index)).toByte()
        bytes[6] = (0x70 or (bytes[6].toInt() and 0x0F)).toByte()
        bytes[8] = (0x80 or (bytes[8].toInt() and 0x3F)).toByte()

        val buffer = ByteBuffer.wrap(bytes)

        return UUID(buffer.long, buffer.long)
    }
}
