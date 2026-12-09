package com.msg

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.util.Log

/**
 * Invoked by AlarmManager when a Flushing SMS's 5-minute lifetime expires.
 */
class FlushSmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        if (context == null) return
        val pendingResult = goAsync()
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val wl = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BizSMS:FlushSmsWakeLock")
        try {
            wl?.acquire(10000L)
        } catch (_: Exception) {}

        Thread {
            try {
                val (deleted, remaining) = SmsInboxHelper.sweepExpiredFlushingSms(context, ignoreAge = false)
                Log.d("🧹 FlushSmsReceiver", "Swept $deleted expired SMS; $remaining still pending")
            } catch (e: Exception) {
                Log.e("🧹 FlushSmsReceiver", "Flush sweep failed", e)
            } finally {
                try {
                    if (wl != null && wl.isHeld) wl.release()
                } catch (_: Exception) {}
                try {
                    pendingResult.finish()
                } catch (_: Exception) {}
            }
        }.start()
    }

    companion object {
        const val ACTION_SWEEP_FLUSH = "com.msg.ACTION_SWEEP_FLUSH_SMS"
    }
}
