package com.msg

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.InCallService
import android.telecom.VideoProfile
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Handles quick actions (Answer / Decline / Hang Up) tapped from the call notification banner.
 */
class CallNotificationReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        when (intent?.action) {
            ACTION_ANSWER_CALL -> BizInCallService.answerCurrentCall()
            ACTION_DECLINE_OR_END -> BizInCallService.rejectOrHangupCurrentCall()
            ACTION_STOP_AUTO_CALLER -> context?.let { AutoCallerManager.stop(it, "stopped") }
        }
    }

    companion object {
        const val ACTION_ANSWER_CALL = "com.msg.ACTION_ANSWER_CALL"
        const val ACTION_DECLINE_OR_END = "com.msg.ACTION_DECLINE_OR_END"
        const val ACTION_STOP_AUTO_CALLER = "com.msg.ACTION_STOP_AUTO_CALLER"
    }
}

/**
 * Android Telecom InCallService enabling BizSMS to function as a full Default Phone App
 * with incoming/outgoing call management, audio routing, DTMF tones, and lock-screen InCall UI.
 */
class BizInCallService : InCallService() {

    private var activeCallback: Call.Callback? = null

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
    }

    override fun onDestroy() {
        super.onDestroy()
        if (activeInstance === this) {
            activeInstance = null
        }
        cancelCallNotification(this)
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        Log.d("📞 BizInCallService", "onCallAdded state=${getCallStateCompat(call)}")

        // Detach previous callback if replacing
        currentCall?.let { prev ->
            activeCallback?.let { cb ->
                try {
                    prev.unregisterCallback(cb)
                } catch (_: Exception) {}
            }
        }

        currentCall = call
        val state = getCallStateCompat(call)
        currentCallState = state

        val callback = object : Call.Callback() {
            override fun onStateChanged(call: Call, newState: Int) {
                super.onStateChanged(call, newState)
                Log.d("📞 BizInCallService", "onStateChanged=$newState")
                currentCallState = newState
                if (newState == Call.STATE_ACTIVE) {
                    AutoCallerManager.onCallBecameActive()
                } else if (newState == Call.STATE_DISCONNECTED) {
                    AutoCallerManager.onCallDisconnected(applicationContext)
                }
                notifyUiAndNotification(call, newState)
            }

            override fun onDetailsChanged(call: Call, details: Call.Details) {
                super.onDetailsChanged(call, details)
                val st = getCallStateCompat(call)
                notifyUiAndNotification(call, st)
            }
        }
        activeCallback = callback
        call.registerCallback(callback)

        showCallNotification(call, state)
        launchInCallUi()
        onStateChangedListener?.invoke(call, state, callAudioState)
    }

    override fun onCallRemoved(call: Call) {
        super.onCallRemoved(call)
        Log.d("📞 BizInCallService", "onCallRemoved")

        activeCallback?.let { cb ->
            try {
                call.unregisterCallback(cb)
            } catch (_: Exception) {}
        }

        if (currentCall === call) {
            val remaining = calls.firstOrNull { it !== call }
            currentCall = remaining
            if (remaining != null) {
                val st = getCallStateCompat(remaining)
                currentCallState = st
                showCallNotification(remaining, st)
                onStateChangedListener?.invoke(remaining, st, callAudioState)
            } else {
                currentCallState = Call.STATE_DISCONNECTED
                activeCallback = null
                cancelCallNotification(this)
                AutoCallerManager.onCallDisconnected(applicationContext)
                onStateChangedListener?.invoke(null, Call.STATE_DISCONNECTED, null)
            }
        }
    }

    override fun onCallAudioStateChanged(audioState: CallAudioState?) {
        super.onCallAudioStateChanged(audioState)
        onStateChangedListener?.invoke(currentCall, currentCallState, audioState)
    }

    private fun notifyUiAndNotification(call: Call, state: Int) {
        if (state == Call.STATE_DISCONNECTED || state == Call.STATE_DISCONNECTING) {
            cancelCallNotification(this)
        } else {
            showCallNotification(call, state)
        }
        onStateChangedListener?.invoke(call, state, callAudioState)
    }

    private fun launchInCallUi() {
        try {
            val intent = Intent(this, InCallActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                )
            }
            startActivity(intent)
        } catch (e: Exception) {
            Log.w("📞 BizInCallService", "Direct launch notice (fullScreenIntent handles locked screens)", e)
        }
    }

    private fun showCallNotification(call: Call, state: Int) {
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val importance = NotificationManager.IMPORTANCE_HIGH
                val channel = NotificationChannel(CHANNEL_ID, "Active Phone Calls", importance).apply {
                    description = "Incoming and ongoing call controls"
                    setSound(null, null)
                    enableVibration(false)
                }
                nm.createNotificationChannel(channel)
            }

            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

            val fullScreenIntent = Intent(this, InCallActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            val fullScreenPi = PendingIntent.getActivity(this, 100, fullScreenIntent, flags)

            val endIntent = Intent(this, CallNotificationReceiver::class.java).apply {
                action = CallNotificationReceiver.ACTION_DECLINE_OR_END
            }
            val endPi = PendingIntent.getBroadcast(this, 101, endIntent, flags)

            val callerTitle = resolveCallerDisplayName(this, call)
            val rawNum = extractNumber(call)
            val statusText = when (state) {
                Call.STATE_RINGING -> "Incoming call • ${if (rawNum.isNotBlank()) rawNum else "BizSMS Phone"}"
                Call.STATE_DIALING, Call.STATE_CONNECTING -> "Calling..."
                Call.STATE_HOLDING -> "Call on hold"
                Call.STATE_ACTIVE -> "Call in progress"
                else -> "BizSMS Phone"
            }

            val builder = NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.sym_action_call)
                .setContentTitle(callerTitle)
                .setContentText(statusText)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setOngoing(true)
                .setAutoCancel(false)
                .setOnlyAlertOnce(true)
                .setContentIntent(fullScreenPi)

            if (state == Call.STATE_RINGING) {
                builder.setFullScreenIntent(fullScreenPi, true)

                val answerIntent = Intent(this, CallNotificationReceiver::class.java).apply {
                    action = CallNotificationReceiver.ACTION_ANSWER_CALL
                }
                val answerPi = PendingIntent.getBroadcast(this, 102, answerIntent, flags)

                builder.addAction(android.R.drawable.sym_action_call, "Answer", answerPi)
                builder.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", endPi)
            } else {
                builder.addAction(android.R.drawable.ic_menu_close_clear_cancel, "End Call", endPi)
            }

            nm.notify(NOTIFICATION_ID, builder.build())
        } catch (e: Exception) {
            Log.e("📞 BizInCallService", "Failed to post call notification", e)
        }
    }

    companion object {
        private const val CHANNEL_ID = "bizsms_incall_channel"
        private const val NOTIFICATION_ID = 9011

        var activeInstance: BizInCallService? = null
        var currentCall: Call? = null
        var currentCallState: Int = Call.STATE_NEW
        var onStateChangedListener: ((Call?, Int, CallAudioState?) -> Unit)? = null

        fun getCallStateCompat(call: Call): Int {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                call.details?.state ?: Call.STATE_NEW
            } else {
                @Suppress("DEPRECATION")
                call.state
            }
        }

        fun extractNumber(call: Call?): String {
            return call?.details?.handle?.schemeSpecificPart ?: ""
        }

        fun resolveCallerDisplayName(context: Context, call: Call?): String {
            if (call == null) return "Unknown"
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val contactName = call.details?.contactDisplayName
                if (!contactName.isNullOrBlank()) return contactName
            }
            val callerDisplay = call.details?.callerDisplayName
            if (!callerDisplay.isNullOrBlank()) return callerDisplay

            val number = extractNumber(call)
            if (number.isBlank()) return "Private Number"

            if (ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.READ_CONTACTS
                ) == PackageManager.PERMISSION_GRANTED
            ) {
                try {
                    val uri = Uri.withAppendedPath(
                        ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                        Uri.encode(number)
                    )
                    context.contentResolver.query(
                        uri,
                        arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME),
                        null,
                        null,
                        null
                    )?.use { cursor ->
                        if (cursor.moveToFirst()) {
                            val name = cursor.getString(0)
                            if (!name.isNullOrBlank()) return name
                        }
                    }
                } catch (_: Exception) {}
            }

            return number
        }

        fun answerCurrentCall() {
            try {
                currentCall?.answer(VideoProfile.STATE_AUDIO_ONLY)
            } catch (e: Exception) {
                Log.e("📞 BizInCallService", "Error answering call", e)
            }
        }

        fun rejectOrHangupCurrentCall() {
            val call = currentCall ?: return
            try {
                val st = getCallStateCompat(call)
                if (st == Call.STATE_RINGING) {
                    call.reject(false, null)
                } else {
                    call.disconnect()
                }
            } catch (e: Exception) {
                Log.e("📞 BizInCallService", "Error ending call", e)
            }
        }

        /**
         * Reject an incoming ringing call and dispatch a quick SMS response immediately.
         * Records timestamp + pending native log so CallReceiver does not double-send an auto-reply.
         */
        fun rejectWithSms(context: Context, smsMessage: String): Boolean {
            val call = currentCall ?: return false
            val rawNumber = extractNumber(call)
            val cleanNumber = BizHelperUtils.normalizeDigits(rawNumber)
            val displayName = resolveCallerDisplayName(context, call)
            var smsSent = false

            if (cleanNumber.isNotBlank() && smsMessage.isNotBlank()) {
                val payload = BizHelperUtils.loadSettingsPayload(context)
                val selectedSimId = payload?.optJSONObject("automations")?.optInt("selectedSimId", -1) ?: -1
                smsSent = BizHelperUtils.sendCarrierSms(context, cleanNumber, smsMessage, selectedSimId)
                if (smsSent) {
                    BizHelperUtils.markSmsSentTimestamp(context, cleanNumber)
                    CallReceiver.markRecentlyHandled(cleanNumber)
                    BizHelperUtils.saveNativeLog(
                        context = context,
                        number = cleanNumber,
                        message = smsMessage,
                        trigger = "reject_sms",
                        simId = selectedSimId,
                        status = "sent",
                        contactName = displayName.takeIf { it != rawNumber }
                    )
                }
            }

            return try {
                val st = getCallStateCompat(call)
                if (st == Call.STATE_RINGING) {
                    if (smsSent) {
                        call.reject(false, null)
                    } else {
                        call.reject(true, smsMessage)
                    }
                } else {
                    call.disconnect()
                }
                true
            } catch (e: Exception) {
                Log.e("📞 BizInCallService", "Error rejecting call with SMS", e)
                false
            }
        }

        fun toggleMute() {
            val svc = activeInstance ?: return
            val muted = svc.callAudioState?.isMuted ?: false
            svc.setMuted(!muted)
        }

        fun toggleSpeaker() {
            val svc = activeInstance ?: return
            val route = svc.callAudioState?.route ?: CallAudioState.ROUTE_EARPIECE
            val nextRoute = if (route == CallAudioState.ROUTE_SPEAKER) {
                val supported = svc.callAudioState?.supportedRouteMask ?: CallAudioState.ROUTE_EARPIECE
                if ((supported and CallAudioState.ROUTE_BLUETOOTH) != 0) {
                    CallAudioState.ROUTE_BLUETOOTH
                } else if ((supported and CallAudioState.ROUTE_WIRED_HEADSET) != 0) {
                    CallAudioState.ROUTE_WIRED_HEADSET
                } else {
                    CallAudioState.ROUTE_EARPIECE
                }
            } else {
                CallAudioState.ROUTE_SPEAKER
            }
            @Suppress("DEPRECATION")
            svc.setAudioRoute(nextRoute)
        }

        fun toggleHold() {
            val call = currentCall ?: return
            try {
                val st = getCallStateCompat(call)
                if (st == Call.STATE_HOLDING) {
                    call.unhold()
                } else if (st == Call.STATE_ACTIVE) {
                    call.hold()
                }
            } catch (e: Exception) {
                Log.e("📞 BizInCallService", "Error toggling hold", e)
            }
        }

        fun playDtmf(digit: Char) {
            val call = currentCall ?: return
            try {
                call.playDtmfTone(digit)
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                    try {
                        call.stopDtmfTone()
                    } catch (_: Exception) {}
                }, 140)
            } catch (_: Exception) {}
        }

        fun cancelCallNotification(context: Context) {
            try {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                nm?.cancel(NOTIFICATION_ID)
            } catch (_: Exception) {}
        }
    }
}
