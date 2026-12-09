import { useEffect, useContext, useRef } from "react";
import {
  AppState,
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from "react-native";
import { AppContext } from "../context/AppContext";
import { sendTheSms } from "../services/smsService";
import {
  notifyWhatsAppFollowUp,
  openWhatsAppWithText,
  sendWhatsAppCloudApi,
} from "../services/callService";

const { CallModule } = NativeModules;

export function useCallReceiverListener() {
  const {
    automations,
    contacts,
    logs,
    addLog,
    replaceTags,
    incrementQuota,
    refreshCallLogs,
  } = useContext(AppContext);

  // Keep references to latest state without triggering re-subscription
  const stateRef = useRef({
    automations,
    contacts,
    logs,
    addLog,
    replaceTags,
    incrementQuota,
    refreshCallLogs,
  });

  useEffect(() => {
    stateRef.current = {
      automations,
      contacts,
      logs,
      addLog,
      replaceTags,
      incrementQuota,
      refreshCallLogs,
    };
  }, [
    automations,
    contacts,
    logs,
    addLog,
    replaceTags,
    incrementQuota,
    refreshCallLogs,
  ]);

  useEffect(() => {
    if (Platform.OS !== "android") return;

    let subMissed: any;
    let subCompleted: any;
    let subFallback: any;
    let subCallLogUpdated: any;

    const setup = async () => {
      try {
        // 1. Safe check first without requiring an active Activity
        let hasPhoneState = false;
        let hasCallLog = false;
        try {
          hasPhoneState = await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE
          );
          hasCallLog = await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.READ_CALL_LOG
          );
        } catch {
          hasPhoneState = true;
          hasCallLog = true;
        }

        // 2. Only request if not yet granted and wrap safely against Activity state errors
        if (!hasPhoneState || !hasCallLog) {
          try {
            const permissionsToRequest = [
              PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
              PermissionsAndroid.PERMISSIONS.READ_PHONE_NUMBERS,
              PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
              PermissionsAndroid.PERMISSIONS.SEND_SMS,
            ];

            if (Number(Platform.Version) >= 33) {
              permissionsToRequest.push(
                PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
              );
            }

            const granted = await PermissionsAndroid.requestMultiple(
              permissionsToRequest
            );

            hasPhoneState =
              granted["android.permission.READ_PHONE_STATE"] ===
              PermissionsAndroid.RESULTS.GRANTED;
            hasCallLog =
              granted["android.permission.READ_CALL_LOG"] ===
              PermissionsAndroid.RESULTS.GRANTED;
          } catch (reqErr: any) {
            console.log(
              "ℹ️ Permission request skipped (activity unattached):",
              reqErr?.message
            );
          }
        }

        if (!hasPhoneState || !hasCallLog) {
          console.warn("⚠️ Phone or Call Log permissions not granted");
          return;
        }

        const eventEmitter = new NativeEventEmitter(CallModule);

        // 1. Missed Call Event
        subMissed = eventEmitter.addListener("CallMissed", async (number) => {
          console.log("📞 Event: CallMissed received for", number);
          await handleCallTrigger(number, "missed");
        });

        // 2. Completed / Answered Call Event
        subCompleted = eventEmitter.addListener("CallCompleted", async (number) => {
          console.log("📞 Event: CallCompleted received for", number);
          await handleCallTrigger(number, "completed");
        });

        // 3. Fallback event
        subFallback = eventEmitter.addListener(
          "MissedOrEndedCall",
          async (number) => {
            if (!number) {
              try {
                const details = await CallModule.getLastCallDetails();
                if (details?.number && details.type !== "OUTGOING") {
                  const type =
                    details.type === "MISSED" || details.type === "REJECTED"
                      ? "missed"
                      : "completed";
                  await handleCallTrigger(details.number, type);
                }
              } catch (e) {
                console.error("Error inspecting call details", e);
              }
            }
          }
        );

        // 4. Refresh Call Log whenever any call ends
        subCallLogUpdated = eventEmitter.addListener("CallLogUpdated", () => {
          stateRef.current.refreshCallLogs(true);
        });

        CallModule.startListening();
      } catch (err) {
        console.error("⚠️ Failed to setup call listener", err);
      }
    };

    setup();

    return () => {
      subMissed?.remove();
      subCompleted?.remove();
      subFallback?.remove();
      subCallLogUpdated?.remove();
      try {
        CallModule?.stopListening();
      } catch (e) {}
    };
  }, []);

  const isWithinWorkingHours = (start: string, end: string): boolean => {
    try {
      const now = new Date();
      const [startH, startM] = start.split(":").map(Number);
      const [endH, endM] = end.split(":").map(Number);

      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const startMinutes = startH * 60 + startM;
      const endMinutes = endH * 60 + endM;

      return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
    } catch {
      return true;
    }
  };

  const handleCallTrigger = async (
    rawNumber: string | null,
    triggerType: "missed" | "completed"
  ) => {
    const {
      automations: currentAuto,
      contacts: currentContacts,
      logs: currentLogs,
      addLog: doAddLog,
      replaceTags: doReplaceTags,
      incrementQuota: doIncrement,
    } = stateRef.current;

    // Fetch number if null
    let phone = rawNumber;
    if (!phone) {
      try {
        let details = await CallModule.getLastCallDetails();
        phone = details?.number || (await CallModule.getLastCallNumber());
        if (!phone || phone === "Unknown") {
          await new Promise<void>((resolve) => setTimeout(() => resolve(), 900));
          details = await CallModule.getLastCallDetails();
          phone = details?.number || (await CallModule.getLastCallNumber());
        }
      } catch (e) {
        console.error("Failed to query last number", e);
      }
    }

    if (!phone || phone === "Unknown") {
      console.log("⚠️ No caller phone number available. Skipping.");
      return;
    }

    const cleanPhone = phone.replace(/[^0-9+]/g, "");
    const cleanLast10 = cleanPhone.replace(/[^0-9]/g, "").slice(-10);

    // 1. Working Hours check
    if (
      currentAuto.workingHoursOnly &&
      !isWithinWorkingHours(
        currentAuto.workingHoursStart,
        currentAuto.workingHoursEnd
      )
    ) {
      console.log("⏰ Outside business operating hours. Skipping auto-reply.");
      return;
    }

    // 2. Contact lookup & Blocklist / Spam exclusions
    const contactMatch = currentContacts.find(
      (c) =>
        c.number.replace(/[^0-9+]/g, "") === cleanPhone ||
        (cleanLast10.length >= 7 &&
          cleanPhone.endsWith(c.number.replace(/[^0-9]/g, "").slice(-10)))
    );

    if (contactMatch?.blocked || contactMatch?.callBlocked) {
      console.log(`🚫 Contact ${cleanPhone} is Excluded/Blocked. Skipping.`);
      return;
    }

    const isMissed = triggerType === "missed";
    const cooldownMs = (currentAuto.antiSpamHours || 24) * 60 * 60 * 1000;
    const nowTime = Date.now();

    const isSamePhoneLog = (lNum: string) =>
      lNum.replace(/[^0-9+]/g, "") === cleanPhone ||
      (cleanLast10.length >= 7 &&
        cleanPhone.endsWith(lNum.replace(/[^0-9]/g, "").slice(-10)));

    // ── 3A. Carrier SMS Auto-Reply ───────────────────────────────────────────
    const smsEnabled = isMissed
      ? currentAuto.missedCallEnabled
      : currentAuto.callEndedEnabled;

    if (smsEnabled) {
      const smsSentRecently = currentLogs.some((l) => {
        const isSmsTrigger =
          !l.trigger ||
          l.trigger === "missed_call" ||
          l.trigger === "call_ended" ||
          l.trigger === "reject_sms";
        const logTime = l.timestamp ? new Date(l.timestamp).getTime() : l.id;
        return (
          isSmsTrigger &&
          isSamePhoneLog(l.number) &&
          l.status === "sent" &&
          nowTime - logTime < cooldownMs
        );
      });

      if (!smsSentRecently) {
        const rawTemplate = isMissed
          ? currentAuto.missedCallTemplate
          : currentAuto.callEndedTemplate;

        if (rawTemplate?.trim()) {
          const finalMessage = doReplaceTags(rawTemplate, contactMatch?.name);
          const res = await sendTheSms(
            cleanPhone,
            finalMessage,
            currentAuto.selectedSimId
          );
          const usedParts = res.parts || 1;

          await doIncrement(currentAuto.selectedSimId, res.success ? usedParts : 0);
          await doAddLog({
            number: cleanPhone,
            contactName: contactMatch?.name,
            message: finalMessage,
            status: res.success ? "sent" : "failed",
            parts: usedParts,
            trigger: isMissed ? "missed_call" : "call_ended",
          });
        }
      }
    }

    // ── 3B. WhatsApp Auto-Message (Missed Call / Call Ended) ─────────────────
    const waEnabled = isMissed
      ? Boolean(currentAuto.whatsappMissedCallEnabled)
      : Boolean(currentAuto.whatsappCallEndedEnabled);

    if (waEnabled) {
      const waSentRecently = currentLogs.some((l) => {
        const isWaTrigger =
          l.trigger === "whatsapp_missed" || l.trigger === "whatsapp_ended";
        const logTime = l.timestamp ? new Date(l.timestamp).getTime() : l.id;
        return (
          isWaTrigger &&
          isSamePhoneLog(l.number) &&
          l.status === "sent" &&
          nowTime - logTime < cooldownMs
        );
      });

      if (!waSentRecently) {
        const waTemplate = isMissed
          ? currentAuto.whatsappMissedCallTemplate
          : currentAuto.whatsappCallEndedTemplate;

        if (waTemplate?.trim()) {
          const finalWaMessage = doReplaceTags(waTemplate, contactMatch?.name);
          const countryCode = currentAuto.whatsappCountryCode || "91";
          const appPref = currentAuto.whatsappAppPreference || "auto";
          const waTrigger = isMissed ? "whatsapp_missed" : "whatsapp_ended";

          if (
            currentAuto.whatsappCloudApiEnabled &&
            currentAuto.whatsappPhoneNumberId?.trim() &&
            currentAuto.whatsappAccessToken?.trim()
          ) {
            const cloudRes = await sendWhatsAppCloudApi(
              currentAuto.whatsappPhoneNumberId,
              currentAuto.whatsappAccessToken,
              cleanPhone,
              finalWaMessage,
              countryCode
            );
            if (cloudRes.success) {
              await doAddLog({
                number: cleanPhone,
                contactName: contactMatch?.name,
                message: finalWaMessage,
                status: "sent",
                parts: 1,
                trigger: waTrigger,
              });
              return;
            }
          }

          // Fallback or standard WhatsApp mode: auto-open if foreground & enabled, else post 1-tap notification
          let openedDirect = false;
          if (currentAuto.whatsappAutoOpen && AppState.currentState === "active") {
            openedDirect = await openWhatsAppWithText(
              cleanPhone,
              finalWaMessage,
              appPref,
              countryCode
            );
          }

          if (!openedDirect) {
            await notifyWhatsAppFollowUp(
              cleanPhone,
              contactMatch?.name,
              finalWaMessage,
              isMissed,
              appPref,
              countryCode
            );
          }

          await doAddLog({
            number: cleanPhone,
            contactName: contactMatch?.name,
            message: openedDirect ? finalWaMessage : `[WhatsApp Prompt] ${finalWaMessage}`,
            status: "sent",
            parts: 1,
            trigger: waTrigger,
          });
        }
      }
    }
  };
}
