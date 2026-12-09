package com.msg

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.telecom.Call
import android.telecom.CallAudioState
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.GridLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import java.util.Locale

/**
 * Full-screen & lock-screen In-Call UI shown when BizSMS is the Default Phone App.
 * Handles incoming Answer/Decline, outgoing dialing, live call timer, Mute, Speaker/BT, Hold,
 * in-call DTMF keypad, and automatic ear-proximity screen dimming.
 */
class InCallActivity : AppCompatActivity() {

    private lateinit var avatarCircleText: TextView
    private lateinit var callerNameText: TextView
    private lateinit var callerNumberText: TextView
    private lateinit var callerTagBadge: TextView
    private lateinit var callStatusText: TextView
    private lateinit var dtmfTypedText: TextView

    private lateinit var ringingActionsContainer: LinearLayout
    private lateinit var rejectSmsContainer: LinearLayout
    private lateinit var activeControlsContainer: LinearLayout
    private lateinit var controlGridCard: LinearLayout
    private lateinit var dtmfOverlayCard: LinearLayout

    private lateinit var muteTile: LinearLayout
    private lateinit var muteLabel: TextView
    private lateinit var speakerTile: LinearLayout
    private lateinit var speakerLabel: TextView
    private lateinit var holdTile: LinearLayout
    private lateinit var holdLabel: TextView

    private var keypadVisible = false
    private var dtmfBuffer = StringBuilder()
    private var isDarkTheme = true

    private val handler = Handler(Looper.getMainLooper())
    private var proximityWakeLock: PowerManager.WakeLock? = null

    private val timerRunnable = object : Runnable {
        override fun run() {
            val call = BizInCallService.currentCall
            val state = if (call != null) BizInCallService.getCallStateCompat(call) else Call.STATE_DISCONNECTED
            if (state == Call.STATE_ACTIVE && call != null) {
                val connectTime = call.details?.connectTimeMillis ?: 0L
                if (connectTime > 0L) {
                    val elapsedSec = ((System.currentTimeMillis() - connectTime) / 1000L).coerceAtLeast(0L)
                    val hrs = elapsedSec / 3600
                    val mins = (elapsedSec % 3600) / 60
                    val secs = elapsedSec % 60
                    callStatusText.text = if (hrs > 0) {
                        String.format(Locale.US, "%d:%02d:%02d", hrs, mins, secs)
                    } else {
                        String.format(Locale.US, "%02d:%02d", mins, secs)
                    }
                } else {
                    callStatusText.text = "Connected"
                }
                handler.postDelayed(this, 1000L)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        configureLockScreenFlags()
        buildUi()
        initProximitySensor()

        BizInCallService.onStateChangedListener = { call, state, audioState ->
            runOnUiThread {
                updateUi(call, state, audioState)
            }
        }

        val currentCall = BizInCallService.currentCall
        if (currentCall == null) {
            finishAndRemoveTaskCompat()
            return
        }
        updateUi(
            currentCall,
            BizInCallService.getCallStateCompat(currentCall),
            BizInCallService.activeInstance?.callAudioState
        )
    }

    override fun onDestroy() {
        super.onDestroy()
        handler.removeCallbacksAndMessages(null)
        releaseProximityLock()
        BizInCallService.onStateChangedListener = null
    }

    @Suppress("DEPRECATION")
    private fun configureLockScreenFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        window.addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        )
    }

