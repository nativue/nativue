package dev.nativue

import android.content.Context
import android.net.Uri
import android.util.Base64
import android.webkit.CookieManager
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.SocketTimeoutException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import okhttp3.Call
import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okio.BufferedSink

/**
 * HTTP requests for XMLHttpRequest and fetch, each on its own thread with OkHttp: any method, HTTP/2,
 * pooled connections.
 * Their progress comes back as events (see NetworkEventPayloads in types.ts), which the Bridge hands to
 * JS's __networkEvent. Mirrors ios/Networking.swift.
 */
class Networking(
    private val context: Context,
    private val blobStore: BlobStore,
    private val onEvent: (owner: JavaScriptRuntime?, requestId: Int, eventName: String, payload: Map<String, Any?>) -> Unit,
) {
    private class Request(val id: Int, val owner: JavaScriptRuntime?, query: Map<*, *>) {
        /** 'text', 'bytes' or 'blob'. */
        val responseType = query["responseType"] as? String ?: "text"
        val incrementalUpdates = query["incrementalUpdates"] == true
        val streamsText = incrementalUpdates && responseType == "text"
        val withCredentials = query["withCredentials"] != false

        @Volatile var aborted = false
        @Volatile var call: Call? = null

        /** The body so far; after streamResponse, each chunk goes to JS instead. Guarded by the request. */
        val bytes = ByteArrayOutputStream()
        var streamsBytes = false
    }

    /** What a request sends, read as it uploads; a length of -1 when unknown. */
    private class Body(
        val length: Long,
        val contentType: String? = null,
        val temporaryFile: File? = null,
        val open: () -> InputStream,
    )

    private val requestsById = ConcurrentHashMap<Int, Request>()

    /** The system's, shared with WebViews and kept on disk. Null on a device without a WebView. */
    private val cookies by lazy { runCatching { CookieManager.getInstance() }.getOrNull() }

    // One client, so connections are pooled. No timeouts unless the request sets one, as HttpURLConnection had.
    // Redirects and cookies are this class's (perform): OkHttp's own would turn a DELETE into a GET on a 302
    // and drop SameSite from cookies.
    private val client by lazy {
        OkHttpClient.Builder()
            .connectTimeout(0, TimeUnit.MILLISECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .writeTimeout(0, TimeUnit.MILLISECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }

    /** The system's user agent ("Dalvik/2.1.0 (Linux; ...)"), which HttpURLConnection sent, not okhttp's. */
    private val userAgent = System.getProperty("http.agent").orEmpty()

    fun send(requestId: Int, query: Map<*, *>, owner: JavaScriptRuntime?) {
        val request = Request(requestId, owner, query)
        requestsById[requestId] = request

        thread {
            runCatching { perform(request, query) }.onFailure { error ->
                val failure = mapOf("error" to (error.message ?: error.toString()), "timedOut" to (error is SocketTimeoutException))
                emit(request, "complete", failure)
            }
            requestsById.remove(requestId, request)
        }
    }

    /** JS has already settled the request: nothing more is reported for it. */
    fun abort(requestId: Int) {
        requestsById.remove(requestId)?.let(::cancel)
    }

    /**
     * fetch's `response.body`: the bytes in so far, then each chunk as it arrives. Nothing to do once the
     * request has ended: its `data` is on its way.
     */
    fun streamResponse(requestId: Int) {
        val request = requestsById[requestId] ?: return

        synchronized(request) {
            request.streamsBytes = true
            if (request.bytes.size() > 0) emit(request, "chunk", mapOf("data" to request.bytes.toByteArray()))
            request.bytes.reset()
        }
    }

    /** On reload: the requests' JS is gone. */
    fun abortAll() {
        requestsById.values.forEach(::cancel)
        requestsById.clear()
    }

    private fun cancel(request: Request) {
        request.aborted = true
        request.call?.cancel()
    }

    private fun emit(request: Request, eventName: String, payload: Map<String, Any?>) {
        if (!request.aborted) onEvent(request.owner, request.id, eventName, payload)
    }

    private fun perform(request: Request, query: Map<*, *>) {
        val body = (query["body"] as? Map<*, *>)?.let(::body)

        try {
            perform(request, query, body)
        } finally {
            body?.temporaryFile?.delete()
        }
    }

    /**
     * Follows redirects itself, like a browser: each hop's cookies are kept and sent, Authorization goes only
     * to the first origin, and only a 303, or a 301/302 after a POST, becomes a GET without the body.
     */
    private fun perform(request: Request, query: Map<*, *>, body: Body?) {
        val client = client(query)
        val firstUrl = (query["url"] as String).toHttpUrl()
        var url = firstUrl
        var method = query["method"] as? String ?: "GET"
        var sentBody = body

        if (!HTTP_TOKEN.matches(method)) throw IOException("invalid method: $method")
        repeat(MAX_REDIRECTS + 1) {
            val headers = headers(request, query["headers"] as? Map<*, *>, url, url.sameOrigin(firstUrl), sentBody)
            val call = client.newCall(
                okhttp3.Request.Builder()
                    .url(url)
                    .headers(headers)
                    .method(method, requestBody(request, method, sentBody))
                    .build(),
            )

            request.call = call
            if (request.aborted) throw IOException("aborted")

            val response = call.execute()
            val nextUrl = response.header("Location")?.let(url::resolve)

            if (request.withCredentials) storeCookies(response)
            if (response.code !in REDIRECT_STATUSES || nextUrl == null) return response.use { respond(request, it) }

            response.close()
            url = nextUrl
            if (response.code == 303 || (response.code != 307 && response.code != 308 && method == "POST")) {
                method = "GET"
                sentBody = null
            }
        }
        throw IOException("too many redirects")
    }

    /** The shared client, with the request's own timeout. */
    private fun client(query: Map<*, *>): OkHttpClient {
        val timeout = (query["timeout"] as? Number)?.toLong() ?: 0
        if (timeout == 0L) return client

        return client.newBuilder()
            .connectTimeout(timeout, TimeUnit.MILLISECONDS)
            .readTimeout(timeout, TimeUnit.MILLISECONDS)
            .writeTimeout(timeout, TimeUnit.MILLISECONDS)
            .build()
    }

    /**
     * As HttpURLConnection sent them: values outside ASCII taken, line breaks refused (they would add headers
     * of their own), the system's user agent, the system's cookies, and a form's type for a body without one.
     */
    private fun headers(request: Request, headers: Map<*, *>?, url: HttpUrl, isFirstOrigin: Boolean, body: Body?): Headers {
        val builder = Headers.Builder()

        for ((name, value) in headers.orEmpty()) {
            val text = value.toString()

            if (text.any { it == '\r' || it == '\n' || it == '\u0000' }) throw IOException("invalid value for header $name")
            if (!isFirstOrigin && name.toString().equals("Authorization", ignoreCase = true)) continue
            builder.addUnsafeNonAscii(name.toString(), text)
        }
        if (builder["User-Agent"] == null && userAgent.isNotEmpty()) builder.add("User-Agent", userAgent)
        if (body != null && body.contentType == null && builder["Content-Type"] == null) {
            builder.add("Content-Type", "application/x-www-form-urlencoded")
        }
        if (request.withCredentials) cookies?.getCookie(url.toString())?.let { builder.set("Cookie", it) }

        return builder.build()
    }

    private fun HttpUrl.sameOrigin(other: HttpUrl) = scheme == other.scheme && host == other.host && port == other.port

    // The raw headers, so the system keeps every attribute (SameSite, Partitioned) and any value.
    private fun storeCookies(response: Response) {
        val cookies = cookies ?: return
        val url = response.request.url.toString()

        response.headers("Set-Cookie").forEach { cookies.setCookie(url, it) }
        cookies.flush()
    }

    /**
     * OkHttp wants a body for POST, PUT and PATCH (an empty one when there's none, as HttpURLConnection
     * sent) and none for GET and HEAD (a browser leaves it out too).
     */
    private fun requestBody(request: Request, method: String, body: Body?): RequestBody? = when {
        method in METHODS_WITHOUT_BODY -> null
        body != null -> UploadBody(request, body)
        method in METHODS_WITH_BODY -> ByteArray(0).toRequestBody()
        else -> null
    }

    private fun respond(request: Request, response: Response) {
        val headers = response.headers.names().associateWith { response.headers.values(it).joinToString(", ") }
        emit(request, "response", mapOf("status" to response.code, "headers" to headers, "url" to response.request.url.toString()))

        val body = response.body ?: return emit(request, "complete", mapOf("error" to null, "timedOut" to false))
        download(request, CountingInputStream(body.byteStream()), body.contentLength(), response.header("Content-Type"))
        emit(request, "complete", mapOf("error" to null, "timedOut" to false))
    }

    /** What to send, or null for none. */
    private fun body(body: Map<*, *>): Body? {
        (body["string"] as? String)?.let { return bytesBody(it.toByteArray()) }
        (body["bytes"] as? ByteArray)?.let { return bytesBody(it) }
        (body["blob"] as? Map<*, *>)?.let { return bytesBody(blobBytes(it)) }
        (body["uri"] as? String)?.let { uri -> return Body(-1) { openUri(uri) } }

        val parts = (body["formData"] as? List<*>)?.filterIsInstance<Map<*, *>>() ?: return null
        val boundary = "nativue-${UUID.randomUUID()}"
        val file = writeMultipartBody(parts, boundary)

        return Body(file.length(), "multipart/form-data; boundary=$boundary", file) { file.inputStream() }
    }

    private fun bytesBody(bytes: ByteArray) = Body(bytes.size.toLong()) { bytes.inputStream() }

    /**
     * Read as it's sent, in chunks, so `xhr.upload.onprogress` can follow and a large file never sits in
     * memory. Without a type of its own (multipart's), the request's Content-Type header stays.
     */
    private inner class UploadBody(private val request: Request, private val body: Body) : RequestBody() {
        override fun contentType(): MediaType? = body.contentType?.toMediaTypeOrNull()

        override fun contentLength(): Long = body.length

        // Never sent again on its own (OkHttp retries after a 408 or a dropped connection): an order isn't
        // placed twice, and upload progress doesn't start over.
        override fun isOneShot(): Boolean = true

        override fun writeTo(sink: BufferedSink) {
            var loaded = 0L

            body.open().use { input ->
                val buffer = ByteArray(CHUNK_SIZE)
                while (true) {
                    val length = input.read(buffer)
                    if (length < 0) break
                    sink.write(buffer, 0, length)
                    loaded += length
                    emit(request, "uploadprogress", mapOf("loaded" to loaded, "total" to body.length))
                }
            }
        }
    }

    private fun download(request: Request, stream: CountingInputStream, expectedLength: Long, contentType: String?) {
        fun progress() = mapOf("loaded" to stream.count, "total" to expectedLength)

        if (request.streamsText) {
            // The reader keeps a character split between chunks for the next one.
            InputStreamReader(stream, Charsets.UTF_8).use { reader ->
                val buffer = CharArray(CHUNK_SIZE)
                while (true) {
                    val length = reader.read(buffer)
                    if (length < 0) break
                    emit(request, "incrementaldata", progress() + ("text" to String(buffer, 0, length)))
                }
            }
            return
        }

        stream.use {
            val buffer = ByteArray(CHUNK_SIZE)
            while (true) {
                val length = it.read(buffer)
                if (length < 0) break
                synchronized(request) {
                    if (request.streamsBytes) emit(request, "chunk", mapOf("data" to buffer.copyOf(length)))
                    else request.bytes.write(buffer, 0, length)
                }
                if (request.incrementalUpdates) emit(request, "progress", progress())
            }
        }

        // Emptied once sent, so a streamResponse arriving after it sends nothing twice.
        synchronized(request) {
            if (!request.streamsBytes) emit(request, "data", mapOf("data" to responseData(request, request.bytes.toByteArray(), contentType)))
            request.bytes.reset()
        }
    }

    /** Text, the bytes, or for 'blob' the bytes kept in the BlobStore, described as a NativeBlob. */
    private fun responseData(request: Request, bytes: ByteArray, contentType: String?): Any = when (request.responseType) {
        "bytes" -> bytes
        "blob" -> {
            val type = contentType?.substringBefore(";")?.trim().orEmpty()
            val blobId = blobStore.store(bytes)

            // A reload aborts the request before clearing the store: stored after that, nothing would release it.
            if (request.aborted) blobStore.remove(blobId)

            mapOf("blobId" to blobId, "offset" to 0, "size" to bytes.size, "type" to type)
        }
        else -> String(bytes, Charsets.UTF_8)
    }

    /**
     * multipart/form-data, written to a temporary file: text fields as they are, files copied from their uri
     * (content:, file: or data:), so a large video never sits in memory.
     */
    private fun writeMultipartBody(parts: List<Map<*, *>>, boundary: String): File {
        val file = File.createTempFile("nativue-upload-", null, context.cacheDir)

        try {
            file.outputStream().buffered().use { writeMultipartParts(parts, boundary, it) }
        } catch (error: Throwable) {
            file.delete()
            throw error
        }

        return file
    }

    private fun writeMultipartParts(parts: List<Map<*, *>>, boundary: String, body: OutputStream) {
        fun write(text: String) = body.write(text.toByteArray())

        for (part in parts) {
            val name = part["name"] as? String ?: ""
            write("--$boundary\r\n")

            val value = part["value"] as? String
            if (value != null) {
                write("Content-Disposition: form-data; name=\"$name\"\r\n\r\n$value\r\n")
                continue
            }

            val uri = part["uri"] as? String
            val blob = part["blob"] as? Map<*, *>
            if (uri == null && blob == null) continue

            val filename = part["filename"] as? String ?: "file"
            val type = part["type"] as? String ?: "application/octet-stream"
            write("Content-Disposition: form-data; name=\"$name\"; filename=\"$filename\"\r\n")
            write("Content-Type: $type\r\n\r\n")
            if (uri != null) openUri(uri).use { it.copyTo(body) }
            if (blob != null) body.write(blobBytes(blob))
            write("\r\n")
        }
        write("--$boundary--\r\n")
    }

    private fun blobBytes(blob: Map<*, *>) = blobStore.bytes(blob) ?: throw IOException("The blob has been released")

    private fun openUri(uri: String): InputStream {
        if (uri.startsWith("data:")) return Base64.decode(uri.substringAfter(","), Base64.DEFAULT).inputStream()

        return context.contentResolver.openInputStream(Uri.parse(uri)) ?: throw IllegalArgumentException("can't read $uri")
    }

    /** Counts the bytes read, for download progress. */
    private class CountingInputStream(stream: InputStream) : FilterInputStream(stream) {
        var count = 0L
            private set

        override fun read(): Int = super.read().also { if (it >= 0) count++ }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int =
            super.read(buffer, offset, length).also { if (it > 0) count += it }
    }

    companion object {
        /** 64 KB: progress often enough, without an event per few bytes. */
        private const val CHUNK_SIZE = 64 * 1024

        private val METHODS_WITHOUT_BODY = setOf("GET", "HEAD")
        private val METHODS_WITH_BODY = setOf("POST", "PUT", "PATCH", "PROPPATCH", "REPORT")

        /** Browsers stop at 20 too. */
        private const val MAX_REDIRECTS = 20

        private val REDIRECT_STATUSES = setOf(301, 302, 303, 307, 308)

        /** What a method can be (RFC 9110's token): no spaces or line breaks to smuggle a request in. */
        private val HTTP_TOKEN = Regex("^[!#$%&'*+.^_`|~0-9A-Za-z-]+$")

    }
}
