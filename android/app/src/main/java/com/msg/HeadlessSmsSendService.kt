package com.msg

import android.app.Service
import android.content.Intent
import android.net.Uri
import android.os.IBinder
import android.telephony.TelephonyManager

/**
 * Required service for Android ROLE_SMS (Default SMS App) eligibility.
 * Handles quick Respond-Via-Message requests from the OS.
 */
class HeadlessSmsSendService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == TelephonyManager.ACTION_RESPOND_VIA_MESSAGE) {
            val number = intent.data?.schemeSpecificPart
            val message = intent.getStringExtra(Intent.EXTRA_TEXT)
            if (!number.isNullOrBlank() && !message.isNullOrBlank()) {
                val payload = BizHelperUtils.loadSettingsPayload(this)
                val subId = payload?.optJSONObject("automations")?.optInt("selectedSimId", -1) ?: -1
                BizHelperUtils.sendCarrierSms(this, Uri.decode(number), message, subId)
            }
        }
        stopSelf(startId)
        return START_NOT_STICKY
    }
}
