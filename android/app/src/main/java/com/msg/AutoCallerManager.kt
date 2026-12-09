package com.msg

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.telecom.TelecomManager
import android.telephony.SubscriptionManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * Native Auto-Caller / Auto-Redialer engine.
 * Example: Dial a customer 9 times, waiting 60s after each call ends before placing the next call.
 */
object AutoCallerManager {
    private const val CHANNEL_ID = "bizsms_autocaller_channel"
    private const val NOTIFICATION_ID = 9055

    private val handler = Handler(Looper.getMainLooper())
    private var appContext: Context? = null
    private var reactContext: ReactApplicationContext? = null

    @Volatile var isRunning: Boolean = false
        private set
    @Volatile var targetNumber: String = ""
        private set
    @Volatile var targetName: String = ""
        private set
    @Volatile var totalCalls: Int = 0
        private set
    @Volatile var currentAttempt: Int = 0
        private set
    @Volatile var intervalSec: Int = 60
        private set
    @Volatile var simIdOrSlot: Int = -1
        private set
    @Volatile var stopOnAnswer: Boolean = false
        private set
    @Volatile var phase: String = "idle" // idle | dialing | active | waiting | completed | stopped
        private set
    @Volatile var countdownSec: Int = 0
        private set
    @Volatile var currentCallWasAnswered: Boolean = false
        private set
    @Volatile var awaitingCurrentCallEnd: Boolean = false
        private set

    private var lastEndHandledAt: Long = 0L

    private val tickRunnable = object : Runnable {
        override fun run() {
            if (!isRunning || phase != "waiting") return
            val ctx = appContext ?: return
            if (countdownSec > 0) {
                countdownSec -= 1
                updateNotification(ctx)
                emitStatus()
                if (countdownSec > 0) {
                    handler.postDelayed(this, 1000L)
                    return
                }
            }
            // Countdown reached 0 -> place next call!
            placeNextAttempt(ctx)
        }
    }

    fun attachReactContext(reactCtx: ReactApplicationContext) {
        reactContext = reactCtx
        appContext = reactCtx.applicationContext
    }

    fun start(
        context: Context,
        number: String,
        name: String?,
        total: Int,
        intervalSeconds: Int,
        simSlotOrSubId: Int,
        stopIfAnswered: Boolean
    ) {
        val clean = number.replace(Regex("[^0-9+*#,;]"), "")
        if (clean.isBlank()) return

        stopInternal(context, "restarting", emit = false)

        appContext = context.applicationContext
        targetNumber = clean
        targetName = name?.takeIf { it.isNotBlank() } ?: (BizHelperUtils.lookupContactName(context, clean) ?: clean)
        totalCalls = total.coerceIn(1, 100)
        intervalSec = intervalSeconds.coerceIn(5, 3600)
        simIdOrSlot = simSlotOrSubId
        stopOnAnswer = stopIfAnswered
        currentAttempt = 0
        countdownSec = 0
        currentCallWasAnswered = false
        awaitingCurrentCallEnd = false
        isRunning = true

        placeNextAttempt(context.applicationContext)
    }

    fun stop(context: Context, reason: String = "stopped") {
        stopInternal(context.applicationContext, reason, emit = true)
    }

    private fun stopInternal(context: Context, finalPhase: String, emit: Boolean) {
        handler.removeCallbacksAndMessages(null)
        isRunning = false
        awaitingCurrentCallEnd = false
        currentCallWasAnswered = false
        countdownSec = 0
        phase = finalPhase
        cancelNotification(context)
        if (emit) {
            emitStatus()
        }
    }

    private fun placeNextAttempt(context: Context) {
        if (!isRunning) return
        if (currentAttempt >= totalCalls) {
            stopInternal(context, "completed", emit = true)
            return
        }

        currentAttempt += 1
        currentCallWasAnswered = false
        awaitingCurrentCallEnd = true
        countdownSec = 0
        phase = "dialing"
        updateNotification(context)
        emitStatus()

        val placed = placeOutgoingCallDirect(context, targetNumber, simIdOrSlot)
        if (!placed) {
            Log.e("🤖 AutoCaller", "Failed placing call attempt $currentAttempt/$totalCalls")
            stopInternal(context, "stopped", emit = true)
        }
    }

    fun onCallBecameActive() {
        if (!isRunning || !awaitingCurrentCallEnd) return
        currentCallWasAnswered = true
        phase = "active"
        appContext?.let { updateNotification(it) }
        emitStatus()
    }

    fun onCallDisconnected(context: Context, wasAnsweredHint: Boolean = false) {
        if (!isRunning || !awaitingCurrentCallEnd) return
        val now = System.currentTimeMillis()
        if (now - lastEndHandledAt < 1500L) return
        lastEndHandledAt = now

        awaitingCurrentCallEnd = false
        val answered = currentCallWasAnswered || wasAnsweredHint

        if (stopOnAnswer && answered) {
            Log.d("🤖 AutoCaller", "Call was answered & stopOnAnswer=true; completing sequence.")
            stopInternal(context.applicationContext, "completed", emit = true)
            return
        }

        if (currentAttempt >= totalCalls) {
            Log.d("🤖 AutoCaller", "All $totalCalls attempts finished.")
            stopInternal(context.applicationContext, "completed", emit = true)
            return
        }

        phase = "waiting"
        countdownSec = intervalSec
        appContext = context.applicationContext
        updateNotification(context.applicationContext)
        emitStatus()
        handler.removeCallbacks(tickRunnable)
        handler.postDelayed(tickRunnable, 1000L)
    }

