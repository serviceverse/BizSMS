package com.msg

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.telephony.SmsManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Shared native helpers reused across CallReceiver, BizInCallService,
 * BizCallScreeningService, InCallActivity, and CallModule.
 */
object BizHelperUtils {
    private const val PREFS_NAME = "BizSMS_Native"
    private const val WHATSAPP_CHANNEL_ID = "bizsms_whatsapp_prompts"
    private const val SPAM_CHANNEL_ID = "bizsms_spam_blocked"

    fun normalizeDigits(raw: String?): String =
        (raw ?: "").replace(Regex("[^0-9+]"), "")

    fun last10Digits(raw: String?): String {
        val digits = (raw ?: "").replace(Regex("[^0-9]"), "")
        return if (digits.length > 10) digits.takeLast(10) else digits
    }

    fun matchesPhoneArray(candidate: String, jsonArray: JSONArray?): Boolean {
        if (jsonArray == null || candidate.isBlank()) return false
        val cleanCandidate = normalizeDigits(candidate)
        val cand10 = last10Digits(candidate)
        for (i in 0 until jsonArray.length()) {
            val rawEntry = jsonArray.optString(i, "")
            val cleanEntry = normalizeDigits(rawEntry)
            val entry10 = last10Digits(rawEntry)
            if (cleanEntry.isNotBlank() &&
                (cleanCandidate == cleanEntry || (cand10.length >= 7 && cand10 == entry10))
            ) {
                return true
            }
        }
        return false
    }

