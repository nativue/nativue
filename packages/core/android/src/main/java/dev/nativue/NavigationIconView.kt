package dev.nativue

import android.content.Context
import android.content.res.ColorStateList
import android.widget.ImageView

/** View behind <NavigationIcon>: an icon as the native bars take it, for the bars and drawers drawn in Vue. */
class NavigationIconView(context: Context) : ImageView(context) {
    var icon: Map<*, *> = emptyMap<String, Any>()
        set(value) {
            field = value
            update()
        }

    /** dp */
    var size = 24f
        set(value) {
            field = value
            update()
        }

    var tint: Int? = null
        set(value) {
            field = value
            imageTintList = value?.let(ColorStateList::valueOf)
        }

    init {
        scaleType = ScaleType.FIT_CENTER
    }

    private fun update() = NavigationIcons.show(icon, this, dp(size))
}
