package dev.nativue.maps.maplibre

import android.location.Location
import android.os.Looper
import org.maplibre.android.location.engine.LocationEngine
import org.maplibre.android.location.engine.LocationEngineCallback
import org.maplibre.android.location.engine.LocationEngineRequest
import org.maplibre.android.location.engine.LocationEngineResult

/**
 * The location component's engine, also reporting each location it gets: MapLibre 13 has no listener
 * for them, and a second request on the same engine isn't delivered the same locations.
 */
internal class ReportingLocationEngine(
    private val engine: LocationEngine,
    private val report: (Location) -> Unit,
) : LocationEngine by engine {
    private val reportingCallbacks = mutableMapOf<LocationEngineCallback<LocationEngineResult>, LocationEngineCallback<LocationEngineResult>>()

    override fun requestLocationUpdates(
        request: LocationEngineRequest,
        callback: LocationEngineCallback<LocationEngineResult>,
        looper: Looper?,
    ) {
        val reportingCallback = reportingCallbacks.getOrPut(callback) {
            object : LocationEngineCallback<LocationEngineResult> {
                override fun onSuccess(result: LocationEngineResult) {
                    result.lastLocation?.let(report)
                    callback.onSuccess(result)
                }

                override fun onFailure(exception: Exception) = callback.onFailure(exception)
            }
        }

        engine.requestLocationUpdates(request, reportingCallback, looper)
    }

    override fun removeLocationUpdates(callback: LocationEngineCallback<LocationEngineResult>) =
        engine.removeLocationUpdates(reportingCallbacks.remove(callback) ?: callback)
}
