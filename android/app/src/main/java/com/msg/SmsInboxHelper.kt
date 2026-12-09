package com.msg

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.provider.Telephony
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject

/**
 * Core SMS management utilities:
 * - Default SMS App check (ROLE_SMS / Telephony.Sms)
 * - Important (IMP) vs Auto-Flushing (5-minute auto-delete) rule matching by extension/operator or number
 * - Scheduled 5-minute expiration queue & AlarmManager trigger
 * - ContentResolver delete (individual SMS, bulk threads, immediate flush, expired sweep)
 */
object SmsInboxHelper {
    private const val PREFS_NAME = "BizSMS_Native"
    private const val KEY_FLUSH_QUEUE = "pending_flush_queue"
    private const val CHANNEL_SMS_ID = "bizsms_incoming_sms"
    const val DEFAULT_FLUSH_DELAY_MS = 5 * 60 * 1000L

    private var reactContext: ReactApplicationContext? = null

    fun attachReactContext(rc: ReactApplicationContext) {
        reactContext = rc
    }

    fun emitInboxUpdated() {
        val rc = reactContext ?: return
        try {
            if (rc.hasActiveReactInstance()) {
                rc.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("SmsInboxUpdated", null)
            }
        } catch (e: Exception) {
            Log.d("📩 SmsInboxHelper", "Emit skipped: ${e.message}")
        }
    }

