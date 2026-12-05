package dev.nativue

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Typeface
import android.util.Log
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.TypefaceCompat

/**
 * The fonts the app bundles (resources with `font: true`), as `fontFamily` finds them: for packages' views
 * too, so a font has the same name everywhere.
 */
object BundledFonts {
    private val familiesByName = mutableMapOf<String, Typeface?>()

    /**
     * res/font/<family>, lowercase with underscores ("Anton" is anton): a font file, or a family XML whose
     * closest face the weight and style pick. Null, warning once, when there's none.
     */
    fun typeface(context: Context, family: String, weight: Int = 400, isItalic: Boolean = false): Typeface? =
        familyTypeface(context, family)?.let { TypefaceCompat.create(context, it, weight, isItalic) }

    private fun familyTypeface(context: Context, family: String): Typeface? {
        if (family in familiesByName) return familiesByName[family]

        val name = family.lowercase().replace(Regex("[^a-z0-9_]"), "_")
        @SuppressLint("DiscouragedApi") // the name comes from JS, so there's no R.font constant
        val id = context.resources.getIdentifier(name, "font", context.packageName)
        // One that can't load (a family XML naming a face that isn't there) falls back too.
        val typeface = if (id == 0) null else runCatching { ResourcesCompat.getFont(context, id) }.getOrNull()

        if (typeface == null) Log.w("nativue", "No font named $family: add res/font/$name to the app's resources, with font: true")
        familiesByName[family] = typeface

        return typeface
    }
}
