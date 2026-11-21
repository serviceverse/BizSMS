package com.msg

import android.content.Context
import android.provider.CallLog
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import android.util.Log

class MyCallStateListener(
        private val context: Context,
        private val onEvent: (String, String?) -> Unit
) : TelephonyCallback(), TelephonyCallback.CallStateListener {

    private var isRinging = false
    private var isAnswered = false

    override fun onCallStateChanged(state: Int) {
        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                isRinging = true
                Log.d("📞", "Phone ringing")
                onEvent("IncomingCall", null)
            }
            TelephonyManager.CALL_STATE_OFFHOOK -> {
                isAnswered = true
                Log.d("📞", "Call answered / offhook")
                onEvent("AnsweredCall", null)
            }
            TelephonyManager.CALL_STATE_IDLE -> {
                Log.d("📞", "Call ended or missed (idle)")
                val wasIncoming = isRinging
                val wasCallAnswered = isRinging && isAnswered
                val wasCallMissed = isRinging && !isAnswered

                // Reset flags for subsequent calls
                isRinging = false
                isAnswered = false

                // If phone went offhook without prior ringing, it was an OUTGOING call. Skip!
                if (!wasIncoming) {
                    Log.d("📞", "Outgoing call or non-incoming event. Skipping auto-reply.")
                    return
                }

                val lastCall = getLastCallDetails()
                val number = lastCall?.first

                if (wasCallAnswered) {
                    Log.d("📞", "Emitting CallCompleted for $number")
                    onEvent("CallCompleted", number)
                } else if (wasCallMissed) {
                    Log.d("📞", "Emitting CallMissed for $number")
                    onEvent("CallMissed", number)
                }
            }
        }
    }

    fun getLastCallNumber(): String? {
        return getLastCallDetails()?.first
    }

    fun getLastCallDetails(): Pair<String, String>? {
        return try {
            val resolver = context.contentResolver
            val cursor =
                    resolver.query(
                            CallLog.Calls.CONTENT_URI,
                            arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE),
                            null,
                            null,
                            "${CallLog.Calls.DATE} DESC"
                    )
            cursor?.use {
                if (it.moveToFirst()) {
                    val number = it.getString(it.getColumnIndexOrThrow(CallLog.Calls.NUMBER))
                    val type = it.getInt(it.getColumnIndexOrThrow(CallLog.Calls.TYPE))
                    val date = it.getLong(it.getColumnIndexOrThrow(CallLog.Calls.DATE))
                    val now = System.currentTimeMillis()
                    // Discard stale call logs older than 60 seconds
                    if (now - date > 60000) {
                        Log.d("📞", "CallLog entry is stale (${now - date}ms old). Discarding.")
                        return null
                    }
                    val typeStr = when (type) {
                        CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                        CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                        CallLog.Calls.MISSED_TYPE -> "MISSED"
                        CallLog.Calls.REJECTED_TYPE -> "REJECTED"
                        else -> "OTHER"
                    }
                    Log.d("📞", "Last call: $number, type: $typeStr")
                    Pair(number, typeStr)
                } else null
            }
        } catch (e: Exception) {
            Log.e("📞", "Failed to read call log", e)
            null
        }
    }
}
