package com.msg

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.CallLog
import android.provider.Settings
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SubscriptionManager
import android.util.Log
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class CallModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val callService = CallService(reactContext)
    private var defaultDialerPromise: Promise? = null

    private val activityEventListener = object : BaseActivityEventListener() {
        override fun onActivityResult(
            activity: Activity,
            requestCode: Int,
            resultCode: Int,
            data: Intent?
        ) {
            if (requestCode == REQ_DEFAULT_DIALER) {
                val pending = defaultDialerPromise
                defaultDialerPromise = null
                pending?.resolve(checkIsDefaultDialer(reactApplicationContext))
            } else if (requestCode == REQ_CALL_SCREENING) {
                val pending = callScreeningPromise
                callScreeningPromise = null
                pending?.resolve(checkIsCallScreeningEnabled(reactApplicationContext))
            }
        }
    }

    private var callScreeningPromise: Promise? = null

    init {
        reactContext.addActivityEventListener(activityEventListener)
        AutoCallerManager.attachReactContext(reactContext)
    }

    override fun getName(): String = "CallModule"

    @ReactMethod
    fun startListening() {
        CallReceiver.isAppForeground = true
        callService.startListening()
    }

    @ReactMethod
    fun stopListening() {
        CallReceiver.isAppForeground = false
        callService.stopListening()
    }

    @ReactMethod
    fun getLastCallNumber(promise: Promise) {
        try {
            val helper = CallStateHelper(reactApplicationContext) { _, _ -> }
            val number = helper.getLastCallNumber()
            promise.resolve(number ?: "Unknown")
        } catch (e: Exception) {
            promise.reject("CALL_LOG_ERROR", "Failed to get last call number", e)
        }
    }

    @ReactMethod
    fun getLastCallDetails(promise: Promise) {
        try {
            val helper = CallStateHelper(reactApplicationContext) { _, _ -> }
            val details = helper.getLastCallDetails()
            if (details != null) {
                val map = Arguments.createMap()
                map.putString("number", details.first)
                map.putString("type", details.second)
                promise.resolve(map)
            } else {
                promise.resolve(null)
            }
        } catch (e: Exception) {
            promise.reject("CALL_LOG_ERROR", "Failed to get last call details", e)
        }
    }

    /**
     * Place an outgoing phone call directly (with optional Dual-SIM subscription/slot selection).
     * Uses TelecomManager.placeCall when CALL_PHONE is granted, falling back cleanly to ACTION_CALL or ACTION_DIAL.
     */
    @SuppressLint("MissingPermission")
    @ReactMethod
    fun placeCall(phoneNumber: String, simIdOrSlot: Int, promise: Promise) {
        try {
            val cleanNumber = phoneNumber.replace(Regex("[^0-9+*#,;]"), "")
            if (cleanNumber.isBlank()) {
                promise.reject("INVALID_NUMBER", "Phone number cannot be empty")
                return
            }

            val context = reactApplicationContext
            val callUri = Uri.fromParts("tel", cleanNumber, null)
            val hasCallPerm = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.CALL_PHONE
            ) == PackageManager.PERMISSION_GRANTED

            val result = Arguments.createMap()

            if (!hasCallPerm) {
                val dialIntent = Intent(Intent.ACTION_DIAL, callUri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(dialIntent)
                result.putBoolean("success", true)
                result.putString("mode", "dialer_intent")
                result.putInt("simSlotUsed", -1)
                promise.resolve(result)
                return
            }

            val matchedAccount = AutoCallerManager.resolvePhoneAccountHandle(context, simIdOrSlot)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    val telecomManager = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                    if (telecomManager != null) {
                        val extras = Bundle()
                        if (matchedAccount != null) {
                            extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, matchedAccount)
                        }
                        telecomManager.placeCall(callUri, extras)
                        result.putBoolean("success", true)
                        result.putString("mode", "telecom")
                        result.putInt("simSlotUsed", simIdOrSlot)
                        promise.resolve(result)
                        return
                    }
                } catch (telecomErr: Exception) {
                    Log.w("📞 CallModule", "TelecomManager.placeCall fallback to ACTION_CALL", telecomErr)
                }
            }

            // Fallback to ACTION_CALL intent with SIM extras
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
            result.putBoolean("success", true)
            result.putString("mode", "action_call")
            result.putInt("simSlotUsed", simIdOrSlot)
            promise.resolve(result)
        } catch (e: Exception) {
            Log.e("📞 CallModule", "Failed to place call", e)
            promise.reject("CALL_FAILED", e.message ?: "Failed to place call", e)
        }
    }

    /**
     * Query system CallLog.Calls across Android 7.0 - 14+.
     * Avoids SQLite LIMIT in sortOrder (restricted on Android 11+) by positioning the cursor directly.
     */
    @ReactMethod
    fun getCallHistory(limit: Int, offset: Int, promise: Promise) {
        try {
            val context = reactApplicationContext
            if (ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.READ_CALL_LOG
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                promise.reject("PERMISSION_DENIED", "READ_CALL_LOG permission not granted")
                return
            }

            val simMap = buildPhoneAccountToSlotMap(context)
            val projection = arrayOf(
                CallLog.Calls._ID,
                CallLog.Calls.NUMBER,
                CallLog.Calls.CACHED_NAME,
                CallLog.Calls.TYPE,
                CallLog.Calls.DATE,
                CallLog.Calls.DURATION,
                CallLog.Calls.PHONE_ACCOUNT_ID
            )

            val safeLimit = if (limit > 0) limit else 200
            val safeOffset = if (offset >= 0) offset else 0
            val items = Arguments.createArray()

            val cursor = context.contentResolver.query(
                CallLog.Calls.CONTENT_URI,
                projection,
                null,
                null,
                "${CallLog.Calls.DATE} DESC"
            )

            cursor?.use {
                val idIdx = it.getColumnIndex(CallLog.Calls._ID)
                val numIdx = it.getColumnIndex(CallLog.Calls.NUMBER)
                val nameIdx = it.getColumnIndex(CallLog.Calls.CACHED_NAME)
                val typeIdx = it.getColumnIndex(CallLog.Calls.TYPE)
                val dateIdx = it.getColumnIndex(CallLog.Calls.DATE)
                val durIdx = it.getColumnIndex(CallLog.Calls.DURATION)
                val acctIdx = it.getColumnIndex(CallLog.Calls.PHONE_ACCOUNT_ID)

                if (it.moveToPosition(safeOffset)) {
                    var count = 0
                    do {
                        val id = if (idIdx != -1) it.getString(idIdx) ?: "" else count.toString()
                        val number = if (numIdx != -1) it.getString(numIdx) ?: "" else ""
                        val cachedName = if (nameIdx != -1) it.getString(nameIdx) else null
                        val rawType = if (typeIdx != -1) it.getInt(typeIdx) else 0
                        val timestamp = if (dateIdx != -1) it.getLong(dateIdx) else 0L
                        val duration = if (durIdx != -1) it.getLong(durIdx) else 0L
                        val phoneAccountId = if (acctIdx != -1) it.getString(acctIdx) else null

                        val typeStr = when (rawType) {
                            CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                            CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                            CallLog.Calls.MISSED_TYPE -> "MISSED"
                            CallLog.Calls.VOICEMAIL_TYPE -> "VOICEMAIL"
                            CallLog.Calls.REJECTED_TYPE -> "REJECTED"
                            CallLog.Calls.BLOCKED_TYPE -> "BLOCKED"
                            else -> "OTHER"
                        }

                        val map = Arguments.createMap()
                        map.putString("id", id)
                        map.putString("number", number)
                        if (!cachedName.isNullOrBlank()) {
                            map.putString("cachedName", cachedName)
                        }
                        map.putString("type", typeStr)
                        map.putDouble("timestamp", timestamp.toDouble())
                        map.putInt("duration", duration.toInt())
                        if (!phoneAccountId.isNullOrBlank()) {
                            map.putString("phoneAccountId", phoneAccountId)
                            val slot = resolveSlotFromAccountId(phoneAccountId, simMap)
                            if (slot >= 0) {
                                map.putInt("simSlotIndex", slot)
                            }
                        }

                        items.pushMap(map)
                        count++
                    } while (count < safeLimit && it.moveToNext())
                }
            }

            promise.resolve(items)
        } catch (e: Exception) {
            Log.e("📞 CallModule", "Failed to read call history", e)
            promise.reject("CALL_LOG_ERROR", e.message ?: "Failed to read call history", e)
        }
    }

    /**
     * Delete a single entry from system CallLog.Calls by _ID.
     */
    @ReactMethod
    fun deleteCallLogEntry(callId: String, promise: Promise) {
        try {
            val context = reactApplicationContext
            if (ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.WRITE_CALL_LOG
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                promise.reject("PERMISSION_DENIED", "WRITE_CALL_LOG permission not granted")
                return
            }

            val deleted = context.contentResolver.delete(
                CallLog.Calls.CONTENT_URI,
                "${CallLog.Calls._ID} = ?",
                arrayOf(callId)
            )
            promise.resolve(deleted > 0)
        } catch (e: Exception) {
            Log.e("📞 CallModule", "Failed to delete call log entry", e)
            promise.reject("DELETE_FAILED", e.message ?: "Failed to delete call log entry", e)
        }
    }

    @SuppressLint("MissingPermission")
    private fun buildPhoneAccountToSlotMap(context: Context): Map<String, Int> {
        val result = HashMap<String, Int>()
        try {
            val hasPhoneState = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.READ_PHONE_STATE
            ) == PackageManager.PERMISSION_GRANTED
            if (!hasPhoneState) return result

            val subscriptionManager = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            val subList = subscriptionManager?.activeSubscriptionInfoList ?: emptyList()

            for (info in subList) {
                result[info.subscriptionId.toString()] = info.simSlotIndex
                @Suppress("DEPRECATION")
                val iccId = info.iccId
                if (!iccId.isNullOrBlank()) {
                    result[iccId] = info.simSlotIndex
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val telecomManager = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                val accounts = telecomManager?.callCapablePhoneAccounts ?: emptyList()
                accounts.forEachIndexed { index, handle ->
                    val id = handle.id
                    if (!id.isNullOrBlank() && !result.containsKey(id)) {
                        // Try partial ICCID match first, otherwise map by account order
                        var matchedSlot = -1
                        for (info in subList) {
                            @Suppress("DEPRECATION")
                            val iccId = info.iccId
                            if (id == info.subscriptionId.toString() || (!iccId.isNullOrBlank() && id.contains(iccId, ignoreCase = true))) {
                                matchedSlot = info.simSlotIndex
                                break
                            }
                        }
                        result[id] = if (matchedSlot >= 0) matchedSlot else index
                    }
                }
            }
        } catch (e: Exception) {
            Log.w("📞 CallModule", "Could not build phone account map", e)
        }
        return result
    }

    private fun resolveSlotFromAccountId(accountId: String, simMap: Map<String, Int>): Int {
        simMap[accountId]?.let { return it }
        for ((key, slot) in simMap) {
            if (key.length >= 4 && accountId.contains(key, ignoreCase = true)) {
                return slot
            }
        }
        return -1
    }

    /**
     * Persist automation rules & profile directly to Android SharedPreferences
     * so that native CallReceiver can dispatch auto-replies even when the React Native app is closed/killed!
     */
    @ReactMethod
    fun syncNativeSettings(settingsJson: String, promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences("BizSMS_Native", Context.MODE_PRIVATE)
            prefs.edit().putString("settings_payload", settingsJson).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SYNC_FAILED", e.message, e)
        }
    }

    /**
     * Retrieve any logs recorded by CallReceiver while app was in background / screen locked.
     */
    @ReactMethod
    fun getPendingNativeLogs(promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences("BizSMS_Native", Context.MODE_PRIVATE)
            val logsJson = prefs.getString("pending_native_logs", "[]") ?: "[]"
            promise.resolve(logsJson)
        } catch (e: Exception) {
            promise.resolve("[]")
        }
    }

    /**
     * Clear pending native logs after React Native has merged them into state & AsyncStorage.
     */
    @ReactMethod
    fun clearPendingNativeLogs(promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences("BizSMS_Native", Context.MODE_PRIVATE)
            prefs.edit().remove("pending_native_logs").apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    /**
     * Check if Android battery optimization is ignored so app can run in sleep/lock screen without OEM restrictions.
     */
    @ReactMethod
    fun isBatteryOptimizationIgnored(promise: Promise) {
        try {
            val powerManager = reactApplicationContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
            val isIgnored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && powerManager != null) {
                powerManager.isIgnoringBatteryOptimizations(reactApplicationContext.packageName)
            } else {
                true
            }
            promise.resolve(isIgnored)
        } catch (e: Exception) {
            promise.resolve(true)
        }
    }

    /**
     * Prompt user to disable battery optimization / enable unrestricted background activity.
     */
    @ReactMethod
    fun requestIgnoreBatteryOptimization(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:${reactApplicationContext.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactApplicationContext.startActivity(intent)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            try {
                val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactApplicationContext.startActivity(intent)
                promise.resolve(true)
            } catch (fallbackErr: Exception) {
                promise.reject("BATTERY_SETTING_ERROR", fallbackErr.message, fallbackErr)
            }
        }
    }

    @ReactMethod
    fun isDefaultDialer(promise: Promise) {
        try {
            promise.resolve(checkIsDefaultDialer(reactApplicationContext))
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun requestDefaultDialer(promise: Promise) {
        try {
            val context = reactApplicationContext
            if (checkIsDefaultDialer(context)) {
                promise.resolve(true)
                return
            }

            val activity = context.currentActivity
            if (activity == null) {
                promise.reject("NO_ACTIVITY", "App must be in foreground to set default dialer")
                return
            }

            defaultDialerPromise?.resolve(false)
            defaultDialerPromise = promise

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager
                if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_DIALER)) {
                    val intent = roleManager.createRequestRoleIntent(RoleManager.ROLE_DIALER)
                    activity.startActivityForResult(intent, REQ_DEFAULT_DIALER)
                    return
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val intent = Intent(TelecomManager.ACTION_CHANGE_DEFAULT_DIALER).apply {
                    putExtra(TelecomManager.EXTRA_CHANGE_DEFAULT_DIALER_PACKAGE_NAME, context.packageName)
                }
                activity.startActivityForResult(intent, REQ_DEFAULT_DIALER)
                return
            }

            defaultDialerPromise = null
            promise.resolve(false)
        } catch (e: Exception) {
            defaultDialerPromise = null
            promise.reject("DEFAULT_DIALER_ERROR", e.message ?: "Failed to request default dialer", e)
        }
    }

    private fun checkIsDefaultDialer(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val roleManager = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager
                if (roleManager != null && roleManager.isRoleHeld(RoleManager.ROLE_DIALER)) {
                    return true
                }
            } catch (_: Exception) {}
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val telecomManager = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                return telecomManager?.defaultDialerPackage == context.packageName
            } catch (_: Exception) {}
        }
        return false
    }

    // ── Call Screening Role (Spam / Blocked-Call Rejection) ─────────────────

    @ReactMethod
    fun isCallScreeningEnabled(promise: Promise) {
        try {
            promise.resolve(checkIsCallScreeningEnabled(reactApplicationContext))
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun requestCallScreeningRole(promise: Promise) {
        try {
            val context = reactApplicationContext
            if (checkIsCallScreeningEnabled(context)) {
                promise.resolve(true)
                return
            }
            val activity = context.currentActivity
            if (activity == null) {
                promise.reject("NO_ACTIVITY", "App must be in foreground to enable Call Screening")
                return
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager
                if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING)) {
                    callScreeningPromise?.resolve(false)
                    callScreeningPromise = promise
                    val intent = roleManager.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING)
                    activity.startActivityForResult(intent, REQ_CALL_SCREENING)
                    return
                }
            }
            promise.resolve(checkIsDefaultDialer(context))
        } catch (e: Exception) {
            callScreeningPromise = null
            promise.reject("CALL_SCREENING_ERROR", e.message, e)
        }
    }

    private fun checkIsCallScreeningEnabled(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val rm = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager
                if (rm != null && rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)) {
                    return true
                }
            } catch (_: Exception) {}
        }
        return checkIsDefaultDialer(context)
    }

    // ── Native Auto-Caller / Auto-Redialer ──────────────────────────────────

    @ReactMethod
    fun startAutoCaller(
        phoneNumber: String,
        contactName: String?,
        totalCalls: Int,
        intervalSec: Int,
        simIdOrSlot: Int,
        stopOnAnswer: Boolean,
        promise: Promise
    ) {
        try {
            AutoCallerManager.start(
                reactApplicationContext,
                phoneNumber,
                contactName,
                totalCalls,
                intervalSec,
                simIdOrSlot,
                stopOnAnswer
            )
            promise.resolve(AutoCallerManager.getStatusMap())
        } catch (e: Exception) {
            promise.reject("AUTOCALLER_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopAutoCaller(promise: Promise) {
        try {
            AutoCallerManager.stop(reactApplicationContext, "stopped")
            promise.resolve(AutoCallerManager.getStatusMap())
        } catch (e: Exception) {
            promise.reject("AUTOCALLER_STOP_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getAutoCallerStatus(promise: Promise) {
        try {
            promise.resolve(AutoCallerManager.getStatusMap())
        } catch (e: Exception) {
            promise.resolve(null)
        }
    }

    // ── WhatsApp Direct Launch / Action Notification / Cloud API ────────────

    @ReactMethod
    fun openWhatsAppChat(
        phoneNumber: String,
        message: String,
        appPreference: String,
        countryCode: String,
        promise: Promise
    ) {
        try {
            val ok = BizHelperUtils.openWhatsAppChat(
                reactApplicationContext,
                phoneNumber,
                message,
                appPreference,
                countryCode
            )
            promise.resolve(ok)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun showWhatsAppNotification(
        phoneNumber: String,
        contactName: String?,
        message: String,
        isMissed: Boolean,
        appPreference: String,
        countryCode: String,
        promise: Promise
    ) {
        try {
            BizHelperUtils.showWhatsAppActionNotification(
                reactApplicationContext,
                phoneNumber,
                contactName,
                message,
                isMissed,
                appPreference,
                countryCode
            )
            promise.resolve(true)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun sendWhatsAppCloudMessageNative(
        phoneNumberId: String,
        accessToken: String,
        recipientPhone: String,
        messageBody: String,
        countryCode: String,
        promise: Promise
    ) {
        Thread {
            val (ok, detail) = BizHelperUtils.sendWhatsAppCloudMessage(
                phoneNumberId,
                accessToken,
                recipientPhone,
                messageBody,
                countryCode
            )
            val map = Arguments.createMap().apply {
                putBoolean("success", ok)
                putString("detail", detail)
            }
            promise.resolve(map)
        }.start()
    }

    companion object {
        private const val REQ_DEFAULT_DIALER = 7402
        private const val REQ_CALL_SCREENING = 7403
    }
}
