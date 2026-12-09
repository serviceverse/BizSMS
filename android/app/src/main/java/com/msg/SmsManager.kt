package com.msg

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Telephony
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import android.util.Log
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.util.Calendar
import java.util.HashMap

class SmsModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    private var defaultSmsPromise: Promise? = null

    private val activityEventListener = object : BaseActivityEventListener() {
        override fun onActivityResult(
            activity: Activity,
            requestCode: Int,
            resultCode: Int,
            data: Intent?
        ) {
            if (requestCode == REQ_DEFAULT_SMS_APP) {
                val pending = defaultSmsPromise
                defaultSmsPromise = null
                pending?.resolve(SmsInboxHelper.isDefaultSmsApp(reactApplicationContext))
            }
        }
    }

    init {
        reactContext.addActivityEventListener(activityEventListener)
        SmsInboxHelper.attachReactContext(reactContext)
    }

    override fun getName() = "SmsModule"

    @ReactMethod
    fun getSimCards(promise: Promise) {
        try {
            val context = reactApplicationContext
            val result = Arguments.createArray()

            val subscriptionManager = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            val telephonyManager = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
            val hasPermission = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED

            val subList = if (hasPermission && subscriptionManager != null) {
                try {
                    subscriptionManager.activeSubscriptionInfoList
                } catch (e: Exception) {
                    Log.w("SIM", "Could not get activeSubscriptionInfoList", e)
                    null
                }
            } else null

            if (subList != null && subList.isNotEmpty()) {
                for (info in subList) {
                    val map = Arguments.createMap()
                    map.putInt("subscriptionId", info.subscriptionId)
                    map.putInt("simSlotIndex", info.simSlotIndex) // 0 for SIM 1, 1 for SIM 2

                    var operatorName: String? = info.carrierName?.toString()
                    if (operatorName.isNullOrBlank() || operatorName.equals("Unknown", ignoreCase = true) || operatorName.startsWith("SIM ", ignoreCase = true)) {
                        val dName = info.displayName?.toString()
                        if (!dName.isNullOrBlank() && !dName.startsWith("SIM ", ignoreCase = true)) {
                            operatorName = dName
                        }
                    }

                    if (operatorName.isNullOrBlank() || operatorName.startsWith("SIM ", ignoreCase = true)) {
                        try {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && telephonyManager != null) {
                                val subTelephony = telephonyManager.createForSubscriptionId(info.subscriptionId)
                                val simOp = subTelephony.simOperatorName
                                val netOp = subTelephony.networkOperatorName
                                if (!simOp.isNullOrBlank()) {
                                    operatorName = simOp
                                } else if (!netOp.isNullOrBlank()) {
                                    operatorName = netOp
                                }
                            }
                        } catch (e: Exception) {
                            Log.d("SIM", "Could not query subTelephony operator name", e)
                        }
                    }

                    if (operatorName.isNullOrBlank()) {
                        operatorName = "Operator ${info.simSlotIndex + 1}"
                    }

                    map.putString("carrierName", operatorName)
                    map.putString("displayName", info.displayName?.toString() ?: operatorName)
                    map.putString("countryIso", info.countryIso ?: "")

                    var phoneNumber: String? = null
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            phoneNumber = subscriptionManager?.getPhoneNumber(info.subscriptionId)
                        }
                    } catch (e: Exception) {}

                    if (phoneNumber.isNullOrBlank()) {
                        try {
                            @Suppress("DEPRECATION")
                            phoneNumber = info.number
                        } catch (e: Exception) {}
                    }

                    // Sanitize detected phone number - reject dummy carrier or corrupted numbers
                    val cleanPhone = sanitizeDetectedPhoneNumber(phoneNumber)
                    map.putString("phoneNumber", cleanPhone)
                    result.pushMap(map)
                }
            } else {
                val map1 = Arguments.createMap()
                map1.putInt("subscriptionId", 0)
                map1.putInt("simSlotIndex", 0)
                map1.putString("carrierName", "Jio / Airtel (SIM 1)")
                map1.putString("displayName", "SIM 1")
                map1.putString("countryIso", "in")
                map1.putString("phoneNumber", "")
                result.pushMap(map1)

                val map2 = Arguments.createMap()
                map2.putInt("subscriptionId", 1)
                map2.putInt("simSlotIndex", 1)
                map2.putString("carrierName", "Secondary Operator (SIM 2)")
                map2.putString("displayName", "SIM 2")
                map2.putString("countryIso", "in")
                map2.putString("phoneNumber", "")
                result.pushMap(map2)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            val fallback = Arguments.createArray()
            val m1 = Arguments.createMap()
            m1.putInt("subscriptionId", 0)
            m1.putInt("simSlotIndex", 0)
            m1.putString("carrierName", "SIM 1 Operator")
            m1.putString("displayName", "SIM 1")
            m1.putString("countryIso", "")
            m1.putString("phoneNumber", "")
            fallback.pushMap(m1)

            val m2 = Arguments.createMap()
            m2.putInt("subscriptionId", 1)
            m2.putInt("simSlotIndex", 1)
            m2.putString("carrierName", "SIM 2 Operator")
            m2.putString("displayName", "SIM 2")
            m2.putString("countryIso", "")
            m2.putString("phoneNumber", "")
            fallback.pushMap(m2)

            promise.resolve(fallback)
        }
    }

    /**
     * Sanitizes phone number strings retrieved from SubscriptionManager/TelephonyManager.
     * Prevents internal telco routing codes, emulator test numbers (15555215554),
     * all-zero numbers (0000000000), or invalid short strings from being displayed.
     */
    private fun sanitizeDetectedPhoneNumber(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        val digits = raw.replace("[^0-9]".toRegex(), "")
        // Valid national/international mobile numbers are 10 to 15 digits
        if (digits.length < 10) return ""
        // Reject numbers where all digits are the same (e.g., 0000000000, 9999999999)
        if (digits.all { it == digits[0] }) return ""
        // Reject common dummy / emulator / telco test patterns
        if (digits.startsWith("1555521") || digits.startsWith("0000") || digits.startsWith("12345")) return ""
        if (raw.startsWith("+")) {
            return "+$digits"
        }
        return digits
    }

    /**
     * Reads system SMS provider (content://sms/sent) to count all messages sent today
     * directly from Google Messages, Samsung Messages, or any default SMS app on the phone!
     * Maps subscription IDs to physical SIM slot indices (Slot 0 for SIM 1, Slot 1 for SIM 2).
     */
    @ReactMethod
    fun getSystemSentSmsCountToday(promise: Promise) {
        try {
            val context = reactApplicationContext
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
                val empty = Arguments.createMap()
                empty.putInt("totalToday", 0)
                empty.putMap("bySubId", Arguments.createMap())
                empty.putMap("bySlot", Arguments.createMap())
                promise.resolve(empty)
                return
            }

            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val startOfDay = cal.timeInMillis

            val uri = Uri.parse("content://sms/sent")
            val selection = "date >= ?"
            val selectionArgs = arrayOf(startOfDay.toString())

            val cursor = context.contentResolver.query(uri, null, selection, selectionArgs, "date DESC")
            var totalCount = 0
            val subCounts = HashMap<Int, Int>()

            val defaultSmsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                context.getSystemService(SmsManager::class.java) ?: @Suppress("DEPRECATION") SmsManager.getDefault()
            } else {
                @Suppress("DEPRECATION") SmsManager.getDefault()
            }

            cursor?.use {
                // Find subId column across different Android OEM roms (sub_id, subscription_id, sim_id)
                var subIdCol = it.getColumnIndex("sub_id")
                if (subIdCol == -1) subIdCol = it.getColumnIndex("subscription_id")
                if (subIdCol == -1) subIdCol = it.getColumnIndex("sim_id")
                val bodyCol = it.getColumnIndex("body")

                while (it.moveToNext()) {
                    val subId = if (subIdCol != -1) it.getInt(subIdCol) else -1
                    val body = if (bodyCol != -1) it.getString(bodyCol) else null
                    
                    // Count real GSM/Unicode parts so quota matches MyJio/Airtel exact deductions!
                    val parts = if (!body.isNullOrEmpty()) {
                        try {
                            val divided = defaultSmsManager.divideMessage(body)
                            if (divided != null && divided.size > 0) divided.size else 1
                        } catch (e: Exception) { 1 }
                    } else 1

                    totalCount += parts
                    subCounts[subId] = (subCounts[subId] ?: 0) + parts
                }
            }

            // Map subscription IDs to physical slot index (0 for SIM 1, 1 for SIM 2)
            val subscriptionManager = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            val slotCounts = HashMap<Int, Int>() // 0 -> count, 1 -> count

            for ((subId, count) in subCounts) {
                var resolvedSlot = -1
                if (subscriptionManager != null && subId >= 0) {
                    try {
                        val subInfo = subscriptionManager.getActiveSubscriptionInfo(subId)
                        if (subInfo != null) {
                            resolvedSlot = subInfo.simSlotIndex
                        }
                    } catch (e: Exception) {}
                }
                if (resolvedSlot >= 0) {
                    slotCounts[resolvedSlot] = (slotCounts[resolvedSlot] ?: 0) + count
                }
            }

            val map = Arguments.createMap()
            map.putInt("totalToday", totalCount)

            val subMap = Arguments.createMap()
            for ((subId, count) in subCounts) {
                subMap.putInt(subId.toString(), count)
            }
            map.putMap("bySubId", subMap)

            val slotMap = Arguments.createMap()
            for ((slot, count) in slotCounts) {
                slotMap.putInt(slot.toString(), count)
            }
            map.putMap("bySlot", slotMap)

            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("SMS_QUERY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun sendSms(phoneNumber: String, message: String, promise: Promise) {
        internalSendSms(phoneNumber, message, -1, promise)
    }

    @ReactMethod
    fun sendSmsWithSim(phoneNumber: String, message: String, subId: Double, promise: Promise) {
        internalSendSms(phoneNumber, message, subId.toInt(), promise)
    }

    private fun internalSendSms(phoneNumber: String, message: String, subId: Int, promise: Promise) {
        try {
            val context = reactApplicationContext
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
                promise.reject("PERMISSION_DENIED", "SEND_SMS permission not granted")
                return
            }

            val subscriptionManager = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            var resolvedSubId = subId

            if (subscriptionManager != null && (resolvedSubId == 0 || resolvedSubId == 1)) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val subIds = subscriptionManager.getSubscriptionIds(resolvedSubId)
                        if (subIds != null && subIds.isNotEmpty()) {
                            resolvedSubId = subIds[0]
                        }
                    }
                } catch (e: Exception) {
                    Log.d("SIM", "Could not resolve subId for slot $resolvedSubId", e)
                }
            }

            val smsManager: SmsManager = if (resolvedSubId >= 0) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    context.getSystemService(SmsManager::class.java).createForSubscriptionId(resolvedSubId)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getSmsManagerForSubscriptionId(resolvedSubId)
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    context.getSystemService(SmsManager::class.java) ?: @Suppress("DEPRECATION") SmsManager.getDefault()
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getDefault()
                }
            }

            val parts = smsManager.divideMessage(message)
            if (parts.size > 1) {
                smsManager.sendMultipartTextMessage(phoneNumber, null, parts, null, null)
            } else {
                smsManager.sendTextMessage(phoneNumber, null, message, null, null)
            }

            // When BizSMS is Default SMS App, record outgoing message in system Sent box so it shows in threads
            if (SmsInboxHelper.isDefaultSmsApp(context)) {
                try {
                    val values = ContentValues().apply {
                        put(Telephony.Sms.ADDRESS, phoneNumber)
                        put(Telephony.Sms.BODY, message)
                        put(Telephony.Sms.DATE, System.currentTimeMillis())
                        put(Telephony.Sms.READ, 1)
                        put(Telephony.Sms.SEEN, 1)
                        put(Telephony.Sms.TYPE, Telephony.Sms.MESSAGE_TYPE_SENT)
                        if (resolvedSubId >= 0) put("sub_id", resolvedSubId)
                    }
                    context.contentResolver.insert(Telephony.Sms.Sent.CONTENT_URI, values)
                    SmsInboxHelper.emitInboxUpdated()
                } catch (_: Exception) {}
            }

            val result = Arguments.createMap()
            result.putBoolean("success", true)
            result.putInt("parts", parts.size)
            result.putString("message", "SMS sent to $phoneNumber")
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("SMS_FAILED", e.message, e)
        }
    }

    // ── SMS Inbox Reader, Default SMS Role, Delete & 5-Min Auto-Flush ────────

    @ReactMethod
    fun isDefaultSmsApp(promise: Promise) {
        try {
            promise.resolve(SmsInboxHelper.isDefaultSmsApp(reactApplicationContext))
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun requestDefaultSmsApp(promise: Promise) {
        try {
            val context = reactApplicationContext
            if (SmsInboxHelper.isDefaultSmsApp(context)) {
                promise.resolve(true)
                return
            }
            val activity = context.currentActivity
            if (activity == null) {
                promise.reject("NO_ACTIVITY", "App must be open to change Default SMS App")
                return
            }

            defaultSmsPromise?.resolve(false)
            defaultSmsPromise = promise

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val rm = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager
                if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_SMS)) {
                    val intent = rm.createRequestRoleIntent(RoleManager.ROLE_SMS)
                    activity.startActivityForResult(intent, REQ_DEFAULT_SMS_APP)
                    return
                }
            }

            val intent = Intent(Telephony.Sms.Intents.ACTION_CHANGE_DEFAULT).apply {
                putExtra(Telephony.Sms.Intents.EXTRA_PACKAGE_NAME, context.packageName)
            }
            activity.startActivityForResult(intent, REQ_DEFAULT_SMS_APP)
        } catch (e: Exception) {
            defaultSmsPromise = null
            promise.reject("DEFAULT_SMS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getSmsInbox(limit: Int, offset: Int, promise: Promise) {
        try {
            val context = reactApplicationContext
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                promise.reject("PERMISSION_DENIED", "READ_SMS permission not granted")
                return
            }

            val safeLimit = if (limit > 0) limit else 400
            val safeOffset = if (offset >= 0) offset else 0
            val contactMap = SmsInboxHelper.buildContactNameCache(context)

            // Build subId -> simSlotIndex lookup map
            val subToSlot = HashMap<Int, Int>()
            try {
                if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE)
                    == PackageManager.PERMISSION_GRANTED
                ) {
                    val sm = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
                    sm?.activeSubscriptionInfoList?.forEach { info ->
                        subToSlot[info.subscriptionId] = info.simSlotIndex
                    }
                }
            } catch (_: Exception) {}

            val items = Arguments.createArray()
            val cursor = context.contentResolver.query(
                Telephony.Sms.CONTENT_URI,
                null,
                null,
                null,
                "${Telephony.Sms.DATE} DESC"
            )

            cursor?.use {
                val idIdx = it.getColumnIndex(Telephony.Sms._ID)
                val threadIdx = it.getColumnIndex(Telephony.Sms.THREAD_ID)
                val addrIdx = it.getColumnIndex(Telephony.Sms.ADDRESS)
                val bodyIdx = it.getColumnIndex(Telephony.Sms.BODY)
                val dateIdx = it.getColumnIndex(Telephony.Sms.DATE)
                val typeIdx = it.getColumnIndex(Telephony.Sms.TYPE)
                val readIdx = it.getColumnIndex(Telephony.Sms.READ)
                var subIdCol = it.getColumnIndex("sub_id")
                if (subIdCol == -1) subIdCol = it.getColumnIndex("subscription_id")

                if (it.moveToPosition(safeOffset)) {
                    var count = 0
                    do {
                        val id = if (idIdx != -1) it.getString(idIdx) ?: "" else ""
                        val threadId = if (threadIdx != -1) it.getString(threadIdx) ?: "" else ""
                        val address = if (addrIdx != -1) it.getString(addrIdx) ?: "" else ""
                        val body = if (bodyIdx != -1) it.getString(bodyIdx) ?: "" else ""
                        val date = if (dateIdx != -1) it.getLong(dateIdx) else 0L
                        val rawType = if (typeIdx != -1) it.getInt(typeIdx) else 1
                        val isRead = if (readIdx != -1) it.getInt(readIdx) == 1 else true
                        val subId = if (subIdCol != -1) it.getInt(subIdCol) else -1

                        val typeStr = when (rawType) {
                            Telephony.Sms.MESSAGE_TYPE_INBOX -> "inbox"
                            Telephony.Sms.MESSAGE_TYPE_SENT -> "sent"
                            Telephony.Sms.MESSAGE_TYPE_DRAFT -> "draft"
                            Telephony.Sms.MESSAGE_TYPE_OUTBOX -> "outbox"
                            Telephony.Sms.MESSAGE_TYPE_FAILED -> "failed"
                            else -> "other"
                        }

                        val cleanDigits = address.replace(Regex("[^0-9]"), "")
                        val last10 = if (cleanDigits.length > 10) cleanDigits.takeLast(10) else cleanDigits
                        val resolvedName = if (last10.length >= 7) contactMap[last10] else null

                        val map = Arguments.createMap().apply {
                            putString("id", id)
                            putString("threadId", threadId.ifBlank { address })
                            putString("address", address.ifBlank { "Unknown" })
                            if (!resolvedName.isNullOrBlank()) putString("contactName", resolvedName)
                            putString("body", body)
                            putDouble("date", date.toDouble())
                            putString("type", typeStr)
                            putBoolean("read", isRead)
                            putInt("subId", subId)
                            val slot = subToSlot[subId] ?: -1
                            if (slot >= 0) putInt("simSlotIndex", slot)
                        }
                        items.pushMap(map)
                        count++
                    } while (count < safeLimit && it.moveToNext())
                }
            }

            promise.resolve(items)
        } catch (e: Exception) {
            promise.reject("SMS_INBOX_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun markThreadAsRead(threadId: String, promise: Promise) {
        try {
            val context = reactApplicationContext
            if (!SmsInboxHelper.isDefaultSmsApp(context) || threadId.isBlank()) {
                promise.resolve(false)
                return
            }
            val values = ContentValues().apply {
                put(Telephony.Sms.READ, 1)
                put(Telephony.Sms.SEEN, 1)
            }
            val updated = context.contentResolver.update(
                Telephony.Sms.CONTENT_URI,
                values,
                "${Telephony.Sms.THREAD_ID} = ? AND ${Telephony.Sms.READ} = 0",
                arrayOf(threadId)
            )
            promise.resolve(updated > 0)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun deleteSmsMessages(ids: ReadableArray, promise: Promise) {
        try {
            val context = reactApplicationContext
            if (!SmsInboxHelper.isDefaultSmsApp(context)) {
                promise.reject("NOT_DEFAULT_SMS", "Set BizSMS as Default SMS App to delete device messages.")
                return
            }
            val list = ArrayList<String>()
            for (i in 0 until ids.size()) {
                ids.getString(i)?.takeIf { it.isNotBlank() }?.let { list.add(it) }
            }
            val deleted = SmsInboxHelper.deleteSmsByIds(context, list)
            promise.resolve(deleted)
        } catch (e: Exception) {
            promise.reject("DELETE_SMS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun deleteSmsThreads(threadIds: ReadableArray, promise: Promise) {
        try {
            val context = reactApplicationContext
            if (!SmsInboxHelper.isDefaultSmsApp(context)) {
                promise.reject("NOT_DEFAULT_SMS", "Set BizSMS as Default SMS App to delete device threads.")
                return
            }
            val list = ArrayList<String>()
            for (i in 0 until threadIds.size()) {
                threadIds.getString(i)?.takeIf { it.isNotBlank() }?.let { list.add(it) }
            }
            val deleted = SmsInboxHelper.deleteSmsByThreads(context, list)
            promise.resolve(deleted)
        } catch (e: Exception) {
            promise.reject("DELETE_THREAD_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun flushMatchingSmsNow(promise: Promise) {
        Thread {
            try {
                val (deleted, pending) = SmsInboxHelper.sweepExpiredFlushingSms(
                    reactApplicationContext,
                    ignoreAge = true
                )
                val map = Arguments.createMap().apply {
                    putInt("deletedCount", deleted)
                    putInt("pendingCount", pending)
                }
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("FLUSH_ERROR", e.message, e)
            }
        }.start()
    }

    @ReactMethod
    fun sweepExpiredFlushingSmsNow(promise: Promise) {
        Thread {
            try {
                val (deleted, pending) = SmsInboxHelper.sweepExpiredFlushingSms(
                    reactApplicationContext,
                    ignoreAge = false
                )
                val map = Arguments.createMap().apply {
                    putInt("deletedCount", deleted)
                    putInt("pendingCount", pending)
                }
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("SWEEP_ERROR", e.message, e)
            }
        }.start()
    }

    @ReactMethod
    fun getPendingFlushQueue(promise: Promise) {
        try {
            val arr = SmsInboxHelper.getPendingFlushArray(reactApplicationContext)
            val result = Arguments.createArray()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                result.pushMap(Arguments.createMap().apply {
                    putString("smsId", obj.optLong("smsId", -1L).toString())
                    putString("address", obj.optString("address", ""))
                    putString("preview", obj.optString("preview", ""))
                    putDouble("date", obj.optLong("date", 0L).toDouble())
                    putDouble("expiresAt", obj.optLong("expiresAt", 0L).toDouble())
                })
            }
            promise.resolve(result)
        } catch (_: Exception) {
            promise.resolve(Arguments.createArray())
        }
    }

    companion object {
        private const val REQ_DEFAULT_SMS_APP = 7501
    }
}
