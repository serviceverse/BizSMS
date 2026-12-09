package com.msg

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.provider.CallLog
import android.telephony.TelephonyManager
import android.util.Log
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import java.util.Calendar

class CallReceiver : BroadcastReceiver() {

    companion object {
        var isAppForeground = false
        var savedIncomingNumber: String? = null
        private var wasRinging = false
        private var wasAnswered = false
        private var lastProcessedNumber: String? = null
        private var lastProcessedTime: Long = 0

        fun markRecentlyHandled(cleanNumber: String) {
            lastProcessedNumber = cleanNumber
            lastProcessedTime = System.currentTimeMillis()
        }
    }

    override fun onReceive(context: Context?, intent: Intent?) {
        if (intent == null || context == null) return

        when (intent.getStringExtra(TelephonyManager.EXTRA_STATE)) {
            TelephonyManager.EXTRA_STATE_RINGING -> {
                wasRinging = true
                @Suppress("DEPRECATION")
                val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
                if (!number.isNullOrBlank()) {
                    savedIncomingNumber = number
                }
                Log.d("📞 BizSMS Receiver", "Incoming call ringing: $number")
            }

            TelephonyManager.EXTRA_STATE_OFFHOOK -> {
                wasAnswered = true
                Log.d("📞 BizSMS Receiver", "Call answered / offhook")
            }

            TelephonyManager.EXTRA_STATE_IDLE -> {
                Log.d("📞 BizSMS Receiver", "Call idle / ended (Phone locked/asleep: ${!isAppForeground})")
                val wasIncomingCall = wasRinging
                val isMissed = wasRinging && !wasAnswered
                val isAnswered = wasRinging && wasAnswered
                val wasOffhook = wasAnswered

                // Reset state flags for next call
                wasRinging = false
                wasAnswered = false

                // Advance Auto-Caller sequence even when outgoing calls finish
                if (!wasIncomingCall) {
                    AutoCallerManager.onCallDisconnected(context, wasAnsweredHint = wasOffhook)
                    Log.d("📞 BizSMS Receiver", "Not an incoming call (outgoing or unknown). Skipping auto-reply.")
                    return
                }

                // If React Native app is active in foreground, let JS listener handle
                if (isAppForeground) {
                    Log.d("📞 BizSMS Receiver", "App is active in foreground; letting React Native listener handle.")
                    return
                }

                val pendingResult = goAsync()
                val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                val wakeLock = powerManager?.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "BizSMS:CallReceiverWakeLock"
                )
                try {
                    wakeLock?.acquire(15000)
                } catch (e: Exception) {
                    Log.w("📞 BizSMS Receiver", "WakeLock acquire notice", e)
                }

                Thread {
                    try {
                        Thread.sleep(1200) // Ensure system CallLog has flushed
                        handleCallEnded(context, isMissed, isAnswered)
                    } catch (e: Exception) {
                        Log.e("📞 BizSMS Receiver", "Error in background handler", e)
                    } finally {
                        try {
                            if (wakeLock != null && wakeLock.isHeld) {
                                wakeLock.release()
                            }
                        } catch (_: Exception) {}
                        try {
                            pendingResult.finish()
                        } catch (_: Exception) {}
                    }
                }.start()
            }
        }
    }

    private fun handleCallEnded(context: Context, isMissedCandidate: Boolean, isAnsweredCandidate: Boolean) {
        val lastCall = getLastCallDetails(context)
        val rawNumber = lastCall?.first ?: savedIncomingNumber ?: return
        val callType = lastCall?.second ?: if (isAnsweredCandidate) "INCOMING" else "MISSED"
        savedIncomingNumber = null

        val cleanNumber = BizHelperUtils.normalizeDigits(rawNumber)
        if (cleanNumber.isBlank()) return

        // Prevent duplicate processing within 5 seconds (also guards Reject-with-SMS)
        val now = System.currentTimeMillis()
        if (cleanNumber == lastProcessedNumber && (now - lastProcessedTime) < 5000) {
            Log.d("📞 BizSMS Receiver", "Duplicate event detected for $cleanNumber. Skipping.")
            return
        }
        lastProcessedNumber = cleanNumber
        lastProcessedTime = now

        if (callType == "OUTGOING" || callType == "BLOCKED") {
            Log.d("📞 BizSMS Receiver", "$callType call ended. Skipping auto-reply.")
            return
        }

        val isAnswered = isAnsweredCandidate || callType == "INCOMING"
        val isMissed = !isAnswered && (callType == "MISSED" || callType == "REJECTED" || isMissedCandidate)
        if (!isMissed && !isAnswered) return

        val json = BizHelperUtils.loadSettingsPayload(context) ?: return
        try {
            val automations = json.optJSONObject("automations") ?: return
            val profile = json.optJSONObject("profile") ?: org.json.JSONObject()
            val blockedContacts = json.optJSONArray("blockedNumbers") ?: JSONArray()
            val spamContacts = json.optJSONArray("spamNumbers") ?: JSONArray()

            // Skip Blocked/VIP & Spam numbers
            if (BizHelperUtils.matchesPhoneArray(cleanNumber, blockedContacts) ||
                BizHelperUtils.matchesPhoneArray(cleanNumber, spamContacts)
            ) {
                Log.d("📞 BizSMS Receiver", "Caller $cleanNumber is Excluded/Spam. Skipping auto-reply.")
                return
            }

            // Working Hours Check
            if (automations.optBoolean("workingHoursOnly", false)) {
                val start = automations.optString("workingHoursStart", "09:00")
                val end = automations.optString("workingHoursEnd", "20:00")
                if (!isWithinHours(start, end)) {
                    Log.d("📞 BizSMS Receiver", "Outside working hours. Skipping.")
                    return
                }
            }

            val prefs = context.getSharedPreferences("BizSMS_Native", Context.MODE_PRIVATE)
            val antiSpamHours = automations.optInt("antiSpamHours", 24)
            val cooldownMs = antiSpamHours.toLong() * 60 * 60 * 1000
            val contactName = BizHelperUtils.lookupContactName(context, cleanNumber)
            val selectedSimId = automations.optInt("selectedSimId", -1)

            // ── A. Carrier SMS Auto-Reply ───────────────────────────────
            val smsEnabled = if (isMissed) {
                automations.optBoolean("missedCallEnabled", true)
            } else {
                automations.optBoolean("callEndedEnabled", true)
            }

            if (smsEnabled) {
                val lastSmsKey = "last_sent_$cleanNumber"
                val lastSmsAt = prefs.getLong(lastSmsKey, 0L)
                if (now - lastSmsAt >= cooldownMs) {
                    val rawTemplate = if (isMissed) {
                        automations.optString("missedCallTemplate", "")
                    } else {
                        automations.optString("callEndedTemplate", "")
                    }
                    if (rawTemplate.isNotBlank()) {
                        val finalSms = BizHelperUtils.applyTemplateTags(rawTemplate, profile, contactName)
                        if (BizHelperUtils.sendCarrierSms(context, cleanNumber, finalSms, selectedSimId)) {
                            prefs.edit().putLong(lastSmsKey, now).apply()
                            BizHelperUtils.saveNativeLog(
                                context = context,
                                number = cleanNumber,
                                message = finalSms,
                                trigger = if (isMissed) "missed_call" else "call_ended",
                                simId = selectedSimId,
                                status = "sent",
                                contactName = contactName
                            )
                            showNotification(context, isMissed, contactName ?: cleanNumber)
                        }
                    }
                }
            }

            // ── B. WhatsApp Auto-Message (Missed Call / Call Ended) ────
            val waEnabled = if (isMissed) {
                automations.optBoolean("whatsappMissedCallEnabled", false)
            } else {
                automations.optBoolean("whatsappCallEndedEnabled", false)
            }

            if (waEnabled) {
                val lastWaKey = "last_wa_$cleanNumber"
                val lastWaAt = prefs.getLong(lastWaKey, 0L)
                if (now - lastWaAt >= cooldownMs) {
                    val waTemplate = if (isMissed) {
                        automations.optString("whatsappMissedCallTemplate", "")
                    } else {
                        automations.optString("whatsappCallEndedTemplate", "")
                    }
                    if (waTemplate.isNotBlank()) {
                        val finalWaMsg = BizHelperUtils.applyTemplateTags(waTemplate, profile, contactName)
                        val countryCode = automations.optString("whatsappCountryCode", "91")
                        val appPref = automations.optString("whatsappAppPreference", "auto")
                        val cloudEnabled = automations.optBoolean("whatsappCloudApiEnabled", false)
                        val phoneNumberId = automations.optString("whatsappPhoneNumberId", "")
                        val accessToken = automations.optString("whatsappAccessToken", "")
                        val triggerName = if (isMissed) "whatsapp_missed" else "whatsapp_ended"

                        if (cloudEnabled && phoneNumberId.isNotBlank() && accessToken.isNotBlank()) {
                            val (ok, _) = BizHelperUtils.sendWhatsAppCloudMessage(
                                phoneNumberId,
                                accessToken,
                                cleanNumber,
                                finalWaMsg,
                                countryCode
                            )
                            if (ok) {
                                prefs.edit().putLong(lastWaKey, now).apply()
                                BizHelperUtils.saveNativeLog(
                                    context = context,
                                    number = cleanNumber,
                                    message = finalWaMsg,
                                    trigger = triggerName,
                                    simId = selectedSimId,
                                    status = "sent",
                                    contactName = contactName
                                )
                            } else {
                                // Fallback to 1-tap notification if Cloud API request fails
                                prefs.edit().putLong(lastWaKey, now).apply()
                                BizHelperUtils.showWhatsAppActionNotification(
                                    context, cleanNumber, contactName, finalWaMsg, isMissed, appPref, countryCode
                                )
                            }
                        } else {
                            // Background safe path: post high-priority 1-tap WhatsApp action notification
                            prefs.edit().putLong(lastWaKey, now).apply()
                            BizHelperUtils.showWhatsAppActionNotification(
                                context, cleanNumber, contactName, finalWaMsg, isMissed, appPref, countryCode
                            )
                            BizHelperUtils.saveNativeLog(
                                context = context,
                                number = cleanNumber,
                                message = "[WhatsApp Prompt] $finalWaMsg",
                                trigger = triggerName,
                                simId = selectedSimId,
                                status = "sent",
                                contactName = contactName
                            )
                        }
                    }
                }
            }
        } catch (e: Exception) {
            Log.e("📞 BizSMS Receiver", "Error executing auto-reply", e)
        }
    }

    private fun isWithinHours(start: String, end: String): Boolean {
        return try {
            val cal = Calendar.getInstance()
            val currentMinutes = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
            val startParts = start.split(":").map { it.toInt() }
            val endParts = end.split(":").map { it.toInt() }
            val startMinutes = startParts[0] * 60 + startParts[1]
            val endMinutes = endParts[0] * 60 + endParts[1]
            currentMinutes in startMinutes..endMinutes
        } catch (_: Exception) {
            true
        }
    }

    private fun showNotification(context: Context, isMissed: Boolean, target: String) {
        try {
            val channelId = "bizsms_activity"
            val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = NotificationChannel(channelId, "BizSMS Activity", NotificationManager.IMPORTANCE_LOW)
                channel.description = "Notifies when automated replies are dispatched"
                notificationManager.createNotificationChannel(channel)
            }

            val title = if (isMissed) "BizSMS: Missed Call Auto-Reply Sent" else "BizSMS: Post-Call Card Sent"
            val notification = NotificationCompat.Builder(context, channelId)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText("Dispatched automated SMS to $target")
                .setAutoCancel(true)
                .build()

            notificationManager.notify((System.currentTimeMillis() % 10000).toInt(), notification)
        } catch (e: Exception) {
            Log.e("📞 BizSMS Receiver", "Failed to show notification", e)
        }
    }

    private fun getLastCallDetails(context: Context): Pair<String, String>? {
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
                    if (now - callEndTime > 5 * 60 * 1000) {
                        return null
                    }
                    val typeStr = when (type) {
                        CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                        CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                        CallLog.Calls.MISSED_TYPE -> "MISSED"
                        CallLog.Calls.REJECTED_TYPE -> "REJECTED"
                        CallLog.Calls.BLOCKED_TYPE -> "BLOCKED"
                        else -> "OTHER"
                    }
                    Pair(number, typeStr)
                } else null
            }
        } catch (e: Exception) {
            Log.e("📞 BizSMS Receiver", "Failed to read call log", e)
            null
        }
    }
}