    fun loadSettingsPayload(context: Context): JSONObject? {
        return try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val str = prefs.getString("settings_payload", null) ?: return null
            JSONObject(str)
        } catch (_: Exception) {
            null
        }
    }

    fun lookupContactName(context: Context, number: String?): String? {
        if (number.isNullOrBlank()) return null
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return null
        }
        return try {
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
                if (cursor.moveToFirst()) cursor.getString(0)?.takeIf { it.isNotBlank() } else null
            }
        } catch (_: Exception) {
            null
        }
    }

    fun applyTemplateTags(template: String, profile: JSONObject, contactName: String?): String {
        val businessName = profile.optString("businessName", "Our Business")
        val ownerName = profile.optString("ownerName", "")
        val phone = profile.optString("phone", "")
        val whatsapp = profile.optString("whatsapp", "").ifBlank { phone }
        val mapsLink = profile.optString("mapsLink", "")
        val catalogLink = profile.optString("catalogLink", "")
        val tagline = profile.optString("tagline", "")

        return template
            .replace("{name}", contactName?.takeIf { it.isNotBlank() } ?: "Valued Customer", ignoreCase = true)
            .replace("{business_name}", businessName, ignoreCase = true)
            .replace("{owner_name}", ownerName, ignoreCase = true)
            .replace("{phone}", phone, ignoreCase = true)
            .replace("{whatsapp}", whatsapp, ignoreCase = true)
            .replace("{maps_link}", mapsLink, ignoreCase = true)
            .replace("{catalog_link}", catalogLink, ignoreCase = true)
            .replace("{tagline}", tagline, ignoreCase = true)
    }

    fun sendCarrierSms(
        context: Context,
        phoneNumber: String,
        message: String,
        subId: Int = -1
    ): Boolean {
        if (phoneNumber.isBlank() || message.isBlank()) return false
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            Log.w("📱 BizHelperUtils", "SEND_SMS permission not granted")
            return false
        }

        return try {
            val smsManager: SmsManager = if (subId >= 0) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    context.getSystemService(SmsManager::class.java).createForSubscriptionId(subId)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getSmsManagerForSubscriptionId(subId)
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    context.getSystemService(SmsManager::class.java)
                        ?: @Suppress("DEPRECATION") SmsManager.getDefault()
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
            true
        } catch (e: Exception) {
            Log.e("📱 BizHelperUtils", "Failed sending SMS", e)
            false
        }
    }

    fun markSmsSentTimestamp(context: Context, number: String, timestamp: Long = System.currentTimeMillis()) {
        val clean = normalizeDigits(number)
        if (clean.isBlank()) return
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putLong("last_sent_$clean", timestamp).apply()
    }

    fun saveNativeLog(
        context: Context,
        number: String,
        message: String,
        trigger: String,
        simId: Int = -1,
        status: String = "sent",
        contactName: String? = null
    ) {
        try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val existing = prefs.getString("pending_native_logs", "[]") ?: "[]"
            val jsonArray = JSONArray(existing)

            val logObj = JSONObject().apply {
                put("id", System.currentTimeMillis())
                put("number", number)
                if (!contactName.isNullOrBlank()) {
                    put("contactName", contactName)
                }
                put("message", message)
                put("status", status)
                put("trigger", trigger)
                put("parts", 1)
                put("subscriptionId", simId)
                put("timestamp", SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).format(Date()))
            }
            jsonArray.put(logObj)
            prefs.edit().putString("pending_native_logs", jsonArray.toString()).apply()
        } catch (e: Exception) {
            Log.e("📱 BizHelperUtils", "Failed to save native log", e)
        }
    }

    fun formatWhatsAppDigits(rawNumber: String, defaultCountryCode: String = "91"): String {
        val digitsOnly = rawNumber.replace(Regex("[^0-9]"), "")
        if (digitsOnly.isBlank()) return ""
        val cc = defaultCountryCode.replace(Regex("[^0-9]"), "").ifBlank { "91" }
        return when {
            digitsOnly.length == 10 -> "$cc$digitsOnly"
            digitsOnly.startsWith("0") && digitsOnly.length == 11 -> "$cc${digitsOnly.substring(1)}"
            else -> digitsOnly
        }
    }

    fun buildWhatsAppIntent(
        context: Context,
        phoneNumber: String,
        message: String,
        appPreference: String = "auto",
        countryCode: String = "91"
    ): Intent {
        val waPhone = formatWhatsAppDigits(phoneNumber, countryCode)
        val encodedText = Uri.encode(message)
        val uri = Uri.parse("https://api.whatsapp.com/send?phone=$waPhone&text=$encodedText")
        val intent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }

        val pm = context.packageManager
        val targetPkg = when (appPreference) {
            "whatsapp" -> "com.whatsapp"
            "whatsapp_business" -> "com.whatsapp.w4b"
            else -> {
                if (isPackageInstalled(pm, "com.whatsapp")) "com.whatsapp"
                else if (isPackageInstalled(pm, "com.whatsapp.w4b")) "com.whatsapp.w4b"
                else null
            }
        }
        if (targetPkg != null && isPackageInstalled(pm, targetPkg)) {
            intent.setPackage(targetPkg)
        }
        return intent
    }

    private fun isPackageInstalled(pm: PackageManager, pkgName: String): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(pkgName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(pkgName, 0)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openWhatsAppChat(
        context: Context,
        phoneNumber: String,
        message: String,
        appPreference: String = "auto",
        countryCode: String = "91"
    ): Boolean {
        return try {
            val intent = buildWhatsAppIntent(context, phoneNumber, message, appPreference, countryCode)
            context.startActivity(intent)
            true
        } catch (e: Exception) {
            try {
                // Fallback without setPackage in case browser / universal link needs to resolve
                val waPhone = formatWhatsAppDigits(phoneNumber, countryCode)
                val uri = Uri.parse("https://wa.me/$waPhone?text=${Uri.encode(message)}")
                val fallback = Intent(Intent.ACTION_VIEW, uri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(fallback)
                true
            } catch (err: Exception) {
                Log.e("📱 BizHelperUtils", "Could not open WhatsApp", err)
                false
            }
        }
    }

    fun sendWhatsAppCloudMessage(
        phoneNumberId: String,
        accessToken: String,
        recipientPhone: String,
        messageBody: String,
        countryCode: String = "91"
    ): Pair<Boolean, String> {
        val toNumber = formatWhatsAppDigits(recipientPhone, countryCode)
        if (phoneNumberId.isBlank() || accessToken.isBlank() || toNumber.isBlank()) {
            return Pair(false, "Missing WhatsApp Cloud API credentials or phone number")
        }
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("https://graph.facebook.com/v20.0/${phoneNumberId.trim()}/messages")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Authorization", "Bearer ${accessToken.trim()}")
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("messaging_product", "whatsapp")
                put("recipient_type", "individual")
                put("to", toNumber)
                put("type", "text")
                put("text", JSONObject().apply {
                    put("preview_url", true)
                    put("body", messageBody)
                })
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(payload.toString())
                writer.flush()
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val resp = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code in 200..299) {
                Pair(true, resp)
            } else {
                Pair(false, "HTTP $code: $resp")
            }
        } catch (e: Exception) {
            Pair(false, e.message ?: "Network error")
        } finally {
            conn?.disconnect()
        }
    }

    fun showWhatsAppActionNotification(
        context: Context,
        phoneNumber: String,
        displayName: String?,
        message: String,
        isMissed: Boolean,
        appPreference: String = "auto",
        countryCode: String = "91"
    ) {
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(
                    WHATSAPP_CHANNEL_ID,
                    "WhatsApp Follow-ups",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "One-tap WhatsApp messages after missed or completed calls"
                }
                nm.createNotificationChannel(ch)
            }

            val waIntent = buildWhatsAppIntent(context, phoneNumber, message, appPreference, countryCode)
            val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            val reqCode = ((System.currentTimeMillis() % 100000) + 5000).toInt()
            val pendingIntent = PendingIntent.getActivity(context, reqCode, waIntent, piFlags)

            val caller = displayName?.takeIf { it.isNotBlank() } ?: phoneNumber
            val title = if (isMissed) {
                "Send WhatsApp to $caller (Missed Call)"
            } else {
                "Send WhatsApp to $caller (Call Ended)"
            }

            val notification = NotificationCompat.Builder(context, WHATSAPP_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.sym_action_chat)
                .setContentTitle(title)
                .setContentText("Tap to send: $message")
                .setStyle(NotificationCompat.BigTextStyle().bigText("Tap to send in WhatsApp:\n$message"))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .addAction(android.R.drawable.ic_menu_send, "Send WhatsApp", pendingIntent)
                .build()

            nm.notify(reqCode, notification)
        } catch (e: Exception) {
            Log.e("📱 BizHelperUtils", "Failed showing WhatsApp notification", e)
        }
    }

    fun showSpamBlockedNotification(context: Context, number: String, displayName: String?) {
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(
                    SPAM_CHANNEL_ID,
                    "Blocked Spam Calls",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Silent record of automatically screened spam calls"
                }
                nm.createNotificationChannel(ch)
            }
            val label = displayName?.takeIf { it.isNotBlank() } ?: number
            val notification = NotificationCompat.Builder(context, SPAM_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_delete)
                .setContentTitle("Spam Call Blocked")
                .setContentText("Automatically rejected call from $label")
                .setAutoCancel(true)
                .build()
            nm.notify(8800 + (System.currentTimeMillis() % 500).toInt(), notification)
        } catch (_: Exception) {}
    }
}