    private fun initProximitySensor() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP &&
                pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)
            ) {
                proximityWakeLock = pm.newWakeLock(
                    PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK,
                    "BizSMS:InCallProximity"
                )
            }
        } catch (_: Exception) {}
    }

    @SuppressLint("WakelockTimeout")
    private fun updateProximityLock(state: Int, audioState: CallAudioState?) {
        val wl = proximityWakeLock ?: return
        val isSpeaker = audioState?.route == CallAudioState.ROUTE_SPEAKER
        val shouldAcquire =
            !isSpeaker &&
                (state == Call.STATE_ACTIVE ||
                    state == Call.STATE_DIALING ||
                    state == Call.STATE_CONNECTING)

        try {
            if (shouldAcquire && !wl.isHeld) {
                wl.acquire()
            } else if (!shouldAcquire && wl.isHeld) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    wl.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY)
                } else {
                    wl.release()
                }
            }
        } catch (_: Exception) {}
    }

    private fun releaseProximityLock() {
        try {
            proximityWakeLock?.let { wl ->
                if (wl.isHeld) wl.release()
            }
        } catch (_: Exception) {}
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()

    private fun makeRoundedBg(colorHex: Int, radiusDp: Int, strokeColor: Int = 0, strokeDp: Int = 0): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(radiusDp).toFloat()
            setColor(colorHex)
            if (strokeColor != 0 && strokeDp > 0) {
                setStroke(dp(strokeDp), strokeColor)
            }
        }
    }

    private fun makeCircleBg(colorHex: Int, strokeColor: Int = 0, strokeDp: Int = 0): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(colorHex)
            if (strokeColor != 0 && strokeDp > 0) {
                setStroke(dp(strokeDp), strokeColor)
            }
        }
    }

    private fun isSystemDarkMode(): Boolean {
        val nightFlags = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return nightFlags == Configuration.UI_MODE_NIGHT_YES
    }

    private fun buildUi() {
        isDarkTheme = isSystemDarkMode()
        val bgColor = Color.parseColor(if (isDarkTheme) "#141211" else "#F6F7FA")
        val cardColor = Color.parseColor(if (isDarkTheme) "#211E1D" else "#FFFFFF")
        val cardBorder = Color.parseColor(if (isDarkTheme) "#2E2927" else "#E2E8F0")
        val keyBg = Color.parseColor(if (isDarkTheme) "#1B1918" else "#E8EDF5")
        val primaryText = Color.parseColor(if (isDarkTheme) "#F2ECE9" else "#0F172A")
        val mutedText = Color.parseColor(if (isDarkTheme) "#9C918C" else "#64748B")
        val pillBg = Color.parseColor(if (isDarkTheme) "#533D3B" else "#D3E3FD")
        val pillText = Color.parseColor(if (isDarkTheme) "#F5E4E1" else "#041E49")

        window.statusBarColor = bgColor
        window.navigationBarColor = bgColor

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(bgColor)
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(42), dp(24), dp(34))
        }

        // Top Brand & State Pill
        val topBadge = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            background = makeRoundedBg(pillBg, 20, cardBorder, 1)
            setPadding(dp(14), dp(6), dp(14), dp(6))
        }
        val brandLabel = TextView(this).apply {
            text = "BizSMS Phone"
            setTextColor(pillText)
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
        }
        topBadge.addView(brandLabel)
        root.addView(topBadge, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(28) })

        // Caller Avatar Circle
        avatarCircleText = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            textSize = 36f
            setTypeface(null, Typeface.BOLD)
            background = makeCircleBg(Color.parseColor("#15803D"))
        }
        root.addView(avatarCircleText, LinearLayout.LayoutParams(dp(96), dp(96)).apply {
            bottomMargin = dp(18)
        })

        // Caller Name
        callerNameText = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextColor(primaryText)
            textSize = 27f
            setTypeface(null, Typeface.BOLD)
            maxLines = 2
        }
        root.addView(callerNameText, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))

        // Caller Phone Number
        callerNumberText = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextColor(mutedText)
            textSize = 15f
        }
        root.addView(callerNumberText, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(4) })

        // VIP / Spam badge when caller matches contacts metadata
        callerTagBadge = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextColor(pillText)
            textSize = 11.5f
            setTypeface(null, Typeface.BOLD)
            background = makeRoundedBg(pillBg, 14)
            setPadding(dp(12), dp(4), dp(12), dp(4))
            visibility = View.GONE
        }
        root.addView(callerTagBadge, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(8) })

        // Call Status / Live Timer
        callStatusText = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor(if (isDarkTheme) "#6DD58C" else "#16A34A"))
            textSize = 16f
            setTypeface(null, Typeface.BOLD)
        }
        root.addView(callStatusText, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(10) })

        // Spacer pushing controls toward lower comfortable thumb zone
        root.addView(View(this), LinearLayout.LayoutParams(1, 0, 1f))

        // In-Call DTMF Keypad Card (hidden by default)
        dtmfOverlayCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            background = makeRoundedBg(cardColor, 22, cardBorder, 1)
            setPadding(dp(16), dp(14), dp(16), dp(14))
            visibility = View.GONE
        }
        dtmfTypedText = TextView(this).apply {
            setTextColor(primaryText)
            textSize = 22f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
            hint = "Keypad"
            setHintTextColor(mutedText)
        }
        dtmfOverlayCard.addView(dtmfTypedText, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(10) })

        val dtmfGrid = GridLayout(this).apply {
            columnCount = 3
            rowCount = 4
        }
        val dtmfKeys = listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#")
        for (k in dtmfKeys) {
            val keyBtn = TextView(this).apply {
                text = k
                gravity = Gravity.CENTER
                setTextColor(primaryText)
                textSize = 21f
                setTypeface(null, Typeface.BOLD)
                background = makeRoundedBg(keyBg, 24)
                setOnClickListener {
                    BizInCallService.playDtmf(k[0])
                    dtmfBuffer.append(k)
                    dtmfTypedText.text = dtmfBuffer.toString()
                }
            }
            val lp = GridLayout.LayoutParams().apply {
                width = dp(68)
                height = dp(50)
                setMargins(dp(8), dp(5), dp(8), dp(5))
            }
            dtmfGrid.addView(keyBtn, lp)
        }
        dtmfOverlayCard.addView(dtmfGrid)

        val hidePadBtn = TextView(this).apply {
            text = "Hide Keypad"
            setTextColor(Color.parseColor(if (isDarkTheme) "#93C5FD" else "#2563EB"))
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            setPadding(dp(16), dp(10), dp(16), dp(4))
            setOnClickListener {
                keypadVisible = false
                toggleDtmfView()
            }
        }
        dtmfOverlayCard.addView(hidePadBtn)
        root.addView(dtmfOverlayCard, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(20) })

        // Active Controls Panel (Mute, Keypad, Speaker, Hold)
        controlGridCard = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            background = makeRoundedBg(cardColor, 24, cardBorder, 1)
            setPadding(dp(10), dp(14), dp(10), dp(14))
        }

        val (mTile, mLbl) = buildControlTile("Mute", android.R.drawable.ic_lock_silent_mode) {
            BizInCallService.toggleMute()
        }
        muteTile = mTile
        muteLabel = mLbl

        val (kTile, _) = buildControlTile("Keypad", android.R.drawable.ic_dialog_dialer) {
            keypadVisible = !keypadVisible
            toggleDtmfView()
        }

        val (sTile, sLbl) = buildControlTile("Speaker", android.R.drawable.ic_btn_speak_now) {
            BizInCallService.toggleSpeaker()
        }
        speakerTile = sTile
        speakerLabel = sLbl

        val (hTile, hLbl) = buildControlTile("Hold", android.R.drawable.ic_media_pause) {
            BizInCallService.toggleHold()
        }
        holdTile = hTile
        holdLabel = hLbl

        controlGridCard.addView(muteTile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        controlGridCard.addView(kTile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        controlGridCard.addView(speakerTile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        controlGridCard.addView(holdTile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

        // Active Controls Container (Control Card + End Call)
        activeControlsContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            visibility = View.GONE
        }
        activeControlsContainer.addView(controlGridCard, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(28) })

        val endCallBtn = buildCircleActionButton(
            label = "End Call",
            bgColor = Color.parseColor("#EF4444"),
            iconRes = android.R.drawable.ic_menu_close_clear_cancel
        ) {
            BizInCallService.rejectOrHangupCurrentCall()
        }
        activeControlsContainer.addView(endCallBtn)
        root.addView(activeControlsContainer, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))

        // Quick "Reject with SMS" chips shown during incoming ringing calls
        rejectSmsContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            background = makeRoundedBg(cardColor, 20, cardBorder, 1)
            setPadding(dp(14), dp(12), dp(14), dp(12))
            visibility = View.GONE
        }
        val rejectSmsTitle = TextView(this).apply {
            text = "Reject with Quick SMS"
            setTextColor(mutedText)
            textSize = 11.5f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
        }
        rejectSmsContainer.addView(rejectSmsTitle, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(8) })

        val quickReplies = listOf(
            "In a meeting, I'll call you back.",
            "Busy right now, text you soon.",
            "Driving, I'll call you shortly.",
            "Can't talk right now. What's up?"
        )
        for (reply in quickReplies) {
            val chip = TextView(this).apply {
                text = reply
                setTextColor(primaryText)
                textSize = 13f
                setTypeface(null, Typeface.BOLD)
                gravity = Gravity.CENTER
                background = makeRoundedBg(keyBg, 14, cardBorder, 1)
                setPadding(dp(12), dp(9), dp(12), dp(9))
                setOnClickListener {
                    callStatusText.text = "Sending SMS & Declining..."
                    BizInCallService.rejectWithSms(this@InCallActivity, reply)
                }
            }
            rejectSmsContainer.addView(chip, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(6) })
        }
        root.addView(rejectSmsContainer, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(20) })

        // Ringing Actions Container (Decline + Answer)
        ringingActionsContainer = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            visibility = View.GONE
        }
        val declineBtn = buildCircleActionButton(
            label = "Decline",
            bgColor = Color.parseColor("#EF4444"),
            iconRes = android.R.drawable.ic_menu_close_clear_cancel
        ) {
            BizInCallService.rejectOrHangupCurrentCall()
        }
        val answerBtn = buildCircleActionButton(
            label = "Answer",
            bgColor = Color.parseColor("#10B981"),
            iconRes = android.R.drawable.sym_action_call
        ) {
            BizInCallService.answerCurrentCall()
        }

        ringingActionsContainer.addView(declineBtn, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { marginEnd = dp(56) })
        ringingActionsContainer.addView(answerBtn)

        root.addView(ringingActionsContainer, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))

        setContentView(root)
    }

    private fun buildControlTile(
        title: String,
        iconRes: Int,
        onClick: () -> Unit
    ): Pair<LinearLayout, TextView> {
        val tileTint = Color.parseColor(if (isDarkTheme) "#F2ECE9" else "#0F172A")
        val tile = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(4), dp(8), dp(4), dp(8))
            background = makeRoundedBg(Color.TRANSPARENT, 16)
            setOnClickListener { onClick() }
        }
        val icon = ImageView(this).apply {
            setImageResource(iconRes)
            setColorFilter(tileTint)
        }
        val label = TextView(this).apply {
            text = title
            setTextColor(tileTint)
            textSize = 11.5f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
        }
        tile.addView(icon, LinearLayout.LayoutParams(dp(24), dp(24)).apply { bottomMargin = dp(6) })
        tile.addView(label)
        return Pair(tile, label)
    }

    private fun buildCircleActionButton(
        label: String,
        bgColor: Int,
        iconRes: Int,
        onClick: () -> Unit
    ): LinearLayout {
        val wrap = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
        }
        val circle = FrameLayout(this).apply {
            background = makeCircleBg(bgColor)
            setOnClickListener { onClick() }
        }
        val icon = ImageView(this).apply {
            setImageResource(iconRes)
            setColorFilter(Color.WHITE)
        }
        circle.addView(icon, FrameLayout.LayoutParams(dp(30), dp(30), Gravity.CENTER))

        val txt = TextView(this).apply {
            text = label
            setTextColor(Color.parseColor(if (isDarkTheme) "#E2E8F0" else "#1E293B"))
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
        }

        wrap.addView(circle, LinearLayout.LayoutParams(dp(68), dp(68)).apply { bottomMargin = dp(8) })
        wrap.addView(txt)
        return wrap
    }

    private fun toggleDtmfView() {
        dtmfOverlayCard.visibility = if (keypadVisible) View.VISIBLE else View.GONE
        controlGridCard.visibility = if (keypadVisible) View.GONE else View.VISIBLE
    }

    private fun updateUi(call: Call?, state: Int, audioState: CallAudioState?) {
        handler.removeCallbacks(timerRunnable)
        updateProximityLock(state, audioState)

        if (call != null) {
            val resolvedName = BizInCallService.resolveCallerDisplayName(this, call)
            val rawNum = BizInCallService.extractNumber(call)
            callerNameText.text = resolvedName
            callerNumberText.text = if (resolvedName != rawNum && rawNum.isNotBlank()) rawNum else ""
            callerNumberText.visibility = if (callerNumberText.text.isNotEmpty()) View.VISIBLE else View.GONE
            avatarCircleText.text = resolvedName.firstOrNull()?.uppercaseChar()?.toString() ?: "#"

            val payload = BizHelperUtils.loadSettingsPayload(this)
            val isVip = BizHelperUtils.matchesPhoneArray(rawNum, payload?.optJSONArray("blockedNumbers"))
            val isSpam = BizHelperUtils.matchesPhoneArray(rawNum, payload?.optJSONArray("spamNumbers"))
            if (isSpam) {
                callerTagBadge.text = "Marked Spam / Blocked"
                callerTagBadge.setTextColor(Color.WHITE)
                callerTagBadge.background = makeRoundedBg(Color.parseColor("#DC2626"), 14)
                callerTagBadge.visibility = View.VISIBLE
            } else if (isVip) {
                callerTagBadge.text = "VIP • Auto-SMS Excluded"
                callerTagBadge.visibility = View.VISIBLE
            } else {
                callerTagBadge.visibility = View.GONE
            }
        }

        when (state) {
            Call.STATE_RINGING -> {
                callStatusText.text = "Incoming Call..."
                callStatusText.setTextColor(Color.parseColor("#34D399"))
                rejectSmsContainer.visibility = View.VISIBLE
                ringingActionsContainer.visibility = View.VISIBLE
                activeControlsContainer.visibility = View.GONE
                dtmfOverlayCard.visibility = View.GONE
                keypadVisible = false
            }
            Call.STATE_DIALING, Call.STATE_CONNECTING -> {
                callStatusText.text = "Dialing..."
                callStatusText.setTextColor(Color.parseColor("#60A5FA"))
                rejectSmsContainer.visibility = View.GONE
                ringingActionsContainer.visibility = View.GONE
                activeControlsContainer.visibility = View.VISIBLE
                toggleDtmfView()
            }
            Call.STATE_ACTIVE -> {
                callStatusText.setTextColor(Color.parseColor("#60A5FA"))
                rejectSmsContainer.visibility = View.GONE
                ringingActionsContainer.visibility = View.GONE
                activeControlsContainer.visibility = View.VISIBLE
                toggleDtmfView()
                handler.post(timerRunnable)
            }
            Call.STATE_HOLDING -> {
                callStatusText.text = "Call on Hold"
                callStatusText.setTextColor(Color.parseColor("#FBBF24"))
                rejectSmsContainer.visibility = View.GONE
                ringingActionsContainer.visibility = View.GONE
                activeControlsContainer.visibility = View.VISIBLE
                toggleDtmfView()
            }
            Call.STATE_DISCONNECTED, Call.STATE_DISCONNECTING -> {
                callStatusText.text = "Call Ended"
                callStatusText.setTextColor(Color.parseColor("#F87171"))
                rejectSmsContainer.visibility = View.GONE
                ringingActionsContainer.visibility = View.GONE
                activeControlsContainer.visibility = View.GONE
                dtmfOverlayCard.visibility = View.GONE
                releaseProximityLock()
                handler.postDelayed({ finishAndRemoveTaskCompat() }, 650L)
            }
            else -> {
                callStatusText.text = "Connecting..."
                rejectSmsContainer.visibility = View.GONE
                ringingActionsContainer.visibility = View.GONE
                activeControlsContainer.visibility = View.VISIBLE
            }
        }

        val normalLblColor = Color.parseColor(if (isDarkTheme) "#F2ECE9" else "#0F172A")

        // Update control tile states
        val isMuted = audioState?.isMuted ?: false
        muteTile.background = makeRoundedBg(
            if (isMuted) Color.parseColor("#2563EB") else Color.TRANSPARENT,
            16
        )
        muteLabel.text = if (isMuted) "Unmute" else "Mute"
        muteLabel.setTextColor(if (isMuted) Color.WHITE else normalLblColor)

        val route = audioState?.route ?: CallAudioState.ROUTE_EARPIECE
        val isSpeaker = route == CallAudioState.ROUTE_SPEAKER
        speakerTile.background = makeRoundedBg(
            if (isSpeaker) Color.parseColor("#2563EB") else Color.TRANSPARENT,
            16
        )
        speakerLabel.text = when (route) {
            CallAudioState.ROUTE_SPEAKER -> "Speaker On"
            CallAudioState.ROUTE_BLUETOOTH -> "Bluetooth"
            else -> "Speaker"
        }
        speakerLabel.setTextColor(if (isSpeaker) Color.WHITE else normalLblColor)

        val isHolding = state == Call.STATE_HOLDING
        holdTile.background = makeRoundedBg(
            if (isHolding) Color.parseColor("#D97706") else Color.TRANSPARENT,
            16
        )
        holdLabel.text = if (isHolding) "Resume" else "Hold"
        holdLabel.setTextColor(if (isHolding) Color.WHITE else normalLblColor)
    }

    private fun finishAndRemoveTaskCompat() {
        if (isFinishing) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            finishAndRemoveTask()
        } else {
            finish()
        }
    }
}
