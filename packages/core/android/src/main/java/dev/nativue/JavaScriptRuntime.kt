package dev.nativue

typealias NativeFunction = (arguments: List<Any?>) -> Any?

/**
 * A Hermes runtime (src/main/cpp/bridge.cpp) with [functions] installed as `globalThis.__native`.
 * Values cross as null, Boolean, Double, String, List and Map. Use it from one thread only.
 */
class JavaScriptRuntime(
    private val functions: Map<String, NativeFunction>,
    private val onError: (message: String, stack: String) -> Unit,
    /** Development builds: relays Chrome DevTools' messages to Hermes's debugger agent and back. */
    private val debugger: Debugger? = null,
) {
    private val functionList = functions.values.toList()
    private var handle = create(functions.keys.toTypedArray())

    /** [bundle] is JavaScript (UTF-8) or Hermes bytecode; Hermes tells them apart. */
    fun evaluate(bundle: ByteArray, sourceURL: String) = evaluate(handle, bundle, sourceURL)

    /** Calls a global function, if the bundle defined it. */
    fun call(functionName: String, vararg arguments: Any?) = call(handle, functionName, arrayOf(*arguments))

    fun destroy() = synchronized(this) {
        destroy(handle)
        handle = 0
    }

    /** [state]: from the previous runtime's [stopDebugger], to keep its breakpoints (0 for none). */
    fun startDebugger(state: Long, enableRuntime: Boolean, enableDebugger: Boolean) = synchronized(this) {
        if (handle != 0L) startDebugger(handle, state, enableRuntime, enableDebugger)
    }

    /** With [keepsState], the agent's state, for the next runtime's [startDebugger]. */
    fun stopDebugger(keepsState: Boolean): Long = synchronized(this) {
        if (handle == 0L) 0 else stopDebugger(handle, keepsState)
    }

    /** From any thread: DevTools' messages also come while the JS thread is paused at a breakpoint. */
    fun handleDebuggerMessage(message: String) = synchronized(this) {
        if (handle != 0L) handleDebuggerMessage(handle, message.toByteArray())
    }

    /** On the JS thread. */
    fun runDebuggerTasks() {
        if (handle != 0L) runDebuggerTasks(handle)
    }

    // Called from bridge.cpp.
    private fun callNative(index: Int, arguments: Array<Any?>): Any? = functionList[index](arguments.asList())

    private fun reportError(message: String, stack: String) = onError(message, stack)

    // Block bodies: an expression with ?. would return Unit?, and JNI looks for void.
    private fun sendDebuggerMessage(message: ByteArray) {
        debugger?.send(message.decodeToString())
    }

    private fun scheduleDebuggerTasks() {
        debugger?.runOnJavaScriptThread(::runDebuggerTasks)
    }

    private external fun create(functionNames: Array<String>): Long

    private external fun evaluate(handle: Long, bundle: ByteArray, sourceURL: String)

    private external fun call(handle: Long, functionName: String, arguments: Array<Any?>)

    private external fun destroy(handle: Long)

    private external fun startDebugger(handle: Long, state: Long, enableRuntime: Boolean, enableDebugger: Boolean)

    private external fun stopDebugger(handle: Long, keepsState: Boolean): Long

    private external fun handleDebuggerMessage(handle: Long, message: ByteArray)

    private external fun runDebuggerTasks(handle: Long)

    companion object {
        init {
            // Hermes calls Java through fbjni, which sets itself up only when Java loads it.
            System.loadLibrary("fbjni")
            System.loadLibrary("nativue")
        }

        /** A state [stopDebugger] kept that no runtime takes (0: nothing to do). */
        @JvmStatic
        external fun discardDebuggerState(state: Long)
    }
}
