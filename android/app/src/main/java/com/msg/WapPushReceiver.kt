package com.msg

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Required receiver for Android ROLE_SMS (Default SMS App) eligibility.
 */
class WapPushReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        // Minimal compliant stub for WAP_PUSH_DELIVER intent filter
    }
}
