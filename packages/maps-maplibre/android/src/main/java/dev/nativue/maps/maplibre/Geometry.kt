package dev.nativue.maps.maplibre

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import dev.nativue.maps.Coordinate
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

private const val PIN_WIDTH_DP = 28f
private const val PIN_HEIGHT_DP = 40f
private const val CIRCLE_POINTS = 64
private const val EARTH_RADIUS_METERS = 6_371_008.8

/** The default marker: a teardrop in [color] with a white dot, its tip at the bottom center. */
internal fun pinImage(color: Int, density: Float): Bitmap {
    val width = PIN_WIDTH_DP * density
    val height = PIN_HEIGHT_DP * density
    val bitmap = Bitmap.createBitmap(width.toInt(), height.toInt(), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val border = density
    val radius = width / 2 - border
    val centerX = width / 2
    val centerY = radius + border
    val tipY = height - border
    // Where the lines from the tip touch the circle, either side of straight down.
    val tangentDegrees = Math.toDegrees(acos(radius / (tipY - centerY).toDouble())).toFloat()
    val oval = RectF(centerX - radius, centerY - radius, centerX + radius, centerY + radius)
    val path = Path().apply {
        moveTo(centerX, tipY)
        arcTo(oval, 90 + tangentDegrees, 360 - 2 * tangentDegrees)
        close()
    }

    paint.color = color
    canvas.drawPath(path, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = border
    paint.color = Color.argb(60, 0, 0, 0)
    canvas.drawPath(path, paint)
    paint.style = Paint.Style.FILL
    paint.color = Color.WHITE
    canvas.drawCircle(centerX, centerY, radius * 0.4f, paint)

    return bitmap
}

/** A circle of [radiusMeters] around [center] on the globe, as a polygon's points. */
internal fun circle(center: Coordinate, radiusMeters: Double): List<Coordinate> {
    val latitude = Math.toRadians(center.latitude)
    val longitude = Math.toRadians(center.longitude)
    val angularDistance = radiusMeters / EARTH_RADIUS_METERS

    return (0 until CIRCLE_POINTS).map { index ->
        val bearing = 2 * Math.PI * index / CIRCLE_POINTS
        val pointLatitude = asin(sin(latitude) * cos(angularDistance) + cos(latitude) * sin(angularDistance) * cos(bearing))
        val pointLongitude = longitude + atan2(
            sin(bearing) * sin(angularDistance) * cos(latitude),
            cos(angularDistance) - sin(latitude) * sin(pointLatitude),
        )

        Coordinate(Math.toDegrees(pointLatitude), Math.toDegrees(pointLongitude))
    }
}
