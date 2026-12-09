package com.msg

import android.os.Build
import android.telecom.Call
import android.telecom.CallScreeningService
import android.util.Log
import androidx.annotation.RequiresApi
import org.json.JSONArray

/**
 * Android CallScreeningService that automatically blocks/rejects incoming calls
 * from numbers marked as Spam / Call-Blocked in BizSMS contacts.
 */
@RequiresApi(Build.VERSION_CODES.N)
class BizCallScreeningService : CallScreeningService() {

    override fun onScreenCall(callDetails: Call.Details) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            if (callDetails.callDirection != Call.Details.DIRECTION_INCOMING) {
                respondToCall(callDetails, CallResponse.Builder().build())
                return
            }
        }

        val rawNumber = callDetails.handle?.schemeSpecificPart ?: ""
        val cleanNumber = BizHelperUtils.normalizeDigits(rawNumber)

        val payload = BizHelperUtils.loadSettingsPayload(this)
        val spamNumbers = payload?.optJSONArray("spamNumbers") ?: JSONArray()
        val isSpam = cleanNumber.isNotBlank() && BizHelperUtils.matchesPhoneArray(cleanNumber, spamNumbers)

        if (isSpam) {
            Log.d("🛡️ BizCallScreening", "Auto-blocking spam/call-blocked number: $cleanNumber")
            val response = CallResponse.Builder()
                .setDisallowCall(true)
                .setRejectCall(true)
                .setSkipCallLog(false)
                .setSkipNotification(true)
                .build()
            respondToCall(callDetails, response)

            val contactName = BizHelperUtils.lookupContactName(this, cleanNumber)
            BizHelperUtils.showSpamBlockedNotification(this, cleanNumber, contactName)
            BizHelperUtils.saveNativeLog(
                context = this,
                number = cleanNumber,
                message = "Incoming call automatically rejected by BizSMS Call Screening (Spam/Call-Blocked).",
                trigger = "spam_blocked",
                status = "sent",
                contactName = contactName
            )
            return
        }

        respondToCall(callDetails, CallResponse.Builder().build())
    }
}
