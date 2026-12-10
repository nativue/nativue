package dev.nativue

import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.view.KeyEvent
import android.view.ViewTreeObserver
import android.widget.EditText
import androidx.activity.OnBackPressedCallback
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
        onBackPressedDispatcher.addCallback(this, backCallback)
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

    /** Enabled while the app has somewhere to go back: otherwise back leaves it (predictive back included). */
    private val backCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            if (bridge.goBack()) return

            // Nothing to go back to after all: back leaves, this time, and the next one asks again.
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
            isEnabled = true
        }
    }

    private fun setHandlesBack(handlesBack: Boolean) {
        backCallback.isEnabled = handlesBack
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode != KeyEvent.KEYCODE_R || currentFocus is EditText) return super.onKeyUp(keyCode, event)

        if (event.eventTime - lastRKeyTime < DOUBLE_PRESS_MS) bridge.reload()
        lastRKeyTime = event.eventTime

        return true
    }

    override fun onDestroy() {
        bridge.destroy()
        super.onDestroy()
    }
}

private const val DOUBLE_PRESS_MS = 500
