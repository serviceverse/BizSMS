package com.msg

import android.content.BroadcastReceiver
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log

/**
 * Receives incoming SMS messages when BizSMS is set as Android's Default SMS App (ROLE_SMS),
 * saves them to the system SMS Inbox provider, checks Important vs Flushing (5m auto-delete) rules,
 * schedules auto-flush if matched, and notifies the React Native inbox UI.
 */
class SmsDeliverReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        if (context == null || intent == null) return
        if (intent.action != Telephony.Sms.Intents.SMS_DELIVER_ACTION) return

        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isNullOrEmpty()) return

        // Group multipart PDUs by originating address
        val groupedBodies = LinkedHashMap<String, StringBuilder>()
        val groupedTimestamps = HashMap<String, Long>()
        for (sms in messages) {
            val addr = sms.displayOriginatingAddress ?: sms.originatingAddress ?: "Unknown"
            groupedBodies.getOrPut(addr) { StringBuilder() }.append(sms.displayMessageBody ?: "")
            if (!groupedTimestamps.containsKey(addr)) {
                groupedTimestamps[addr] = sms.timestampMillis.takeIf { it > 0 } ?: System.currentTimeMillis()
            }
        }

        val subId = intent.getIntExtra("subscription", -1)
        val payload = BizHelperUtils.loadSettingsPayload(context)
        val importantRules = payload?.optJSONArray("importantSmsRules")

        for ((address, bodyBuilder) in groupedBodies) {
            val body = bodyBuilder.toString()
            val timestamp = groupedTimestamps[address] ?: System.currentTimeMillis()

            var insertedId = -1L
            try {
                val values = ContentValues().apply {
                    put(Telephony.Sms.ADDRESS, address)
                    put(Telephony.Sms.BODY, body)
                    put(Telephony.Sms.DATE, timestamp)
                    put(Telephony.Sms.DATE_SENT, timestamp)
                    put(Telephony.Sms.READ, 0)
                    put(Telephony.Sms.SEEN, 0)
                    put(Telephony.Sms.TYPE, Telephony.Sms.MESSAGE_TYPE_INBOX)
                    if (subId >= 0) {
                        put("sub_id", subId)
                    }
                }
                val uri = context.contentResolver.insert(Telephony.Sms.Inbox.CONTENT_URI, values)
                if (uri != null) {
                    insertedId = try {
                        ContentUris.parseId(uri)
                    } catch (_: Exception) { -1L }
                }
            } catch (e: Exception) {
                Log.e("📩 SmsDeliverReceiver", "Failed inserting SMS into inbox", e)
            }

            val isImportant = SmsInboxHelper.matchesAnyRule(address, importantRules)
            val willFlush = SmsInboxHelper.handleIncomingSmsForFlushing(
                context, insertedId, address, body, timestamp
            )

            SmsInboxHelper.showIncomingSmsNotification(context, address, body, isImportant, willFlush)
        }

        // Also sweep any previously expired flushing items and refresh open UI
        SmsInboxHelper.sweepExpiredFlushingSms(context, ignoreAge = false)
        SmsInboxHelper.emitInboxUpdated()
    }
}
