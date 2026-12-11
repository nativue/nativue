package dev.nativue

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.content.res.ColorStateList
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextWatcher
import android.util.Base64
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.core.graphics.Insets
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.ImageView
import android.widget.ProgressBar
import android.widget.TextView
import com.facebook.yoga.YogaDisplay
import com.facebook.yoga.YogaEdge
import com.facebook.yoga.YogaFlexDirection
import com.facebook.yoga.YogaPositionType
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * Runs the JS bundle on its own thread and applies the operations sent by the Vue renderer
 * (src/renderer.ts) to Android views + Yoga in batches on the main thread. Mirrors ios/Bridge.swift.
 */
class Bridge(private val activity: ComponentActivity, private val rootView: RootView) {
    private val mainHandler = Handler(Looper.getMainLooper())
    /** SplashScreen.preventAutoHide(): set on the JS thread, read by the activity while it draws. */
    @Volatile var keepsSplashScreen = false
        private set
    val showsError get() = errorOverlay.isShown

    /** The dev server address that answered last (set by listenForReload, read when symbolicating). */
    @Volatile
    private var devServerURL = ""
    /** Ends listenForReload's loop: its thread would otherwise keep a destroyed activity alive. */
    @Volatile
    private var isDestroyed = false
    @Volatile
    private var reloadConnection: HttpURLConnection? = null

    /** The router's screens, reopened after a reload in development. Only touched on the JS thread. */
    private var savedNavigation: String? = null

    private val javaScriptHandler = startJavaScriptThread()
    private val isDebuggable = activity.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    private val debugger =
        if (isDebuggable) Debugger(activity.applicationInfo.loadLabel(activity.packageManager).toString(), ::evaluate) else null
    private val density = activity.resources.displayMetrics.density
    private val storage = KeyValueStorage(activity)
    private val pluginRegistry = PluginRegistry.get(activity)
    private val sendToJavaScript: (String, Any?) -> Unit = { eventName, payload ->
        evaluate { runtime?.call("__nativeEvent", eventName, payload) }
    }
    /** Debug builds: the URL the app was opened with, until JS reads it. Only touched on the JS thread. */
    private var urlToReopen: String? = null

    /** AppState.current: "active" or "background". Only touched on the JS thread. */
    private var appState = "active"
    /** The whole app's, not the activity's: another activity of the app in front keeps it active. */
    private val appStateObserver = object : DefaultLifecycleObserver {
        override fun onResume(owner: LifecycleOwner) = appStateDidChange("active")

        override fun onStop(owner: LifecycleOwner) = appStateDidChange("background")
    }

    // Only touched on the JS thread.
    private var runtime: JavaScriptRuntime? = null
    private var pendingOperations = mutableListOf<() -> Unit>()
    /** Set by LayoutAnimation.configureNext in JS; animates the batch it's sent with. */
    private var nextLayoutAnimation: Map<*, *>? = null

    /** Thread-safe: used from the JS thread (requests, and clearing them in run) and the requests' own. */
    private val blobStore = BlobStore.shared
    private val networking = Networking(activity, blobStore) { owner, requestId, eventName, payload ->
        callIfStillRunning(owner, "__networkEvent", requestId, eventName, payload)
    }

    // Only touched on the main thread.
    private val nodesById = HashMap<Int, NativeNode>()
    private val animatedGraph = AnimatedGraph()
    private val modalHostsByNodeId = HashMap<Int, ModalHost>()
    private val gestureReportersByNodeId = HashMap<Int, GestureReporter>()
    /** Views with @layout, and the box they last reported. */
    private val reportedLayoutsByNodeId = mutableMapOf<Int, Map<String, Float>?>()

    /** The latest window insets, mid-animation while the keyboard moves. */
    private var windowInsets: WindowInsetsCompat? = null

    /** Whether the system back gesture has something to close or pop (NativueActivity listens). */
    var onCanGoBackChange: (canGoBack: Boolean) -> Unit = {}
    private var canGoBack = false
    /** The bundle running now, for the error screen's Reload. */
    private var bundle = ByteArray(0)
    private val errorOverlay = ErrorOverlay(activity)
    private val downloadBanner = DownloadBanner(activity)

