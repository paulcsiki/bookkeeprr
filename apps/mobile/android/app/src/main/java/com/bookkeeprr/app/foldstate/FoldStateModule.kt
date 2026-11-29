package com.bookkeeprr.app.foldstate

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.util.Consumer
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import androidx.window.layout.WindowLayoutInfo
import androidx.window.java.layout.WindowInfoTrackerCallbackAdapter
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * Reports the Jetpack WindowManager folding feature (posture, hinge rectangle) to
 * JS. Contract:
 * `getCurrent(): Promise<payload | null>` and the `bookkeeprrFoldChanged` device
 * event with the same payload; `null` means the window has no folding feature
 * (a normal phone, or a folded cover screen). Bounds are dp in window coordinates.
 */
class FoldStateModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

  private val main = Handler(Looper.getMainLooper())
  private var adapter: WindowInfoTrackerCallbackAdapter? = null
  private var attachedTo: Activity? = null
  private var hasValue = false
  // JS has asked (getCurrent) at least once, so it listens: attach as soon as an Activity exists.
  private var requested = false
  private var latest: FoldingFeature? = null
  private var latestDensity = 1f
  private val waiting = mutableListOf<Promise>()

  private val consumer = Consumer<WindowLayoutInfo> { info -> publish(info) }

  init {
    reactContext.addLifecycleEventListener(this)
    // The Activity may already exist when the module is created.
    main.post { if (reactContext.currentActivity != null) attach() }
  }

  override fun getName() = NAME

  @ReactMethod
  fun getCurrent(promise: Promise) {
    main.post {
      requested = true
      attach()
      if (hasValue) {
        promise.resolve(current())
      } else {
        waiting.add(promise)
        // No first callback (no activity yet, or a build without the feature): "no signal".
        main.postDelayed({ if (waiting.remove(promise)) promise.resolve(null) }, FIRST_VALUE_TIMEOUT_MS)
      }
    }
  }

  @ReactMethod fun addListener(eventName: String) {}

  @ReactMethod fun removeListeners(count: Double) {}

  private fun attach() {
    val activity = reactContext.currentActivity ?: return
    if (attachedTo === activity) return
    detach()
    val a = WindowInfoTrackerCallbackAdapter(WindowInfoTracker.getOrCreate(activity))
    a.addWindowLayoutInfoListener(activity, ContextCompat.getMainExecutor(activity), consumer)
    adapter = a
    attachedTo = activity
  }

  private fun detach() {
    adapter?.removeWindowLayoutInfoListener(consumer)
    adapter = null
    attachedTo = null
  }

  private fun publish(info: WindowLayoutInfo) {
    val feature = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull()
    latestDensity = attachedTo?.resources?.displayMetrics?.density ?: 1f
    latest = feature
    hasValue = true
    // Debug aid for the device harness (fold-ctl.py /native reads this line).
    Log.d(
        TAG,
        latest?.let {
          "feature state=${it.state} orientation=${it.orientation} separating=${it.isSeparating} " +
              "occlusion=${it.occlusionType} bounds=${it.bounds}"
        } ?: "feature none")
    waiting.toList().forEach { it.resolve(current()) }
    waiting.clear()
    if (reactContext.hasActiveReactInstance()) {
      reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(EVENT, current())
    }
  }

  private fun payload(f: FoldingFeature, density: Float): WritableMap {
    val b = f.bounds
    val bounds = Arguments.createMap().apply {
      putDouble("left", b.left / density.toDouble())
      putDouble("top", b.top / density.toDouble())
      putDouble("right", b.right / density.toDouble())
      putDouble("bottom", b.bottom / density.toDouble())
    }
    return Arguments.createMap().apply {
      putString("state", if (f.state == FoldingFeature.State.HALF_OPENED) "HALF_OPENED" else "FLAT")
      putString(
          "orientation",
          if (f.orientation == FoldingFeature.Orientation.HORIZONTAL) "HORIZONTAL" else "VERTICAL")
      putMap("bounds", bounds)
      putBoolean("isSeparating", f.isSeparating)
      putString(
          "occlusionType",
          if (f.occlusionType == FoldingFeature.OcclusionType.FULL) "FULL" else "NONE")
    }
  }

  /** A WritableMap can be consumed once by the bridge; build a fresh one per delivery. */
  private fun current(): WritableMap? = latest?.let { payload(it, latestDensity) }

  override fun onHostResume() {
    // Also when the first getCurrent() ran before any Activity existed.
    main.post { if (requested || waiting.isNotEmpty() || attachedTo != null || hasValue) attach() }
  }

  override fun onHostPause() {}

  override fun onHostDestroy() {
    main.post { detach() }
  }

  override fun invalidate() {
    reactContext.removeLifecycleEventListener(this)
    main.post { detach() }
    super.invalidate()
  }

  companion object {
    const val TAG = "BookkeeprrFoldState"
    const val NAME = "BookkeeprrFoldState"
    const val EVENT = "bookkeeprrFoldChanged"
    private const val FIRST_VALUE_TIMEOUT_MS = 1500L
  }
}
