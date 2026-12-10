package dev.nativue

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.net.URLEncoder

/**
 * Development builds: the app's end of the dev server's inspector (`/inspector/device`), which relays
 * Chrome DevTools' messages to Hermes's debugger agent (bridge.cpp) and back. The agent runs while a
 * DevTools is attached; a reload's new runtime gets one with the old one's breakpoints.
 */
class Debugger internal constructor(
    private val appName: String,
    /** Runs on the JS thread, applying the native operations it produced. */
    internal val runOnJavaScriptThread: (() -> Unit) -> Unit,
) {
    private val client = OkHttpClient()
    @Volatile
    private var socket: WebSocket? = null
    private var runtime: JavaScriptRuntime? = null
    private var isAttached = false
    private var isClosed = false
    // The domains DevTools enabled: a new runtime's agent enables them without its commands.
    private var enablesRuntime = false
    private var enablesDebugger = false
    /** DevTools' messages while no runtime is attached (a reload): the next one answers them. */
    private val waitingMessages = mutableListOf<String>()

    /**
     * A new runtime, before its bundle runs; the previous one was detached. Not the embedded bundle's,
     * before the dev server answered ([devServerURL] empty).
     */
    @Synchronized
    internal fun attach(runtime: JavaScriptRuntime, devServerURL: String, keptState: Long) {
        if (isClosed || devServerURL.isEmpty()) return JavaScriptRuntime.discardDebuggerState(keptState)

        this.runtime = runtime
        if (socket == null) connect(devServerURL)
        if (!isAttached) return JavaScriptRuntime.discardDebuggerState(keptState)

        // DevTools drops the old runtime's scripts, then gets the new one's.
        send("""{"method":"Runtime.executionContextsCleared","params":{}}""")
        runtime.startDebugger(keptState, enablesRuntime, enablesDebugger)
        waitingMessages.forEach(runtime::handleDebuggerMessage)
        waitingMessages.clear()
    }

    /** Before the runtime is destroyed: with [keepsState], what to keep for the next one (its breakpoints). */
    @Synchronized
    internal fun detach(runtime: JavaScriptRuntime, keepsState: Boolean): Long {
        if (this.runtime !== runtime) return 0
        this.runtime = null

        return runtime.stopDebugger(keepsState && isAttached)
    }

    /** The activity is gone. */
    @Synchronized
    internal fun close() {
        isClosed = true
        socket?.close(1000, null)
        socket = null
        isAttached = false
    }

    internal fun send(message: String) {
        socket?.send(message)
    }

    private fun connect(devServerURL: String) {
        val name = URLEncoder.encode("$appName (Android)", "UTF-8")
        val url = devServerURL.replaceFirst("http", "ws") + "/inspector/device?name=$name&platform=android"

        socket = client.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) = receive(JSONObject(text))

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = disconnected(webSocket)

            @Suppress("PARAMETER_NAME_CHANGED_ON_OVERRIDE") // okhttp's is `t`
            override fun onFailure(webSocket: WebSocket, error: Throwable, response: Response?) = disconnected(webSocket)
        })
    }

    /** `{ event: 'attach' | 'detach' }` when a DevTools comes or goes, `{ event: 'message', message }` from it. */
    @Synchronized
    private fun receive(envelope: JSONObject) {
        val runtime = runtime

        when (envelope.optString("event")) {
            "attach" -> {
                isAttached = true
                runtime?.startDebugger(0, enableRuntime = false, enableDebugger = false)
            }
            "detach" -> {
                isAttached = false
                enablesRuntime = false
                enablesDebugger = false
                waitingMessages.clear()
                runtime?.stopDebugger(keepsState = false)
            }
            "message" -> {
                val message = envelope.getString("message")
                val method = runCatching { JSONObject(message).optString("method") }.getOrNull()

                if (method == "Runtime.enable") enablesRuntime = true
                if (method == "Debugger.enable") enablesDebugger = true
                if (runtime == null) waitingMessages += message else runtime.handleDebuggerMessage(message)
            }
        }
    }

    // The next runtime reconnects: the dev server restarted, or this one's network dropped.
    @Synchronized
    private fun disconnected(webSocket: WebSocket) {
        if (socket !== webSocket) return

        socket = null
        if (isAttached) runtime?.stopDebugger(keepsState = false)
        isAttached = false
        waitingMessages.clear()
    }
}