    fun isDefaultSmsApp(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val rm = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager
                if (rm != null && rm.isRoleHeld(RoleManager.ROLE_SMS)) {
                    return true
                }
            } catch (_: Exception) {}
        }
        return try {
            Telephony.Sms.getDefaultSmsPackage(context) == context.packageName
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Extracts operator/header extension from Indian/global DLT sender IDs.
     * Example: "JM-JIOINF" -> "JIOINF", "AX-HDFCBK-S" -> "HDFCBK", "VK-PHONPE" -> "PHONPE".
     */
    fun extractSenderExtension(address: String): String {
        val trimmed = address.trim().uppercase()
        if (trimmed.isBlank()) return ""
        // Strip 2-letter carrier prefix like JM-, AD-, VK-, AX- and optional trailing -S / -P / -T
        var work = trimmed
        val dltPrefix = Regex("^[A-Z0-9]{2}[-_](.+)$")
        dltPrefix.find(work)?.let { m ->
            work = m.groupValues[1]
        }
        val dltSuffix = Regex("^(.+?)[-_][SPTG]$")
        dltSuffix.find(work)?.let { m ->
            work = m.groupValues[1]
        }
        return work
    }

    fun matchesRule(address: String, rule: JSONObject): Boolean {
        val pattern = rule.optString("pattern", "").trim()
        val matchType = rule.optString("matchType", "extension").lowercase()
        if (pattern.isBlank() || address.isBlank()) return false

        val upperAddr = address.trim().uppercase()
        val upperPattern = pattern.uppercase()

        if (matchType == "exact" || matchType == "number") {
            val candDigits = address.replace(Regex("[^0-9]"), "")
            val patDigits = pattern.replace(Regex("[^0-9]"), "")
            if (candDigits.length >= 7 && patDigits.length >= 7) {
                return candDigits.takeLast(10) == patDigits.takeLast(10) || candDigits == patDigits
            }
            return upperAddr == upperPattern
        }

        // Default "extension" / operator keyword matching:
        // Matches either the full sender ID ("JM-JIOINF"), its extracted core ("JIOINF"),
        // or substring contains ("JIO", "HDFC", "PHONEPE"), OR matching mobile last-10 digits.
        val addrExt = extractSenderExtension(upperAddr)
        val patExt = extractSenderExtension(upperPattern)
        val candDigits = address.replace(Regex("[^0-9]"), "")
        val patDigits = pattern.replace(Regex("[^0-9]"), "")
        if (patDigits.length >= 7 && candDigits.length >= 7 &&
            (candDigits.takeLast(10) == patDigits.takeLast(10) || candDigits.contains(patDigits))
        ) {
            return true
        }

        return upperAddr.contains(upperPattern) ||
            (addrExt.isNotBlank() && patExt.isNotBlank() && (addrExt.contains(patExt) || patExt.contains(addrExt)))
    }

    fun matchesAnyRule(address: String, rules: JSONArray?): Boolean {
        if (rules == null || address.isBlank()) return false
        for (i in 0 until rules.length()) {
            val obj = rules.optJSONObject(i) ?: continue
            if (matchesRule(address, obj)) return true
        }
        return false
    }

    fun getMatchedRuleLabel(address: String, rules: JSONArray?): String? {
        if (rules == null || address.isBlank()) return null
        for (i in 0 until rules.length()) {
            val obj = rules.optJSONObject(i) ?: continue
            if (matchesRule(address, obj)) {
                return obj.optString("label", obj.optString("pattern", "")).takeIf { it.isNotBlank() }
            }
        }
        return null
    }

    /**
     * Called when a new SMS arrives (in SmsDeliverReceiver or foreground sync).
     * If sender matches a Flushing rule (and NOT an Important rule), queues it for auto-delete in 5 minutes.
     * Returns true if queued for flushing.
     */
    fun handleIncomingSmsForFlushing(
        context: Context,
        smsId: Long,
        address: String,
        body: String,
        timestampMs: Long
    ): Boolean {
        val payload = BizHelperUtils.loadSettingsPayload(context) ?: return false
        val importantRules = payload.optJSONArray("importantSmsRules")
        if (matchesAnyRule(address, importantRules)) {
            return false
        }

        val flushingRules = payload.optJSONArray("flushingSmsRules")
        if (!matchesAnyRule(address, flushingRules)) {
            return false
        }

        val delayMinutes = payload.optInt("smsFlushDelayMinutes", 5).coerceIn(1, 60)
        val expiresAt = timestampMs + delayMinutes * 60 * 1000L

        enqueueFlushItem(context, smsId, address, body, timestampMs, expiresAt)
        scheduleFlushAlarm(context, expiresAt)
        return true
    }

    fun enqueueFlushItem(
        context: Context,
        smsId: Long,
        address: String,
        body: String,
        dateMs: Long,
        expiresAt: Long
    ) {
        try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val arr = JSONArray(prefs.getString(KEY_FLUSH_QUEUE, "[]") ?: "[]")

            // Avoid duplicates by smsId (if > 0) or address+dateMs
            for (i in 0 until arr.length()) {
                val existing = arr.optJSONObject(i) ?: continue
                if ((smsId > 0 && existing.optLong("smsId", -1) == smsId) ||
                    (existing.optString("address") == address && existing.optLong("date", -1) == dateMs)
                ) {
                    return
                }
            }

            arr.put(JSONObject().apply {
                put("smsId", smsId)
                put("address", address)
                put("preview", body.take(60))
                put("date", dateMs)
                put("expiresAt", expiresAt)
            })
            prefs.edit().putString(KEY_FLUSH_QUEUE, arr.toString()).apply()
        } catch (e: Exception) {
            Log.e("📩 SmsInboxHelper", "Failed to enqueue flush item", e)
        }
    }

    fun scheduleFlushAlarm(context: Context, triggerAtMs: Long) {
        try {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            val intent = Intent(context, FlushSmsReceiver::class.java).apply {
                action = FlushSmsReceiver.ACTION_SWEEP_FLUSH
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            val pi = PendingIntent.getBroadcast(context, 7901, intent, flags)

            val safeTriggerAt = maxOf(System.currentTimeMillis() + 5000L, triggerAtMs)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, safeTriggerAt, pi)
            } else {
                alarmManager.set(AlarmManager.RTC_WAKEUP, safeTriggerAt, pi)
            }
        } catch (e: Exception) {
            Log.w("📩 SmsInboxHelper", "Could not schedule flush alarm", e)
        }
    }

    /**
     * Deletes any SMS matching Flushing rules that has reached/passed the configured delay (default 5 min),
     * OR any explicitly expired entry in pending_flush_queue. Important senders are always skipped!
     */
    fun sweepExpiredFlushingSms(context: Context, ignoreAge: Boolean = false): Pair<Int, Int> {
        if (!isDefaultSmsApp(context)) {
            return Pair(0, getPendingFlushArray(context).length())
        }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return Pair(0, 0)
        }

        val payload = BizHelperUtils.loadSettingsPayload(context)
        val importantRules = payload?.optJSONArray("importantSmsRules")
        val flushingRules = payload?.optJSONArray("flushingSmsRules")
        val delayMinutes = (payload?.optInt("smsFlushDelayMinutes", 5) ?: 5).coerceIn(1, 60)
        val delayMs = delayMinutes * 60 * 1000L
        val now = System.currentTimeMillis()

        val idsToDelete = HashSet<String>()
        val remainingQueue = JSONArray()
        var nextEarliestExpiry = Long.MAX_VALUE

        // 1. Check explicit queue entries first
        val queue = getPendingFlushArray(context)
        for (i in 0 until queue.length()) {
            val item = queue.optJSONObject(i) ?: continue
            val smsId = item.optLong("smsId", -1L)
            val addr = item.optString("address", "")
            val expiresAt = item.optLong("expiresAt", 0L)

            if (matchesAnyRule(addr, importantRules)) {
                continue // Became important -> drop from flush queue
            }

            if (ignoreAge || now >= expiresAt) {
                if (smsId > 0) idsToDelete.add(smsId.toString())
            } else {
                remainingQueue.put(item)
                if (expiresAt < nextEarliestExpiry) nextEarliestExpiry = expiresAt
            }
        }

        // 2. Also scan system SMS inbox/all for any SMS matching active flushingRules
        if (flushingRules != null && flushingRules.length() > 0) {
            try {
                val cursor = context.contentResolver.query(
                    Telephony.Sms.CONTENT_URI,
                    arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.DATE, Telephony.Sms.BODY),
                    null,
                    null,
                    "${Telephony.Sms.DATE} DESC"
                )
                cursor?.use {
                    val idIdx = it.getColumnIndex(Telephony.Sms._ID)
                    val addrIdx = it.getColumnIndex(Telephony.Sms.ADDRESS)
                    val dateIdx = it.getColumnIndex(Telephony.Sms.DATE)
                    val bodyIdx = it.getColumnIndex(Telephony.Sms.BODY)
                    var scanned = 0
                    while (it.moveToNext() && scanned < 600) {
                        scanned++
                        val id = if (idIdx != -1) it.getLong(idIdx) else -1L
                        val addr = if (addrIdx != -1) it.getString(addrIdx) ?: "" else ""
                        val date = if (dateIdx != -1) it.getLong(dateIdx) else 0L
                        val body = if (bodyIdx != -1) it.getString(bodyIdx) ?: "" else ""

                        if (id <= 0 || addr.isBlank()) continue
                        if (matchesAnyRule(addr, importantRules)) continue
                        if (!matchesAnyRule(addr, flushingRules)) continue

                        val ageMs = now - date
                        if (ignoreAge || ageMs >= delayMs) {
                            idsToDelete.add(id.toString())
                        } else {
                            // Still under 5m window -> ensure queued & scheduled
                            val expiresAt = date + delayMs
                            var alreadyQueued = false
                            for (q in 0 until remainingQueue.length()) {
                                if (remainingQueue.optJSONObject(q)?.optLong("smsId", -1L) == id) {
                                    alreadyQueued = true
                                    break
                                }
                            }
                            if (!alreadyQueued) {
                                remainingQueue.put(JSONObject().apply {
                                    put("smsId", id)
                                    put("address", addr)
                                    put("preview", body.take(60))
                                    put("date", date)
                                    put("expiresAt", expiresAt)
                                })
                            }
                            if (expiresAt < nextEarliestExpiry) nextEarliestExpiry = expiresAt
                        }
                    }
                }
            } catch (e: Exception) {
                Log.e("📩 SmsInboxHelper", "Error scanning SMS for flush", e)
            }
        }

        // Persist updated queue & schedule next alarm if items remain
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_FLUSH_QUEUE, remainingQueue.toString()).apply()

        if (nextEarliestExpiry < Long.MAX_VALUE) {
            scheduleFlushAlarm(context, nextEarliestExpiry)
        }

        val deletedCount = if (idsToDelete.isNotEmpty()) {
            deleteSmsByIds(context, idsToDelete.toList())
        } else 0

        if (deletedCount > 0) {
            BizHelperUtils.saveNativeLog(
                context = context,
                number = "Auto-Flush",
                message = "Flushed $deletedCount unwanted SMS message(s) after delay.",
                trigger = "sms_flushed",
                status = "sent"
            )
            emitInboxUpdated()
        }

        return Pair(deletedCount, remainingQueue.length())
    }

    fun getPendingFlushArray(context: Context): JSONArray {
        return try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            JSONArray(prefs.getString(KEY_FLUSH_QUEUE, "[]") ?: "[]")
        } catch (_: Exception) {
            JSONArray()
        }
    }

    fun deleteSmsByIds(context: Context, ids: List<String>): Int {
        if (ids.isEmpty() || !isDefaultSmsApp(context)) return 0
        var totalDeleted = 0
        try {
            // Chunk in batches of 100 to keep SQLite placeholders safe
            val chunks = ids.chunked(100)
            for (chunk in chunks) {
                val placeholders = chunk.joinToString(",") { "?" }
                val deleted = context.contentResolver.delete(
                    Telephony.Sms.CONTENT_URI,
                    "${Telephony.Sms._ID} IN ($placeholders)",
                    chunk.toTypedArray()
                )
                if (deleted > 0) totalDeleted += deleted
            }
            pruneQueueByIds(context, ids.toSet())
            emitInboxUpdated()
        } catch (e: Exception) {
            Log.e("📩 SmsInboxHelper", "Failed deleting SMS by IDs", e)
        }
        return totalDeleted
    }

    fun deleteSmsByThreads(context: Context, threadIds: List<String>): Int {
        if (threadIds.isEmpty() || !isDefaultSmsApp(context)) return 0
        var totalDeleted = 0
        try {
            val chunks = threadIds.chunked(100)
            for (chunk in chunks) {
                val placeholders = chunk.joinToString(",") { "?" }
                val deleted = context.contentResolver.delete(
                    Telephony.Sms.CONTENT_URI,
                    "${Telephony.Sms.THREAD_ID} IN ($placeholders)",
                    chunk.toTypedArray()
                )
                if (deleted > 0) totalDeleted += deleted
            }
            emitInboxUpdated()
        } catch (e: Exception) {
            Log.e("📩 SmsInboxHelper", "Failed deleting SMS threads", e)
        }
        return totalDeleted
    }

    private fun pruneQueueByIds(context: Context, removedIds: Set<String>) {
        try {
            val queue = getPendingFlushArray(context)
            val next = JSONArray()
            for (i in 0 until queue.length()) {
                val obj = queue.optJSONObject(i) ?: continue
                val idStr = obj.optLong("smsId", -1L).toString()
                if (!removedIds.contains(idStr)) next.put(obj)
            }
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_FLUSH_QUEUE, next.toString())
                .apply()
        } catch (_: Exception) {}
    }

    fun showIncomingSmsNotification(
        context: Context,
        address: String,
        body: String,
        isImportant: Boolean,
        willAutoFlush: Boolean
    ) {
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(
                    CHANNEL_SMS_ID,
                    "Incoming SMS Messages",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "Alerts for incoming text messages"
                }
                nm.createNotificationChannel(ch)
            }

            val contactName = BizHelperUtils.lookupContactName(context, address)
            val senderLabel = contactName ?: address
            val titlePrefix = when {
                isImportant -> "★ IMP • "
                willAutoFlush -> "⏳ Flush in 5m • "
                else -> ""
            }

            val openIntent = Intent(context, MainActivity::class.java).apply {
                data = Uri.parse("sms:${Uri.encode(address)}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            val notifId = 9200 + (address.hashCode() and 0xFF)
            val pi = PendingIntent.getActivity(context, notifId, openIntent, flags)

            val notif = NotificationCompat.Builder(context, CHANNEL_SMS_ID)
                .setSmallIcon(android.R.drawable.sym_action_chat)
                .setContentTitle("$titlePrefix$senderLabel")
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(if (willAutoFlush) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build()

            nm.notify(notifId, notif)
        } catch (e: Exception) {
            Log.e("📩 SmsInboxHelper", "Failed posting incoming SMS notification", e)
        }
    }

    fun buildContactNameCache(context: Context): Map<String, String> {
        val map = HashMap<String, String>()
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return map
        }
        try {
            context.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                ),
                null,
                null,
                null
            )?.use { cursor ->
                val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                while (cursor.moveToNext()) {
                    val name = if (nameIdx != -1) cursor.getString(nameIdx) else null
                    val num = if (numIdx != -1) cursor.getString(numIdx) else null
                    if (!name.isNullOrBlank() && !num.isNullOrBlank()) {
                        val clean = num.replace(Regex("[^0-9]"), "")
                        val last10 = if (clean.length > 10) clean.takeLast(10) else clean
                        if (last10.length >= 7 && !map.containsKey(last10)) {
                            map[last10] = name
                        }
                    }
                }
            }
        } catch (_: Exception) {}
        return map
    }
}
