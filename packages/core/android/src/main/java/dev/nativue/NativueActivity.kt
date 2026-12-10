package dev.nativue

import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.ViewTreeObserver
import android.widget.EditText
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.activity.ComponentActivity
import androidx.annotation.RequiresApi
import androidx.fragment.app.FragmentActivity
import com.facebook.soloader.SoLoader

/** The app's activity: runs assets/main.bundle.js (or, in debug builds, the dev server's bundle). */
open class NativueActivity : FragmentActivity() {
    private lateinit var bridge: Bridge
    private var lastRKeyTime = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SoLoader.init(this, false) // Yoga loads its native library through it
        SystemBars.drawBehind(window)
        ThemeColors.update(this)

        val rootView = RootView(this)
        setContentView(rootView)
        keepSplashScreenUntilFirstRender(rootView)
        bridge = Bridge(this, rootView)
        bridge.onCanGoBackChange = ::setHandlesBack
        bridge.start()
        // Recreated (a configuration change, a restored process): the URL was already opened.
        if (savedInstanceState == null) intent.data?.let(::openURL)
    }

    private fun openURL(uri: Uri) {
        val url = uri.toString()

        if (!PluginRegistry.get(this).open(url)) bridge.openURL(url)
    }

    /**
     * The splash screen leaves on the window's first frame, which would be empty until JS renders: skip
     * frames until the first screen is in, and while JS keeps it (SplashScreen.preventAutoHide()), unless
     * there's an error to show.
     */
    private fun keepSplashScreenUntilFirstRender(rootView: RootView) {
        rootView.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                if ((rootView.childCount == 0 || bridge.keepsSplashScreen) && !bridge.showsError) return false

                rootView.viewTreeObserver.removeOnPreDrawListener(this)

                return true
            }
        })
    }

    /** Deep links while running: singleTask brings this activity back instead of starting another. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.let(::openURL)
    }

    /** The manifest's configChanges keep the activity (and the JS state) through uiMode changes. */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        bridge.onConfigurationChanged()
    }

    /** Android 13+ takes back gestures only when registered for (predictive back); older versions call onBackPressed. */
    private var predictiveBack: PredictiveBack? = null

    private fun setHandlesBack(handlesBack: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return

        val predictiveBack = predictiveBack ?: PredictiveBack(this) { bridge.goBack() }.also { predictiveBack = it }
        predictiveBack.setRegistered(handlesBack)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode != KeyEvent.KEYCODE_R || currentFocus is EditText) return super.onKeyUp(keyCode, event)

        if (event.eventTime - lastRKeyTime < DOUBLE_PRESS_MS) bridge.reload()
        lastRKeyTime = event.eventTime

        return true
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (!bridge.goBack()) super.onBackPressed()
    }

    override fun onDestroy() {
        bridge.destroy()
        super.onDestroy()
    }
}

/**
 * Its own class, created only on Android 13+: older versions can't load OnBackInvokedCallback, and a
 * release build crashes on launch if the activity itself refers to it.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private class PredictiveBack(private val activity: ComponentActivity, onBack: () -> Unit) {
    private val callback = OnBackInvokedCallback(onBack)

    fun setRegistered(isRegistered: Boolean) {
        val dispatcher = activity.onBackInvokedDispatcher
        if (isRegistered) dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
        else dispatcher.unregisterOnBackInvokedCallback(callback)
    }
}

private const val DOUBLE_PRESS_MS = 500