    fun start() {
        NativeNode.setPixelDensity(density)
        pluginRegistry.sendToJavaScript = sendToJavaScript
        pluginRegistry.activityCreated(activity)
        ProcessLifecycleOwner.get().lifecycle.addObserver(appStateObserver)
        rootView.onLayoutPass = ::layout
        NativeNode.onLayoutCalculated = ::reportLayoutChanges
        ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, insets ->
            windowInsets = insets
            view.requestLayout() // safe area and keyboard paddings
            insets
        }
        // Keyboard avoiding views follow the keyboard frame by frame, like on iOS.
        val keyboardAnimation = object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
            override fun onProgress(
                insets: WindowInsetsCompat,
                runningAnimations: List<WindowInsetsAnimationCompat>,
            ): WindowInsetsCompat {
                windowInsets = insets
                layout()
                return insets
            }
        }
        ViewCompat.setWindowInsetsAnimationCallback(rootView, keyboardAnimation)

        val bundle = runCatching { activity.assets.open("main.bundle.js").use { it.readBytes() } }.getOrNull()
        if (bundle != null) run(bundle)
        else check(isDebuggable) { "assets/main.bundle.js is missing: run `npm run build`, then build again" }

        if (isDebuggable) thread(isDaemon = true) { listenForReload() }
    }

    /** On the main thread, when the activity is destroyed. */
    fun destroy() {
        isDestroyed = true
        ProcessLifecycleOwner.get().lifecycle.removeObserver(appStateObserver)
        // Another activity may have taken them over already.
        if (pluginRegistry.sendToJavaScript === sendToJavaScript) pluginRegistry.sendToJavaScript = { _, _ -> }
        pluginRegistry.activityDestroyed(activity)
        reloadConnection?.disconnect()
        debugger?.close()
        animatedGraph.reset() // a looping animation would keep running on the dead views
        javaScriptHandler.post {
            runtime?.let { debugger?.detach(it, keepsState = false) }
            runtime?.destroy()
            runtime = null
            Looper.myLooper()?.quit()
        }
    }

    /** (callId, ...arguments): settles the call with __asyncFunctionFinished; a throw rejects it. */
    private fun asyncCall(function: AsyncFunction): NativeFunction = { arguments ->
        val callId = int(arguments[0])
        val owner = runtime
        val promise = Promise { value, errorMessage, errorCode ->
            callIfStillRunning(owner, "__asyncFunctionFinished", callId, value, errorMessage, errorCode)
        }

        runCatching { function(arguments.drop(1), promise) }.onFailure { error ->
            val message = error.message ?: error.toString()

            if (error is PluginException) promise.reject(error.code, message) else promise.reject(message)
        }
        null
    }

    private fun appStateDidChange(nextAppState: String) {
        evaluate {
            if (nextAppState == appState) return@evaluate

            appState = nextAppState
            runtime?.call("__nativeEvent", "app.state", nextAppState)
        }
    }

    fun onConfigurationChanged() {
        updateFontScale()
        updateColorScheme()
        updateWindowSize()
    }

    /** Rotation and split view resize the window. */
    private fun updateWindowSize() {
        val nextWindowSize = windowSize()
        if (nextWindowSize == windowSize) return

        windowSize = nextWindowSize
        evaluate { runtime?.call("__windowSizeChanged", nextWindowSize) }
    }

    private var fontScale = activity.resources.configuration.fontScale

    /** The system's text size changed: text is sized again, and laid out again. */
    private fun updateFontScale() {
        val nextFontScale = activity.resources.configuration.fontScale
        if (nextFontScale == fontScale) return

        val nodeViews = nodesById.values.mapTo(HashSet()) { it.view }
        rescaleText(activity.window.decorView, nodeViews, nextFontScale / fontScale)
        fontScale = nextFontScale
        nodesById.values.forEach { it.updateFontSize() }
        rootView.requestLayout()
    }

    /**
     * Headers set their text in sp once: scale it by as much as the system's text size changed. Text in dp
     * (tab labels) keeps its size.
     */
    private fun rescaleText(view: View, nodeViews: Set<View>, ratio: Float) {
        if (view is TextView && view !is FixedSizeTextView && view !in nodeViews) {
            view.setTextSize(TypedValue.COMPLEX_UNIT_PX, view.textSize * ratio)
        }
        if (view !is ViewGroup) return

        for (index in 0 until view.childCount) rescaleText(view.getChildAt(index), nodeViews, ratio)
    }

    /** The system may have switched between light and dark: nativue's views repaint, then JS is told. */
    private fun updateColorScheme() {
        if (!ThemeColors.update(activity)) return

        applyThemeColors(activity.window.decorView)
        // Content not in the window now, like a hidden <Modal>'s, is repainted too.
        nodesById.values.forEach { applyThemeColors(it.view) }
        // The theme set them when the window was created; it isn't recreated (configChanges has uiMode).
        SystemBars.setLight(activity.window, !ThemeColors.isDark)
        evaluate { runtime?.call("__colorSchemeChanged", colorScheme()) }
    }

    private fun colorScheme(): String {
        val nightMode = activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK

        return if (nightMode == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
    }

    /** A URL the app was opened with (deep link), for the router (`__openURL`); after the bundle has run. */
    fun openURL(url: String) {
        evaluate {
            val runningRuntime = runtime

            if (isDebuggable && savedNavigation == null) urlToReopen = url
            runningRuntime?.call("__openURL", url)
        }
    }

    /**
     * Discards the current node tree and runtime, then runs the bundle from scratch: JavaScript, or
     * Hermes bytecode (production builds).
     */
    fun run(bundle: ByteArray) {
        this.bundle = bundle
        errorOverlay.hide()
        // The new bundle keeps it again if it wants: the old one may have left before hide().
        keepsSplashScreen = false

        evaluate {
            // Here, not in resetNodeTree: that runs on the main thread after the new bundle has started
            // its own requests, which it would abort, and their responses' blobs.
            networking.abortAll()
            blobStore.removeAll()
            enqueue(::resetNodeTree)

            val keptDebuggerState = runtime?.let { debugger?.detach(it, keepsState = true) } ?: 0
            runtime?.destroy()

            val newRuntime = JavaScriptRuntime(nativeFunctions(), ::reportError, debugger)

            runtime = newRuntime
            debugger?.attach(newRuntime, devServerURL, keptDebuggerState)
            newRuntime.evaluate(bundle, "main.bundle.js")
        }
    }

    /**
     * Runs [work] on the JS thread, then applies every native operation it produced, in one batch, on
     * the main thread. bridge.cpp drains promise jobs after each call, so Vue's updates are included.
     */
    private fun evaluate(work: () -> Unit) {
        javaScriptHandler.post {
            work()

            val operations = pendingOperations
            val layoutAnimationConfig = nextLayoutAnimation
            pendingOperations = mutableListOf()
            nextLayoutAnimation = null

            mainHandler.post { apply(operations, layoutAnimationConfig?.let(::LayoutAnimation)) }
        }
    }

    /** An animated batch lays out right away, so the new frames animate from the old ones. */
    private fun apply(operations: List<() -> Unit>, layoutAnimation: LayoutAnimation?) {
        if (layoutAnimation == null || !rootView.isLaidOut) {
            operations.forEach { it() }
            rootView.requestLayout()
            return
        }

        layoutAnimation.captureStart(nodesById.values)
        operations.forEach { it() }
        layout()
        layoutAnimation.animateChanges(nodesById.values, animatedGraph::drives)
    }

    private fun startJavaScriptThread(): Handler {
        var looper: Looper? = null
        val ready = Object()

        // Hermes recurses on this thread's stack: deep component trees need more than the default.
        Thread(null, {
            Looper.prepare()
            synchronized(ready) {
                looper = Looper.myLooper()
                ready.notify()
            }
            Looper.loop()
        }, "nativue.javascript", JAVASCRIPT_STACK_SIZE).start()

        synchronized(ready) {
            while (looper == null) ready.wait()
        }

        return Handler(looper!!)
    }

    private fun layout() {
        val root = nodesById[0] ?: return
        val width = rootView.width / density
        val height = rootView.height / density

        root.calculateLayout(width, height)
        // Insets depend on where views landed: one more pass when they change a padding.
        if (applyInsets()) root.calculateLayout(width, height)

        val windowInsetTop = currentWindowInsets()?.getInsets(SYSTEM_BARS)?.top ?: 0
        for (modalHost in modalHostsByNodeId.values) {
            modalHost.dismissIfDetached()
            modalHost.layout(windowInsetTop)
        }

        updateCanGoBack()
    }

    /** System back: closes the top <Modal>, else an open <Drawer>, else pops the innermost visible stack. */
    fun goBack(): Boolean {
        modalHostsByNodeId.values.filter { it.isShowing }.maxByOrNull { it.presentationOrder }?.let {
            it.requestClose()
            return true
        }

        openDrawer()?.let {
            it.closeByUser()
            return true
        }

        searchingHeader()?.let {
            it.closeSearch()
            return true
        }

        val stack = innermostStackThatCanGoBack() ?: return false
        stack.goBack()

        return true
    }

    private fun updateCanGoBack() {
        val canGoBack =
            modalHostsByNodeId.values.any { it.isShowing } || openDrawer() != null || searchingHeader() != null ||
                innermostStackThatCanGoBack() != null
        if (canGoBack == this.canGoBack) return

        this.canGoBack = canGoBack
        onCanGoBackChange(canGoBack)
    }

    private fun searchingHeader(): ScreenHeader? = nodesById.values
        .mapNotNull { it.view as? ScreenView }
        .firstOrNull { it.header.isSearching && it.isShown && isOnTopOfItsStacks(it) }
        ?.header

    /** An open drawer no screen covers: a sheet over it is what back closes first. */
    private fun openDrawer(): DrawerLayoutView? = nodesById.values
        .mapNotNull { it.view as? DrawerLayoutView }
        .firstOrNull { it.isShown && it.isOpen && isOnTopOfItsStacks(it) }

    private fun isOnTopOfItsStacks(view: View): Boolean = generateSequence(view) { it.parent as? View }.all { child ->
        val stack = child.parent as? ScreenStackView ?: return@all true

        stack.screenChildren().lastOrNull() === child
    }

    /** The deepest showing stack wins: a tab's stack over the root one, a modal's group over both. */
    private fun innermostStackThatCanGoBack(): ScreenStackView? = nodesById.values
        .mapNotNull { it.view as? ScreenStackView }
        .filter { it.isShown && it.canGoBack }
        .maxByOrNull { stack -> generateSequence(stack as View) { it.parent as? View }.count() }

    // ---------- JS thread ----------

    private fun enqueue(operation: () -> Unit) {
        pendingOperations.add(operation)
    }

    private fun nativeFunctions(): Map<String, NativeFunction> = buildMap {
        put("log") { arguments -> Log.println(LOG_PRIORITIES[arguments[1]] ?: Log.INFO, TAG, "[JS] ${arguments[0]}") }
        put("reportError") { arguments -> reportError(arguments[0] as String, arguments[1] as String) }
        put("windowSize") { _ -> windowSize }
        put("safeAreaInsets") { _ -> windowSafeAreaInsets }
        put("platform") { _ -> "android" }
        put("platformVersion") { _ -> Build.VERSION.SDK_INT }
        put("alert", asyncCall { arguments, promise ->
            val (title, message) = arguments[0] as? String to arguments[1] as? String
            val buttons = (arguments[2] as? List<*>)?.filterIsInstance<Map<*, *>>().orEmpty()
            val isCancelable = arguments[3] != false

            mainHandler.post {
                // A dialog shown as the app closes would crash it.
                if (activity.isFinishing || activity.isDestroyed) {
                    return@post promise.reject("ERR_UNAVAILABLE", "The app is closing: there's no screen to show the alert on")
                }

                // The window's token can still be gone (mid-transition): no alert then, rather than a crash.
                try {
                    Alerts.show(activity, title, message, buttons, isCancelable) { index -> promise.resolve(index) }
                } catch (error: RuntimeException) {
                    promise.reject("ERR_UNAVAILABLE", "There's no screen to show the alert on: ${error.message}")
                }
            }
        })
        put("openURL", asyncCall { arguments, promise ->
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(arguments[0] as String))

            mainHandler.post {
                try {
                    activity.startActivity(intent)
                    promise.resolve(true)
                } catch (error: ActivityNotFoundException) {
                    promise.resolve(false)
                } catch (error: RuntimeException) {
                    // A protected component (SecurityException), a file:// URL (FileUriExposedException).
                    promise.reject("ERR_INVALID_ARGUMENT", error.message ?: error.toString())
                }
            }
        })
        put("setStatusBar") { arguments ->
            val (style, isHidden) = arguments[0] as String to (arguments[1] as Boolean)

            mainHandler.post { SystemBars.setStatusBar(activity.window, style, isHidden) }
        }
        put("keepSplashScreen") { arguments -> keepsSplashScreen = arguments[0] as Boolean }
        put("colorScheme") { _ -> colorScheme() }
        put("appState") { _ -> appState }
        put("savedNavigation") { _ -> savedNavigation }
        put("urlToReopen") { _ -> urlToReopen.takeIf { savedNavigation == null }.also { urlToReopen = null } }
        put("saveNavigation") { arguments -> savedNavigation = arguments[0] as String }
        put("accessibilityInfo") { _ -> accessibilityStatus(activity) }
        put("announce") { arguments ->
            val message = arguments[0] as String
            @Suppress("DEPRECATION") // its replacements (live regions, pane titles) need a view to describe
            mainHandler.post { rootView.announceForAccessibility(message) }
        }
        // Google: an app details screen "may not exist" on some devices.
        put("openSettings") { _ ->
            val packageURI = Uri.fromParts("package", activity.packageName, null)

            try {
                activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageURI))
                true
            } catch (error: ActivityNotFoundException) {
                false
            }
        }
        // Prefixed, so a plugin can't replace nativue's own functions.
        pluginRegistry.functions.forEach { (name, function) -> put("plugin:$name", function) }
        pluginRegistry.asyncFunctions.forEach { (name, function) -> put("pluginAsync:$name", asyncCall(function)) }
        put("create") { arguments ->
            val id = int(arguments[0])
            val type = arguments[1] as String
            enqueue { nodesById[id] = makeNode(type, id) }
        }
        put("insert") { arguments ->
            val (parentId, childId, index) = arguments.map(::int)
            enqueue { insertNode(childId, parentId, index) }
        }
        put("remove") { arguments ->
            val id = int(arguments[0])
            val subtreeIds = (arguments[1] as List<*>).map(::int)
            enqueue { removeNode(id, subtreeIds) }
        }
        put("setText") { arguments ->
            val id = int(arguments[0])
            val text = arguments[1] as String
            enqueue { setText(text, id) }
        }
        put("setProp") { arguments ->
            val id = int(arguments[0])
            val key = arguments[1] as String
            enqueue { setProp(key, arguments[2], id) }
        }
        put("setTimer") { arguments -> setTimer(int(arguments[0]), int(arguments[1])) }
        put("dismissKeyboard") { _ -> enqueue(::dismissKeyboard) }
        put("reselectTab") { arguments ->
            val id = int(arguments[0])

            enqueue { (nodesById[id]?.view as? TabBarView)?.reselect() }
        }
        put("scrollTo") { arguments ->
            val id = int(arguments[0])
            val x = (arguments[1] as? Number)?.toFloat()
            val y = (arguments[2] as? Number)?.toFloat()
            val animated = arguments[3] as? Boolean ?: true

            enqueue { (nodesById[id]?.view as? ScrollContainerView)?.scrollTo(x?.times(density), y?.times(density), animated) }
        }

        put("scrollToEnd") { arguments ->
            val id = int(arguments[0])
            val animated = arguments[1] as? Boolean ?: true

            enqueue { (nodesById[id]?.view as? ScrollContainerView)?.scrollToEnd(animated) }
        }

        put("setInputFocused") { arguments ->
            val id = int(arguments[0])
            val focused = arguments[1] == true

            enqueue { setInputFocused(id, focused) }
        }
        putAll(storageFunctions())
        putAll(animatedFunctions())
        putAll(layoutAnimationFunctions())
        putAll(networkingFunctions())
        putAll(blobFunctions())
    }

    /** Read from JS, off the main thread: the window's size doesn't need the views. */
    @Volatile private var windowSize = windowSize()

    /** The window's system bars and cutout, in dp, as JS last got them. */
    @Volatile private var windowSafeAreaInsets = edgeInsetsPayload(listOf(0f, 0f, 0f, 0f))

    private fun windowSize(): Map<String, Float> {
        val size = android.graphics.Point()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = activity.windowManager.currentWindowMetrics.bounds
            size.set(bounds.width(), bounds.height())
        } else {
            @Suppress("DEPRECATION") // its replacement, currentWindowMetrics, is API 30+
            activity.windowManager.defaultDisplay.getRealSize(size)
        }

        return mapOf("width" to size.x / density, "height" to size.y / density)
    }

    /** A timer of a runtime that has since been reloaded doesn't fire. */
    private fun setTimer(timerId: Int, delay: Int) {
        val owner = runtime

        javaScriptHandler.postDelayed({ callIfStillRunning(owner, "__fireTimer", timerId) }, delay.toLong())
    }

    /** For results that arrive later: a reloaded runtime starts its timer, request and call ids over. */
    private fun callIfStillRunning(owner: JavaScriptRuntime?, function: String, vararg arguments: Any?) {
        evaluate { if (runtime === owner) runtime?.call(function, *arguments) }
    }

    private fun storageFunctions(): Map<String, NativeFunction> = mapOf(
        "storageGet" to { arguments -> storage.value(arguments[0] as String) },
        "storageSet" to { arguments -> storage.setValue(arguments[0] as String, arguments[1] as String) },
        "storageRemove" to { arguments -> storage.removeValue(arguments[0] as String) },
        "storageKeys" to { _ -> storage.keys },
        "storageClear" to { _ -> storage.removeAll() },
    )

    private fun animatedFunctions(): Map<String, NativeFunction> = mapOf(
        "createAnimatedNode" to { arguments ->
            val id = int(arguments[0])
            enqueue { animatedGraph.createNode(id, arguments[1] as Map<*, *>) }
        },
        "dropAnimatedNode" to { arguments ->
            val id = int(arguments[0])
            enqueue { animatedGraph.dropNode(id) }
        },
        "setAnimatedValue" to { arguments ->
            val id = int(arguments[0])
            val value = (arguments[1] as Number).toDouble()
            enqueue { animatedGraph.setValue(value, id) }
        },
        "startAnimation" to { arguments ->
            val (animationId, nodeId) = arguments.take(2).map(::int)
            enqueue { animatedGraph.startAnimation(animationId, nodeId, arguments[2] as Map<*, *>) }
        },
        "stopAnimation" to { arguments ->
            val nodeId = int(arguments[0])
            enqueue { animatedGraph.stopAnimation(nodeId) }
        },
        "setAnimatedStyle" to { arguments ->
            val viewId = int(arguments[0])
            enqueue {
                nodesById[viewId]?.let { node -> animatedGraph.bind(node.view, viewId, arguments[1] as? Map<*, *>) }
            }
        },
        "setAnimatedEvent" to { arguments ->
            val viewId = int(arguments[0])
            val eventName = arguments[1] as String
            enqueue { setAnimatedEvent(eventName, arguments[2] as? Map<*, *>, viewId) }
        },
    )

    private fun layoutAnimationFunctions(): Map<String, NativeFunction> = mapOf(
        "configureNextLayoutAnimation" to { arguments -> nextLayoutAnimation = arguments[0] as? Map<*, *> },
    )

    /** The native side of XMLHttpRequest and fetch (Networking). */
    private fun networkingFunctions(): Map<String, NativeFunction> = mapOf(
        "sendRequest" to { arguments ->
            networking.send((arguments[0] as Number).toInt(), arguments[1] as? Map<*, *> ?: emptyMap<String, Any>(), runtime)
        },
        "abortRequest" to { arguments -> networking.abort((arguments[0] as Number).toInt()) },
        "streamResponse" to { arguments -> networking.streamResponse((arguments[0] as Number).toInt()) },
    )

    /**
     * The bytes behind JS's Blobs (BlobStore). blobRelease is also what the runtime calls when a Blob is
     * garbage collected.
     */
    private fun blobFunctions(): Map<String, NativeFunction> = mapOf(
        // null when a part's blob has been released.
        "blobCreate" to { arguments ->
            blobStore.create(arguments[0] as? List<*> ?: emptyList<Any>())?.let { (blobId, size) -> mapOf("blobId" to blobId, "size" to size) }
        },
        "blobRead" to { arguments ->
            val (blobId, offset, size) = Triple(arguments[0] as String, (arguments[1] as Number).toInt(), (arguments[2] as Number).toInt())
            blobStore.bytes(blobId, offset, size)?.let { bytes ->
                when (arguments[3]) {
                    "bytes" -> bytes
                    "base64" -> Base64.encodeToString(bytes, Base64.NO_WRAP)
                    else -> String(bytes, Charsets.UTF_8)
                }
            }
        },
        "blobRelease" to { arguments -> blobStore.remove(arguments[0] as String) },
    )

    // ---------- Errors ----------

    /** Errors outside Vue (timers, the bundle itself) come from bridge.cpp; Vue's through `__native`. */
    private fun reportError(message: String, details: String) {
        Log.e(TAG, "$message\n$details")
        if (!isDebuggable) return

        thread {
            val symbolicatedDetails = symbolicated(message, details)
            mainHandler.post { errorOverlay.show(message, symbolicatedDetails) { run(bundle) } }
        }
    }

    /**
     * The dev server maps the stack to the app's files, and keeps the error for `nativue logs`; without
     * it, the bundle's lines stay.
     */
    private fun symbolicated(message: String, details: String): String = runCatching {
        val connection = URL("$devServerURL/red-screen").openConnection() as HttpURLConnection
        val body = JSONObject().put("platform", "android").put("message", message).put("details", details)
        connection.requestMethod = "POST"
        connection.doOutput = true
        connection.connectTimeout = SYMBOLICATE_TIMEOUT_MS
        connection.readTimeout = SYMBOLICATE_TIMEOUT_MS
        connection.outputStream.use { it.write(body.toString().toByteArray()) }

        connection.inputStream.reader().use { it.readText() }
    }.getOrDefault(details)

    // ---------- Development ----------

    /**
     * The emulator reaches the computer at 10.0.2.2. A device tries the computer's address on the local
     * network (written by the debug build), then localhost, through `adb reverse tcp:40836 tcp:40836`.
     */
    private fun devServerURLs(): List<String> {
        if (Build.HARDWARE == "ranchu" || Build.FINGERPRINT.contains("generic")) return listOf("http://10.0.2.2:$DEV_SERVER_PORT")

        @SuppressLint("DiscouragedApi") // the resource only exists in debug builds
        val hostId = activity.resources.getIdentifier("nativue_dev_server_host", "string", activity.packageName)
        val hosts = listOfNotNull(if (hostId == 0) null else activity.getString(hostId), "localhost")

        return hosts.map { "http://$it:$DEV_SERVER_PORT" }
    }

    /** The dev server sends `data: reload` on connect and when the app must reload, `data: hot` with an update. */
    private fun listenForReload() {
        val candidateURLs = devServerURLs()
        var attempt = 0

        while (!isDestroyed) {
            devServerURL = candidateURLs[attempt++ % candidateURLs.size]
            runCatching {
                val connection = URL("$devServerURL/events").openConnection() as HttpURLConnection
                connection.readTimeout = 0
                reloadConnection = connection

                connection.inputStream.bufferedReader().useLines { lines ->
                    lines.forEach { line ->
                        if (line == "data: reload") {
                            downloadAndRun()
                        } else if (line.startsWith("data: hot ")) {
                            val update = line.removePrefix("data: hot ")
                            evaluate { runtime?.call("__hotUpdate", update) }
                        }
                    }
                }
            }

            Thread.sleep(RECONNECT_DELAY_MS) // dev server is down: retry
        }
    }

    fun reload() {
        if (isDebuggable) thread(isDaemon = true) { runCatching { downloadAndRun() } }
    }

    private fun downloadAndRun() {
        // The platform: DevTools' source of the bundle is the one this app runs.
        val bundle = download(URL("$devServerURL/bundle.js?platform=android"))
        Log.i(TAG, "reload")
        mainHandler.post { run(bundle) }
    }

    private fun download(url: URL): ByteArray {
        val connection = url.openConnection() as HttpURLConnection
        val length = connection.contentLengthLong
        val bundle = ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)

        mainHandler.post { downloadBanner.show(0.0) }
        try {
            connection.inputStream.use { input ->
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break

                    bundle.write(buffer, 0, count)
                    if (length > 0) {
                        val progress = bundle.size().toDouble() / length
                        mainHandler.post { downloadBanner.show(progress) }
                    }
                }
            }
        } finally {
            mainHandler.post { downloadBanner.hide() }
        }

        return bundle.toByteArray()
    }

    // ---------- Main thread ----------

    /** Vue removes only a subtree's root: the nodes under it are forgotten with it. */
    private fun removeNode(id: Int, subtreeIds: List<Int>) {
        nodesById[id]?.removeFromParent()
        subtreeIds.forEach(::forgetNode)
    }

    /** Its view left the tree: what refers to it by id goes too, and a modal inside closes. */
    private fun forgetNode(id: Int) {
        nodesById.remove(id)
        gestureReportersByNodeId.remove(id)
        reportedLayoutsByNodeId.remove(id)
        modalHostsByNodeId.remove(id)?.let {
            it.onEvent = {} // its "dismiss" would reach a node JS has forgotten
            it.setVisible(false)
        }
    }

    private fun resetNodeTree() {
        modalHostsByNodeId.values.forEach {
            it.onEvent = {} // its "dismiss" would reach the new tree's node with the same id
            it.setVisible(false)
        }
        modalHostsByNodeId.clear()
        gestureReportersByNodeId.clear() // node ids start over
        reportedLayoutsByNodeId.clear()
        animatedGraph.reset()
        animatedGraph.onAnimationEnd = { animationId, finished ->
            evaluate { runtime?.call("__animationFinished", animationId, finished) }
        }
        rootView.removeAllViews()
        nodesById.clear()
        nodesById[0] = NativeNode(rootView, measuresContent = false)
    }

    private fun insertNode(childId: Int, parentId: Int, index: Int) {
        val parent = nodesById[parentId] ?: return
        val child = nodesById[childId] ?: return

        if (!parent.canHaveChildren) {
            Log.w(TAG, "<${parent.view.javaClass.simpleName}> can't have native children; use <View>")
            return
        }

        (parent.contentNode ?: parent).insertChild(child, index)
    }

    private fun makeNode(type: String, id: Int): NativeNode = when (type) {
        "Text" -> NativeNode(makeTextView(), measuresContent = true)

        // A text button: tinted title, a ripple on press, faded when disabled.
        "Button" -> {
            val button = makeTextView()
            button.styleColor = BUTTON_TINT
            button.gravity = Gravity.CENTER
            button.foreground = ripple(button.dp(8f).toFloat())
            button.setOnClickListener { dispatchEvent("press", id) }
            NativeNode(button, measuresContent = true)
        }

        "ScrollView" -> {
            val scrollView = ScrollContainerView(activity)
            NativeNode(scrollView, measuresContent = false).also { it.childContainer = scrollView.content }
        }

        "ScreenStack" -> NativeNode(ScreenStackView(activity), measuresContent = false)

        "Pager" -> {
            val pager = PagerView(activity)
            pager.onPageSelect = { index -> dispatchEvent("pageselect", id, mapOf("index" to index)) }
            NativeNode(pager, measuresContent = false)
        }

        "TabBar" -> {
            val tabBar = TabBarView(activity)
            tabBar.onTabChange = { index -> dispatchEvent("tabchange", id, mapOf("index" to index)) }
            NativeNode(tabBar, measuresContent = false)
        }

        // Fills its stack or tab bar; the header pads its content.
        "Screen" -> {
            val screen = ScreenView(activity)
            screen.onEvent = { eventName, payload -> dispatchEvent(eventName, id, payload) }
            screen.onNeedsLayout = rootView::requestLayout
            NativeNode(screen, measuresContent = false).also { node ->
                node.childContainer = screen.content
                fillParent(node)
            }
        }

        "Modal" -> {
            val modalHost = ModalHost(activity)
            modalHost.onEvent = { eventName -> dispatchEvent(eventName, id) }
            modalHost.onNeedsLayout = rootView::requestLayout
            modalHostsByNodeId[id] = modalHost

            NativeNode(modalHost.placeholder, measuresContent = false).also { node ->
                node.yogaNode.setDisplay(YogaDisplay.NONE)
                node.contentNode = modalHost.contentNode
            }
        }

        "Image" -> {
            val imageView = RemoteImageView(activity)
            NativeNode(imageView, measuresContent = true).also { node ->
                imageView.onImageChange = {
                    node.markContentChanged()
                    rootView.requestLayout()
                }
            }
        }

        "SwipeableView" -> NativeNode(SwipeableView(activity), measuresContent = false)
        "DrawerLayout" -> {
            val drawer = DrawerLayoutView(activity)

            drawer.onOpenChange = { open ->
                dispatchEvent("drawerchange", id, mapOf("open" to open))
                updateCanGoBack()
            }
            NativeNode(drawer, measuresContent = false)
        }

        "PressableView" -> {
            val pressableView = PressableView(activity)
            pressableView.onEvent = { eventName -> dispatchEvent(eventName, id) }
            NativeNode(pressableView, measuresContent = false)
        }

        "SafeAreaView" -> NativeNode(SafeAreaView(activity), measuresContent = false).also {
            it.insetTypes = SYSTEM_BARS
        }

        "KeyboardAvoidingView" -> NativeNode(KeyboardAvoidingView(activity), measuresContent = false).also {
            it.insetTypes = IME
        }

        "TextInput" -> NativeNode(makeTextInput(id), measuresContent = true)
        "NavigationIcon" -> NativeNode(NavigationIconView(activity), measuresContent = false)

        "Switch" -> {
            val toggle = ToggleSwitch(activity)
            toggle.setOnCheckedChangeListener { _, isChecked ->
                // Every change but JS's own: touch, keyboard and accessibility toggles alike.
                if (!toggle.isSettingFromJavaScript) dispatchEvent("valuechange", id, isChecked)
            }
            NativeNode(toggle, measuresContent = true)
        }

        "ActivityIndicator" -> NativeNode(ProgressBar(activity), measuresContent = false).also { node ->
            setIndicatorSize(node, "medium")
        }

        else -> {
            val makeView = pluginRegistry.viewMakers[type]
            val view = makeView?.invoke { eventName, payload -> dispatchEvent(eventName, id, payload) }

            NativeNode(view ?: ContainerView(activity), measuresContent = false)
        }
    }

    private fun makeTextView() = TextLabel(activity).apply {
        applyThemeColors()
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
        includeFontPadding = false
    }

    private fun makeTextInput(id: Int): TextInputView {
        val textInput = TextInputView(activity)
        textInput.background = null
        textInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
        textInput.applyThemeColors()
        textInput.isSingleLine = true
        textInput.gravity = Gravity.CENTER_VERTICAL
        textInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) {}

            override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) {}

            override fun afterTextChanged(text: Editable?) {
                if (textInput.isSettingTextFromJavaScript) return // autofill and accessibility do count

                dispatchEvent("changetext", id, mapOf("text" to text.toString(), "eventCount" to textInput.nextEventCount()))
            }
        })
        // The return key closes the keyboard and ends editing, as on iOS. "next" keeps it up: @submit-editing
        // focuses the next field.
        // A hardware Enter comes as a key down and a key up: one submit.
        textInput.setOnEditorActionListener { _, _, event ->
            if (event == null || event.action == KeyEvent.ACTION_DOWN) {
                dispatchEvent("submitediting", id, textInput.text.toString())
                if (textInput.returnKeyType != "next") hideKeyboard(textInput)
            }
            true
        }
        textInput.setOnFocusChangeListener { _, hasFocus -> dispatchEvent(if (hasFocus) "focus" else "blur", id, null) }

        return textInput
    }

    private fun fillParent(node: NativeNode) {
        node.yogaNode.setPositionType(YogaPositionType.ABSOLUTE)
        listOf(YogaEdge.LEFT, YogaEdge.TOP, YogaEdge.RIGHT, YogaEdge.BOTTOM).forEach { node.yogaNode.setPosition(it, 0f) }
    }

    private fun setIndicatorSize(node: NativeNode, size: String) {
        val side = if (size == "large") 36f else 20f
        node.yogaNode.setWidth(side)
        node.yogaNode.setHeight(side)
    }

    /**
     * @layout fires for the views whose box changed: { x, y, width, height }, in dp, in its parent.
     * All of a layout pass's changes go in one call, so JS re-renders once for them, not once per view.
     */
    private fun reportLayoutChanges() {
        val changedLayouts = mutableListOf<Map<String, Any>>()

        for ((id, reportedLayout) in reportedLayoutsByNodeId) {
            val yogaNode = nodesById[id]?.yogaNode ?: continue
            val layout = mapOf(
                "x" to yogaNode.layoutX,
                "y" to yogaNode.layoutY,
                "width" to yogaNode.layoutWidth,
                "height" to yogaNode.layoutHeight,
            )
            if (yogaNode.layoutWidth.isNaN() || layout == reportedLayout) continue

            reportedLayoutsByNodeId[id] = layout
            changedLayouts.add(layout + ("id" to id))
        }
        if (changedLayouts.isEmpty()) return

        evaluate { runtime?.call("__layoutsChanged", changedLayouts) }
    }

    private fun dispatchEvent(eventName: String, id: Int, payload: Any? = null) {
        evaluate { runtime?.call("__dispatch", id, eventName, payload) }
    }

    private fun dismissKeyboard() {
        val inputMethodManager = activity.getSystemService(InputMethodManager::class.java)
        inputMethodManager.hideSoftInputFromWindow(rootView.windowToken, 0)
        activity.currentFocus?.clearFocus()
    }

    private fun setInputFocused(id: Int, focused: Boolean) {
        val textInput = nodesById[id]?.view as? TextInputView ?: return

        if (!focused) {
            if (textInput.hasFocus()) hideKeyboard(textInput)
            return
        }

        textInput.requestFocus()
        // After the keyboard has switched to the field, or it ignores the call.
        textInput.post {
            activity.getSystemService(InputMethodManager::class.java).showSoftInput(textInput, 0)
        }
    }

    private fun setText(text: String, id: Int) {
        val node = nodesById[id] ?: return

        (node.view as? TextView)?.text = node.withLineHeight(text)
        node.markContentChanged()
    }

    private fun setProp(key: String, value: Any?, id: Int) {
        val node = nodesById[id] ?: return
        val view = node.view

        if (key !in VIEW_PROPS && view is PluginView) return view.setProp(key, value)

        when (key) {
            "style" -> {
                @Suppress("UNCHECKED_CAST")
                node.applyStyle(value as? Map<String, Any?> ?: emptyMap())
            }

            "title" -> {
                (view as? TextView)?.text = value as? String
                (view as? ScreenView)?.header?.setTitle(value as? String)
                node.markContentChanged()
            }

            "headerShown" -> (view as? ScreenView)?.headerShown = isTruthyAttribute(value)

            "headerLargeTitle" -> (view as? ScreenView)?.header?.isLarge = isTruthyAttribute(value)

            "headerTintColor" -> (view as? ScreenView)?.header?.tintColor = androidColor(value)

            "headerRightItems" -> (view as? ScreenView)?.header?.setItems(value, side = "right")

            "headerLeftItems" -> (view as? ScreenView)?.header?.setItems(value, side = "left")

            "navigationIcon" -> (view as? NavigationIconView)?.icon = value as? Map<*, *> ?: emptyMap<String, Any>()

            "iconSize" -> (view as? NavigationIconView)?.size = (value as? Number)?.toFloat() ?: 24f

            "iconTint" -> (view as? NavigationIconView)?.tint = androidColor(value)

            "headerSearchBar" -> (view as? ScreenView)?.header?.setSearchBar(value as? Map<*, *>)

            "stackPresentation" -> (view as? ScreenView)?.stackPresentation = value as? String ?: "push"

            "animation" -> (view as? ScreenView)?.animation = value as? String ?: "default"

            "sheetDetents" -> (view as? ScreenView)?.sheetDetents =
                (value as? List<*>)?.mapNotNull { (it as? Number)?.toFloat() }?.ifEmpty { null } ?: listOf(1f)

            "preventsRemove" -> (view as? ScreenView)?.preventsRemove = isTruthyAttribute(value)

            "hasCustomHeader" -> (view as? ScreenView)?.hasCustomHeader = isTruthyAttribute(value)

            "tabBarItem" -> (view as? ScreenView)?.tabBarItem = value as? Map<*, *> ?: emptyMap<String, Any>()

            "selectedIndex" -> {
                (view as? TabBarView)?.selectedIndex = int(value)
                (view as? PagerView)?.selectedIndex = int(value)
            }

            "activeTintColor" -> (view as? TabBarView)?.activeTintColor = androidColor(value)

            "inactiveTintColor" -> (view as? TabBarView)?.inactiveTintColor = androidColor(value)

            "barBackgroundColor" -> (view as? TabBarView)?.barBackgroundColor = androidColor(value)

            "drawerOpen" -> {
                (view as? DrawerLayoutView)?.setOpen(isTruthyAttribute(value))
                updateCanGoBack()
            }

            "drawerPosition" -> (view as? DrawerLayoutView)?.isOnRight = value == "right"

            "drawerSwipeEnabled" -> (view as? DrawerLayoutView)?.isSwipeEnabled = value == null || isTruthyAttribute(value)

            "tabBarHidden" -> (view as? TabBarView)?.barHidden = isTruthyAttribute(value)

            "visible" -> modalHostsByNodeId[id]?.setVisible(isTruthyAttribute(value))

            "animationType" -> modalHostsByNodeId[id]?.animationType = value as? String ?: "none"

            "presentationStyle" -> modalHostsByNodeId[id]?.presentationStyle = value as? String ?: "fullScreen"

            "transparent" -> modalHostsByNodeId[id]?.transparent = isTruthyAttribute(value)

            // A scroll view pads its scrollable area by the system bars it's under, unless "never".
            "contentInsetAdjustmentBehavior" -> if (view is ScrollContainerView) {
                val systemBars = if (value == null || value == "never") 0 else SYSTEM_BARS
                node.insetTypes = (node.insetTypes and IME) or systemBars
            }

            // The keyboard pads it too, and the focused input scrolls above it.
            "automaticallyAdjustKeyboardInsets" -> if (view is ScrollContainerView) {
                val keyboard = if (isTruthyAttribute(value)) IME else 0
                node.insetTypes = (node.insetTypes and IME.inv()) or keyboard
            }

            "horizontal" -> setScrollDirection(node, isTruthyAttribute(value))

            "pagingEnabled" -> (view as? ScrollContainerView)?.pagingEnabled = isTruthyAttribute(value)
            "scrollEventThrottle" -> (view as? ScrollContainerView)?.scrollEventThrottle = (value as? Number)?.toLong() ?: 0

            "showsHorizontalScrollIndicator" -> (view as? ScrollContainerView)?.showsHorizontalScrollIndicator = isTruthyAttribute(value)

            "showsVerticalScrollIndicator" -> (view as? ScrollContainerView)?.showsVerticalScrollIndicator = isTruthyAttribute(value)

            // A new handler on every render re-registers: only a first one waits for a report.
            "onLayout" -> if (!isTruthyAttribute(value)) reportedLayoutsByNodeId.remove(id)
                else if (id !in reportedLayoutsByNodeId) reportedLayoutsByNodeId[id] = null

            "onScroll" -> (view as? ScrollContainerView)?.onScroll = if (isTruthyAttribute(value)) reportScroll(node, id) else null

            "value" -> {
                (view as? TextInputView)?.let { textInput ->
                    val update = value as? Map<*, *> ?: return@let
                    val text = update["text"] as? String ?: ""
                    val applied = textInput.setTextFromJavaScript(text, (update["eventCount"] as? Number)?.toInt() ?: 0)

                    // clear(): reported as typing, after any keystroke already on its way, so JS ends with it.
                    if (applied && update["reports"] == true) {
                        dispatchEvent("changetext", id, mapOf("text" to text, "eventCount" to textInput.nextEventCount()))
                    }
                }
                (view as? ToggleSwitch)?.setCheckedFromJavaScript(isTruthyAttribute(value))
            }

            "accessibility" -> view.applyAccessibility(value as? Map<*, *> ?: emptyMap<Any, Any>())

            "disabled" -> {
                view.isEnabled = !isTruthyAttribute(value)
                if (view is TextView && view !is EditText) view.alpha = if (view.isEnabled) 1f else 0.38f
            }

            "onRefresh" -> (view as? ScrollContainerView)?.onRefresh = if (isTruthyAttribute(value)) {
                { dispatchEvent("refresh", id) }
            } else {
                null
            }

            "refreshing" -> (view as? ScrollContainerView)?.setRefreshing(isTruthyAttribute(value))

            "edges" -> if (view is SafeAreaView) {
                val edges = (value as? List<*>) ?: EDGE_NAMES
                view.paddedEdges = EDGE_NAMES.map { it in edges }
                node.insetPadding = emptyList() // padded again on the next layout pass
                rootView.requestLayout()
            }

            "keyboardDismissMode" -> (view as? ScrollContainerView)?.keyboardDismissMode = value as? String ?: "none"

            "keyboardShouldPersistTaps" -> (view as? ScrollContainerView)?.dismissesKeyboardOnTap = (value as? String ?: "never") == "never"

            "onPan", "onPinch", "onRotate" -> gestureReporter(id, view)?.setReporting(key.drop(2).lowercase(), isTruthyAttribute(value))

            "animating" -> view.visibility = if (isTruthyAttribute(value)) View.VISIBLE else View.INVISIBLE

            "size" -> if (view is ProgressBar) setIndicatorSize(node, value as? String ?: "medium")

            "color" -> (view as? ProgressBar)?.indeterminateTintList = androidColor(value)?.let(ColorStateList::valueOf)

            "placeholder" -> (view as? EditText)?.hint = value as? String

            "secureTextEntry" -> (view as? TextInputView)?.isSecure = isTruthyAttribute(value)
            "keyboardType" -> (view as? TextInputView)?.keyboardType = value as? String
            "autoCapitalize" -> (view as? TextInputView)?.autoCapitalize = value as? String
            "autoCorrect" -> (view as? TextInputView)?.autoCorrect = value?.let { isTruthyAttribute(it) }
            "autoComplete" -> (view as? TextInputView)?.autoComplete = value as? String
            "returnKeyType" -> (view as? TextInputView)?.returnKeyType = value as? String

            "source" -> (view as? RemoteImageView)?.load(value as? String)

            "cache" -> (view as? RemoteImageView)?.cachePolicy = value as? String ?: "disk"
            "resizeMode" -> (view as? RemoteImageView)?.scaleType = RemoteImageView.scaleTypes[value] ?: ImageView.ScaleType.CENTER_CROP

            "onLongPress" -> (view as? PressableView)?.reportsLongPress = isTruthyAttribute(value)

            else -> {} // event props (onPress...): the handler lives in JS
        }
    }

    private fun setScrollDirection(node: NativeNode, horizontal: Boolean) {
        val scrollView = node.view as? ScrollContainerView ?: return

        node.yogaNode.setFlexDirection(if (horizontal) YogaFlexDirection.ROW else YogaFlexDirection.COLUMN)
        scrollView.setHorizontal(horizontal)
    }

    /**
     * `Animated.event` on a scroll view (its offset) or a gesture (its fields): they drive the values,
     * with no JS per frame.
     */
    private fun setAnimatedEvent(eventName: String, mapping: Map<*, *>?, viewId: Int) {
        val view = nodesById[viewId]?.view ?: return

        if (view is PagerView && eventName == "pagescroll") {
            val positionNodeId = (mapping?.get("position") as? Number)?.toInt()

            view.onPositionChange = positionNodeId?.let { nodeId -> { position -> animatedGraph.setValue(position, nodeId) } }
            return
        }

        val scrollView = view as? ScrollContainerView
        if (scrollView == null || eventName != "scroll") {
            val fieldsToNodeIds = mapping?.entries?.associate { (field, nodeId) -> field.toString() to int(nodeId) }
            gestureReporter(viewId, view)?.setAnimatedMapping(eventName, fieldsToNodeIds)
            return
        }

        if (mapping == null) {
            scrollView.onOffsetChange = null
            return
        }

        val xNodeId = (mapping["x"] as? Number)?.toInt()
        val yNodeIds = listOf("y", "visibleTop").mapNotNull { (mapping[it] as? Number)?.toInt() }
        scrollView.onOffsetChange = { x, y ->
            xNodeId?.let { animatedGraph.setValue(x / density.toDouble(), it) }
            yNodeIds.forEach { animatedGraph.setValue(y / density.toDouble(), it) }
        }
    }

    /** Gestures are on <View>s, which are containers. */
    private fun gestureReporter(id: Int, view: View): GestureReporter? {
        if (view !is ContainerView) return null

        return gestureReportersByNodeId.getOrPut(id) { makeGestureReporter(id, view) }
    }

    private fun makeGestureReporter(id: Int, view: ContainerView) =
        GestureReporter(
            view,
            report = { eventName, payload -> dispatchEvent(eventName, id, payload) },
            setAnimatedValue = { nodeId, value -> animatedGraph.setValue(value, nodeId) },
        )

    private fun reportScroll(node: NativeNode, id: Int): (Int, Int) -> Unit = { x, y ->
        val payload = mapOf(
            "x" to x / density,
            "y" to y / density,
            "visibleTop" to y / density,
            "width" to node.view.width / density,
            "height" to node.view.height / density,
        )
        dispatchEvent("scroll", id, payload)
    }

    /**
     * Fits views to the system bars and the keyboard: safe area views and scroll views are padded by what
     * they're under, a screen's header extends under the status bar, a tab bar under the navigation bar
     * (and its screens stop above it), a sheet starts below the status bar. Returns whether the layout
     * needs another pass.
     */
    private fun applyInsets(): Boolean {
        val windowInsets = currentWindowInsets() ?: return false
        var didChange = false

        updateWindowSafeAreaInsets(windowInsets.getInsets(SYSTEM_BARS))

        for (node in nodesById.values.filter { it.view.isAttachedToWindow }) {
            didChange = when (val view = node.view) {
                is ScreenView -> fitScreen(node, view, windowInsets)
                is TabBarView -> fitTabBar(node, view, windowInsets)
                is ScrollContainerView -> {
                    if (node.insetTypes != 0) fitScrollContent(view, windowInsets.getInsets(node.insetTypes))
                    false
                }
                else -> node.insetTypes != 0 && padByInsets(node, windowInsets.getInsets(node.insetTypes))
            } || didChange
        }

        return didChange
    }

    private fun currentWindowInsets(): WindowInsetsCompat? = windowInsets ?: ViewCompat.getRootWindowInsets(rootView)

    private fun fitScreen(node: NativeNode, screen: ScreenView, windowInsets: WindowInsetsCompat): Boolean {
        var didChange = false

        val sheet = screen.sheetOwner

        // A screen pushed inside a sheet takes its place; one no longer in a sheet fills its stack again.
        val top = if (sheet != null) {
            val topLimit = windowInsets.getInsets(SYSTEM_BARS).top / density + SHEET_TOP_GAP
            val stackHeight = node.yogaNode.owner?.layoutHeight ?: 0f

            screen.sheetTopLimit = topLimit * density
            sheetTop(sheet.sheetLayoutFraction, stackHeight, topLimit)
        } else {
            0f
        }

        if (node.yogaNode.getPosition(YogaEdge.TOP).value != top) {
            node.yogaNode.setPosition(YogaEdge.TOP, top)
            didChange = true
        }

        screen.topInset = (overlap(screen, windowInsets.getInsets(SYSTEM_BARS))[1] * density).toInt()

        val contentTop = screen.contentTop

        reportScreenSafeAreaInsets(screen, contentTop, windowInsets)
        if (node.yogaNode.getPadding(YogaEdge.TOP).value != contentTop) {
            node.yogaNode.setPadding(YogaEdge.TOP, contentTop)
            didChange = true
        }

        return didChange
    }

    /** For useSafeAreaInsets() in the screen: below a visible header, the top has none. */
    private fun reportScreenSafeAreaInsets(screen: ScreenView, contentTop: Float, windowInsets: WindowInsetsCompat) {
        val (left, top, right, bottom) = overlap(screen, windowInsets.getInsets(SYSTEM_BARS))
        val insets = listOf(left, (top - contentTop).coerceAtLeast(0f), right, bottom)

        if (insets == screen.reportedSafeAreaInsets) return

        screen.reportedSafeAreaInsets = insets
        screen.onEvent("safeareainsetschange", edgeInsetsPayload(insets))
    }

    private fun updateWindowSafeAreaInsets(insets: Insets) {
        val nextInsets = edgeInsetsPayload(listOf(insets.left, insets.top, insets.right, insets.bottom).map { it / density })

        if (nextInsets == windowSafeAreaInsets) return

        windowSafeAreaInsets = nextInsets
        evaluate { runtime?.call("__safeAreaInsetsChanged", nextInsets) }
    }

    private fun edgeInsetsPayload(insets: List<Float>): Map<String, Float> = EDGE_NAMES.zip(insets).toMap()

    private fun fitTabBar(node: NativeNode, tabBar: TabBarView, windowInsets: WindowInsetsCompat): Boolean {
        tabBar.bottomInset = (overlap(tabBar, windowInsets.getInsets(SYSTEM_BARS))[3] * density).toInt()

        var didChange = false
        for (index in 0 until node.yogaNode.childCount) {
            val screen = node.yogaNode.getChildAt(index)
            if (screen.getPosition(YogaEdge.BOTTOM).value == tabBar.barHeight) continue

            screen.setPosition(YogaEdge.BOTTOM, tabBar.barHeight)
            didChange = true
        }

        return didChange
    }

    private fun fitScrollContent(scrollView: ScrollContainerView, insets: Insets) {
        val (left, top, right, bottom) = overlap(scrollView, insets).map { (it * density).toInt() }
        scrollView.setContentInsets(left, top, right, bottom)
    }

    private fun padByInsets(node: NativeNode, insets: Insets): Boolean {
        val paddedEdges = (node.view as? SafeAreaView)?.paddedEdges
        val padding = overlap(node.view, insets).mapIndexed { index, inset ->
            if (paddedEdges?.get(index) == false) 0f else inset
        }
        if (padding == node.insetPadding) return false

        node.insetPadding = padding
        EDGES.forEachIndexed { index, edge -> node.yogaNode.setPadding(edge, padding[index]) }

        return true
    }

    /**
     * How far each inset reaches into the view, in dp: left, top, right, bottom. From the view's place in
     * the window without transforms, so a sliding screen keeps its insets.
     */
    private fun overlap(view: View, insets: Insets): List<Float> {
        val window = view.rootView
        val (x, y) = view.offsetIn(window)
        val distanceToRight = window.width - x - view.width
        val distanceToBottom = window.height - y - view.height

        return listOf(
            insets.left - x,
            insets.top - y,
            insets.right - distanceToRight,
            insets.bottom - distanceToBottom,
        ).map { it.coerceAtLeast(0) / density }
    }

    private companion object {
        const val TAG = "nativue"
        /** The console's levels as logcat's; log and info are INFO. */
        val LOG_PRIORITIES = mapOf("debug" to Log.DEBUG, "warn" to Log.WARN, "error" to Log.ERROR)
        const val JAVASCRIPT_STACK_SIZE = 8L * 1024 * 1024
        const val SYMBOLICATE_TIMEOUT_MS = 2000
        const val RECONNECT_DELAY_MS = 2000L
        const val BUTTON_TINT = 0xFF007AFF.toInt()
        /** What nativue applies to any view, plugin views included: style, accessibility, layout and gestures. */
        val VIEW_PROPS = setOf("style", "accessibility", "onLayout", "onPan", "onPinch", "onRotate")
        val EDGES = listOf(YogaEdge.LEFT, YogaEdge.TOP, YogaEdge.RIGHT, YogaEdge.BOTTOM)
        val EDGE_NAMES = listOf("left", "top", "right", "bottom")
        val SYSTEM_BARS = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        val IME = WindowInsetsCompat.Type.ime()
        const val SHEET_TOP_GAP = 12f

        const val DEV_SERVER_PORT = 40836 // 0x9F84, from #0E9F84, the nativue green

        fun int(value: Any?): Int = (value as Number).toInt()

        /** `<ScrollView horizontal>` arrives as an empty string, `:horizontal="true"` as a boolean. */
        fun isTruthyAttribute(value: Any?): Boolean = when (value) {
            is Boolean -> value
            is String -> value != "false"
            else -> false
        }
    }
}