    fun getStatusMap(): WritableMap {
        return Arguments.createMap().apply {
            putBoolean("isRunning", isRunning)
            putString("targetNumber", targetNumber)
            putString("targetName", targetName)
            putInt("totalCalls", totalCalls)
            putInt("currentAttempt", currentAttempt)
            putInt("intervalSec", intervalSec)
            putInt("simIdOrSlot", simIdOrSlot)
            putBoolean("stopOnAnswer", stopOnAnswer)
            putString("phase", phase)
            putInt("countdownSec", countdownSec)
        }
    }

    private fun emitStatus() {
        val rc = reactContext ?: return
        try {
            if (rc.hasActiveReactInstance()) {
                rc.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("AutoCallerUpdate", getStatusMap())
            }
        } catch (e: Exception) {
            Log.d("🤖 AutoCaller", "Emit skipped: ${e.message}")
        }
    }

    private fun updateNotification(context: Context) {
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "Auto Caller Sequence",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Shows live Auto-Redialer attempt count and next call countdown"
                }
                nm.createNotificationChannel(ch)
            }

            val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

            val openIntent = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val openPi = PendingIntent.getActivity(context, 401, openIntent, piFlags)

            val stopIntent = Intent(context, CallNotificationReceiver::class.java).apply {
                action = CallNotificationReceiver.ACTION_STOP_AUTO_CALLER
            }
            val stopPi = PendingIntent.getBroadcast(context, 402, stopIntent, piFlags)

            val label = if (targetName != targetNumber && targetName.isNotBlank()) {
                "$targetName ($targetNumber)"
            } else {
                targetNumber
            }
            val statusText = when (phase) {
                "dialing" -> "Dialing attempt $currentAttempt of $totalCalls -> $label"
                "active" -> "Call $currentAttempt/$totalCalls in progress -> $label"
                "waiting" -> "Next call (${currentAttempt + 1}/$totalCalls) in ${countdownSec}s -> $label"
                else -> "Auto Caller running ($currentAttempt/$totalCalls)"
            }

            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.sym_action_call)
                .setContentTitle("BizSMS Auto Caller ($currentAttempt/$totalCalls)")
                .setContentText(statusText)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openPi)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop Auto Caller", stopPi)
                .build()

            nm.notify(NOTIFICATION_ID, notification)
        } catch (e: Exception) {
            Log.e("🤖 AutoCaller", "Notification update error", e)
        }
    }

    private fun cancelNotification(context: Context) {
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.cancel(NOTIFICATION_ID)
        } catch (_: Exception) {}
    }

    @SuppressLint("MissingPermission")
    fun placeOutgoingCallDirect(context: Context, cleanNumber: String, simIdOrSlot: Int): Boolean {
        return try {
            val hasCallPerm = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.CALL_PHONE
            ) == PackageManager.PERMISSION_GRANTED
            if (!hasCallPerm) return false

            val callUri = Uri.fromParts("tel", cleanNumber, null)
            val matchedAccount = resolvePhoneAccountHandle(context, simIdOrSlot)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    val tm = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                    if (tm != null) {
                        val extras = Bundle()
                        if (matchedAccount != null) {
                            extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, matchedAccount)
                        }
                        tm.placeCall(callUri, extras)
                        return true
                    }
                } catch (_: Exception) {}
            }

            val callIntent = Intent(Intent.ACTION_CALL, callUri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (matchedAccount != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, matchedAccount)
                }
                if (simIdOrSlot == 0 || simIdOrSlot == 1) {
                    putExtra("com.android.phone.extra.slot", simIdOrSlot)
                    putExtra("simSlot", simIdOrSlot)
                } else if (simIdOrSlot > 1) {
                    putExtra("subscription", simIdOrSlot)
                }
            }
            context.startActivity(callIntent)
            true
        } catch (e: Exception) {
            Log.e("🤖 AutoCaller", "Failed placing outgoing call", e)
            false
        }
    }

    @SuppressLint("MissingPermission")
    fun resolvePhoneAccountHandle(context: Context, simIdOrSlot: Int): android.telecom.PhoneAccountHandle? {
        if (simIdOrSlot < 0 || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return null
        return try {
            val telecomManager = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager ?: return null
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE)
                != PackageManager.PERMISSION_GRANTED
            ) return null

            val accounts = telecomManager.callCapablePhoneAccounts
            if (accounts.isNullOrEmpty()) return null

            val subManager = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            val subList = try { subManager?.activeSubscriptionInfoList } catch (_: Exception) { null }
            val targetSub = subList?.firstOrNull {
                it.subscriptionId == simIdOrSlot || it.simSlotIndex == simIdOrSlot
            }

            val targetSubIdStr = targetSub?.subscriptionId?.toString() ?: simIdOrSlot.toString()
            @Suppress("DEPRECATION")
            val targetIccId = targetSub?.iccId
            val targetCarrier = targetSub?.carrierName?.toString()
            val targetSlot = targetSub?.simSlotIndex ?: if (simIdOrSlot == 0 || simIdOrSlot == 1) simIdOrSlot else -1

            for (handle in accounts) {
                val id = handle.id ?: continue
                if (id == targetSubIdStr || (!targetIccId.isNullOrBlank() && id.contains(targetIccId, ignoreCase = true))) {
                    return handle
                }
            }
            if (!targetCarrier.isNullOrBlank()) {
                for (handle in accounts) {
                    val acct = telecomManager.getPhoneAccount(handle)
                    val label = acct?.label?.toString()
                    if (!label.isNullOrBlank() && label.contains(targetCarrier, ignoreCase = true)) {
                        return handle
                    }
                }
            }
            if (targetSlot in accounts.indices) {
                return accounts[targetSlot]
            }
            null
        } catch (_: Exception) {
            null
        }
    }
}
