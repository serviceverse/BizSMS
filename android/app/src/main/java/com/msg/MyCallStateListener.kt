package com.msg

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.CallLog
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import android.util.Log
import androidx.annotation.RequiresApi

/**
 * Shared helper for call state transitions and CallLog lookup.
 * Handles detection of incoming ringing, answered, missed, and outgoing calls
 * across all Android versions (Android 7.0 / API 24 through Android 14+ / API 34+).
 */
class CallStateHelper(
    private val context: Context,
    private val onEvent: (String, String?) -> Unit
) {
    private var isRinging = false
    private var isAnswered = false

    fun onCallStateChanged(state: Int, incomingNumber: String? = null) {
        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                isRinging = true
                Log.d("📞 CallState", "Phone ringing. Incoming: $incomingNumber")
                if (!incomingNumber.isNullOrBlank()) {
                    CallReceiver.savedIncomingNumber = incomingNumber
                }
                onEvent("IncomingCall", incomingNumber)
            }
            TelephonyManager.CALL_STATE_OFFHOOK -> {
                isAnswered = true
                Log.d("📞 CallState", "Call answered / offhook")
                onEvent("AnsweredCall", null)
            }
            TelephonyManager.CALL_STATE_IDLE -> {
                Log.d("📞 CallState", "Call ended or missed (idle)")
                val wasIncoming = isRinging
                val wasActiveOrRinging = isRinging || isAnswered
                val wasCallAnswered = isRinging && isAnswered
                val wasCallMissed = isRinging && !isAnswered

                // Reset flags for subsequent calls
                isRinging = false
                isAnswered = false

                if (!wasActiveOrRinging) {
                    return
                }

                Thread {
                    try {
                        Thread.sleep(900) // Delay to ensure Android writes CallLog
                    } catch (e: Exception) {}

                    // Always notify JS that the system CallLog has a new entry (incoming, missed, or outgoing)
                    onEvent("CallLogUpdated", null)

                    // Advance Auto-Caller if an outgoing auto-redial attempt just ended
                    if (!wasIncoming) {
                        AutoCallerManager.onCallDisconnected(context, wasAnsweredHint = false)
                        Log.d("📞 CallState", "Outgoing call ended. Skipping auto-reply.")
                        return@Thread
                    }

                    val lastCall = getLastCallDetails() ?: CallReceiver.savedIncomingNumber?.let { 
                        Pair(it, if (wasCallAnswered) "INCOMING" else "MISSED") 
                    }
                    val number = lastCall?.first

                    if (wasCallAnswered) {
                        Log.d("📞 CallState", "Emitting CallCompleted for $number")
                        onEvent("CallCompleted", number)
                    } else if (wasCallMissed) {
                        Log.d("📞 CallState", "Emitting CallMissed for $number")
                        onEvent("CallMissed", number)
                    }
                }.start()
            }
        }
    }

    fun getLastCallNumber(): String? {
        return getLastCallDetails()?.first
    }

    fun getLastCallDetails(): Pair<String, String>? {
        return try {
            val resolver = context.contentResolver
            val cursor = resolver.query(
                CallLog.Calls.CONTENT_URI,
                arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE, CallLog.Calls.DURATION),
                null,
                null,
                "${CallLog.Calls.DATE} DESC"
            )
            cursor?.use {
                if (it.moveToFirst()) {
                    val number = it.getString(it.getColumnIndexOrThrow(CallLog.Calls.NUMBER))
                    val type = it.getInt(it.getColumnIndexOrThrow(CallLog.Calls.TYPE))
                    val date = it.getLong(it.getColumnIndexOrThrow(CallLog.Calls.DATE))
                    val duration = it.getLong(it.getColumnIndexOrThrow(CallLog.Calls.DURATION))
                    val callEndTime = date + (duration * 1000)
                    val now = System.currentTimeMillis()
                    // Discard call if it ended more than 5 minutes ago
                    if (now - callEndTime > 5 * 60 * 1000) {
                        Log.d("📞 CallState", "CallLog entry ended more than 5 minutes ago. Discarding.")
                        return null
                    }
                    val typeStr = when (type) {
                        CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                        CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                        CallLog.Calls.MISSED_TYPE -> "MISSED"
                        CallLog.Calls.REJECTED_TYPE -> "REJECTED"
                        else -> "OTHER"
                    }
                    Log.d("📞 CallState", "Last call: $number, type: $typeStr")
                    Pair(number, typeStr)
                } else null
            }
        } catch (e: Exception) {
            Log.e("📞 CallState", "Failed to read call log", e)
            null
        }
    }
}

/**
 * Android 12+ (API 31+) CallStateListener using TelephonyCallback.
 * Isolated in a separate class so Android runtime does not fail class verification on API < 31.
 */
@RequiresApi(Build.VERSION_CODES.S)
class ModernCallCallback(
    private val helper: CallStateHelper
) : TelephonyCallback(), TelephonyCallback.CallStateListener {
    override fun onCallStateChanged(state: Int) {
        helper.onCallStateChanged(state, null)
    }
}

/**
 * Legacy PhoneStateListener for Android 7.0 through Android 11 (API 24 to API 30).
 * Safe to use across all older Android versions.
 */
@Suppress("DEPRECATION")
class LegacyCallStateListener(
    private val helper: CallStateHelper
) : PhoneStateListener() {
    override fun onCallStateChanged(state: Int, phoneNumber: String?) {
        super.onCallStateChanged(state, phoneNumber)
        helper.onCallStateChanged(state, phoneNumber)
    }
}
