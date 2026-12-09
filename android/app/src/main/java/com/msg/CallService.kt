package com.msg

import android.content.Context
import android.os.Build
import android.telephony.PhoneStateListener
import android.telephony.TelephonyManager
import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.DeviceEventManagerModule

class CallService(private val reactContext: ReactApplicationContext) {
    private var telephonyManager: TelephonyManager? = null
    private var callStateHelper: CallStateHelper? = null
    private var modernCallback: Any? = null
    private var legacyListener: LegacyCallStateListener? = null

    fun startListening() {
        telephonyManager =
            reactContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager

        callStateHelper = CallStateHelper(reactContext) { event, number ->
            Log.d("📞 Event", "Event: $event Number: $number")
            sendEvent(event, number ?: "Unknown")
        }

        val helper = callStateHelper ?: return

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // Android 12+ (API 31+) uses TelephonyCallback
                val callback = ModernCallCallback(helper)
                modernCallback = callback
                telephonyManager?.registerTelephonyCallback(
                    reactContext.mainExecutor,
                    callback
                )
                Log.d("📞 CallService", "Registered ModernCallCallback (API >= 31)")
            } else {
                // Android 7.0 - 11 (API 24 - 30) uses PhoneStateListener
                @Suppress("DEPRECATION")
                val listener = LegacyCallStateListener(helper)
                legacyListener = listener
                @Suppress("DEPRECATION")
                telephonyManager?.listen(
                    listener,
                    PhoneStateListener.LISTEN_CALL_STATE
                )
                Log.d("📞 CallService", "Registered LegacyCallStateListener (API < 31)")
            }
        } catch (e: Exception) {
            Log.e("📞 CallService", "Failed to start telephony listener", e)
        }
    }

    fun stopListening() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                modernCallback?.let {
                    (it as? ModernCallCallback)?.let { cb ->
                        telephonyManager?.unregisterTelephonyCallback(cb)
                    }
                }
                modernCallback = null
            } else {
                legacyListener?.let {
                    @Suppress("DEPRECATION")
                    telephonyManager?.listen(it, PhoneStateListener.LISTEN_NONE)
                }
                legacyListener = null
            }
        } catch (e: Exception) {
            Log.e("📞 CallService", "Error stopping telephony listener", e)
        }
    }

    private fun sendEvent(event: String, number: String) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(event, number)
    }
}
