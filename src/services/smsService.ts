import { NativeModules, PermissionsAndroid, Platform } from "react-native";

const { SmsModule } = NativeModules;

export type SimCardInfo = {
  subscriptionId: number;
  simSlotIndex: number; // 0 for SIM 1, 1 for SIM 2
  carrierName: string;
  displayName: string;
  countryIso: string;
  phoneNumber?: string;
};

export type SendSmsResult = {
  success: boolean;
  message?: string;
  parts?: number;
};

export type SystemSmsCountResult = {
  totalToday: number;
  bySubId: Record<string, number>;
  bySlot: Record<string, number>; // "0" -> SIM 1 count, "1" -> SIM 2 count
};

export type SmsLengthInfo = {
  charCount: number;
  parts: number;
  isUnicode: boolean;
  limitPerPart: number;
  nextPartAt: number;
};

/**
 * Calculates exact GSM (160/153) and Unicode (70/67) SMS parts.
 * Crucial so business owners know how many carrier SMS are deducted by Jio/Airtel.
 */
export function calculateSmsParts(text: string): SmsLengthInfo {
  if (!text || text.length === 0) {
    return { charCount: 0, parts: 0, isUnicode: false, limitPerPart: 160, nextPartAt: 160 };
  }

  // Detect Unicode (Hindi, regional languages, or emojis)
  // GSM 03.38 basic character set check
  const gsmRegex = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;
  const isUnicode = !gsmRegex.test(text);
  const charCount = text.length;

  if (isUnicode) {
    if (charCount <= 70) {
      return { charCount, parts: 1, isUnicode: true, limitPerPart: 70, nextPartAt: 70 };
    }
    const parts = Math.ceil(charCount / 67);
    return { charCount, parts, isUnicode: true, limitPerPart: 67, nextPartAt: parts * 67 };
  } else {
    if (charCount <= 160) {
      return { charCount, parts: 1, isUnicode: false, limitPerPart: 160, nextPartAt: 160 };
    }
    const parts = Math.ceil(charCount / 153);
    return { charCount, parts, isUnicode: false, limitPerPart: 153, nextPartAt: parts * 153 };
  }
}

export type CarrierQuickInfo = {
  operator: string;
  ussdOrDialCode: string;
  appName: string;
  appPackage: string;
  description: string;
};

export function getCarrierBalanceInfo(operatorName: string): CarrierQuickInfo {
  const norm = (operatorName || "").toLowerCase();
  if (norm.includes("jio")) {
    return {
      operator: "Jio",
      ussdOrDialCode: "1299", // Dial 1299 gives instant free SMS balance alert from Jio
      appName: "MyJio",
      appPackage: "com.jio.myjio",
      description: "Dial 1299 (toll-free) to receive an official SMS from Jio with your exact remaining balance.",
    };
  }
  if (norm.includes("airtel")) {
    return {
      operator: "Airtel",
      ussdOrDialCode: "*121#",
      appName: "Airtel Thanks",
      appPackage: "com.myairtelapp",
      description: "Dial *121# or open Airtel Thanks app to verify your daily SMS balance.",
    };
  }
  if (norm.includes("vi") || norm.includes("vodafone") || norm.includes("idea")) {
    return {
      operator: "Vi",
      ussdOrDialCode: "*199#",
      appName: "Vi App",
      appPackage: "com.mventus.selfcare.activity",
      description: "Dial *199# to check remaining daily SMS allowance.",
    };
  }
  if (norm.includes("bsnl")) {
    return {
      operator: "BSNL",
      ussdOrDialCode: "*123#",
      appName: "BSNL Selfcare",
      appPackage: "com.digital.bsnlapp",
      description: "Dial *123# to check your main SMS account balance.",
    };
  }
  return {
    operator: operatorName || "Carrier",
    ussdOrDialCode: "*121#",
    appName: "Carrier App",
    appPackage: "",
    description: "Check your operator app or dial carrier USSD code to check remaining balance.",
  };
}

/**
 * Validates that a string is a legitimate 10+ digit mobile number
 * and not a dummy, emulator (1555521...), or corrupted carrier routing code.
 */
export function isValidPhoneNumber(num?: string | null): boolean {
  if (!num) return false;
  const digits = num.replace(/\D/g, "");
  if (digits.length < 10) return false;
  if (/^(\d)\1+$/.test(digits)) return false; // all same digits like 0000000000
  if (digits.startsWith("1555521") || digits.startsWith("0000") || digits.startsWith("12345")) return false;
  return true;
}

export const DEFAULT_FALLBACK_SIMS: SimCardInfo[] = [
  {
    subscriptionId: 0,
    simSlotIndex: 0,
    carrierName: "Jio (SIM 1)",
    displayName: "SIM 1",
    countryIso: "in",
    phoneNumber: "",
  },
  {
    subscriptionId: 1,
    simSlotIndex: 1,
    carrierName: "Airtel (SIM 2)",
    displayName: "SIM 2",
    countryIso: "in",
    phoneNumber: "",
  },
];

/**
 * Fetch all active physical/eSIM SIM cards present on the device.
 */
export async function getActiveSimCards(): Promise<SimCardInfo[]> {
  if (Platform.OS !== "android") return DEFAULT_FALLBACK_SIMS;

  try {
    try {
      const hasPhoneState = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE
      );
      if (!hasPhoneState) {
        await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
          PermissionsAndroid.PERMISSIONS.READ_PHONE_NUMBERS,
        ]);
      }
    } catch (permErr) {
      // Activity may not be attached if running in background
    }

    if (SmsModule && SmsModule.getSimCards) {
      const sims: SimCardInfo[] = await SmsModule.getSimCards();
      if (sims && sims.length > 0) {
        return sims;
      }
    }
  } catch (error) {
    console.warn("Could not query active SIM cards, using fallback slots:", error);
  }
  return DEFAULT_FALLBACK_SIMS;
}

/**
 * Sync messages sent manually from the phone's default SMS app (Google Messages / Samsung Messages)
 * to ensure BizSMS accurately counts all daily SIM SMS usage!
 */
export async function getSystemSentSmsCountToday(): Promise<SystemSmsCountResult> {
  if (Platform.OS !== "android") return { totalToday: 0, bySubId: {}, bySlot: {} };

  try {
    let hasSmsPerm = false;
    try {
      hasSmsPerm = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.READ_SMS
      );
      if (!hasSmsPerm) {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.READ_SMS,
          {
            title: "SMS Sync Permission",
            message: "BizSMS detects sent messages so message delivery records and status are logged accurately.",
            buttonPositive: "Allow",
          }
        );
        hasSmsPerm = granted === PermissionsAndroid.RESULTS.GRANTED;
      }
    } catch (permErr) {
      hasSmsPerm = true;
    }

    if (SmsModule && SmsModule.getSystemSentSmsCountToday) {
      const res = await SmsModule.getSystemSentSmsCountToday();
      return {
        totalToday: res?.totalToday || 0,
        bySubId: res?.bySubId || {},
        bySlot: res?.bySlot || {},
      };
    }
  } catch (error) {
    console.warn("Could not query system sent SMS:", error);
  }
  return { totalToday: 0, bySubId: {}, bySlot: {} };
}

/**
 * Send carrier SMS via selected SIM or default SIM. Supports multi-part message.
 */
export async function sendTheSms(
  number: string,
  message: string,
  subscriptionId: number = -1
): Promise<SendSmsResult> {
  if (Platform.OS !== "android") {
    return { success: false, message: "Only supported on Android" };
  }

  try {
    // 1. Safe background-tolerant permission check (PermissionsAndroid.check does NOT require an Activity)
    let hasPermission = false;
    try {
      hasPermission = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.SEND_SMS
      );
    } catch (checkErr) {
      // If check fails (e.g. Activity bridge issue), assume true and let native ContextCompat verify
      hasPermission = true;
    }

    if (!hasPermission) {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.SEND_SMS,
          {
            title: "SMS Permission",
            message:
              "BizSMS needs permission to send automated text messages using your SIM cellular route.",
            buttonPositive: "Allow",
          }
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          return { success: false, message: "SEND_SMS permission denied" };
        }
      } catch (permErr: any) {
        // If app is not attached to an Activity (e.g. background call receiver, phone ringing, or screen off),
        // do not crash! Proceed directly to native dispatch where ContextCompat handles the check.
        console.log(
          "ℹ️ Permissions request skipped (running in background or during call):",
          permErr?.message
        );
      }
    }

    if (!SmsModule || (!SmsModule.sendSms && !SmsModule.sendSmsWithSim)) {
      return { success: false, message: "SmsModule not available" };
    }

    const cleanNumber = number.replace(/\s+/g, "").trim();
    let result: any = null;

    // 1. If native module has dedicated sendSmsWithSim(phoneNumber, message, subId)
    if (
      typeof SmsModule.sendSmsWithSim === "function" &&
      typeof subscriptionId === "number" &&
      subscriptionId >= 0
    ) {
      try {
        result = await SmsModule.sendSmsWithSim(cleanNumber, message, subscriptionId);
      } catch (err: any) {
        console.warn("sendSmsWithSim error, attempting fallback:", err?.message);
      }
    }

    // 2. Adaptive sendSms invocation (gracefully handles 2 arguments vs 3 arguments without crashing)
    if (!result && typeof SmsModule.sendSms === "function") {
      try {
        // If subscriptionId is provided, try 3 arguments first
        if (typeof subscriptionId === "number" && subscriptionId >= 0) {
          result = await SmsModule.sendSms(cleanNumber, message, subscriptionId);
        } else {
          result = await SmsModule.sendSms(cleanNumber, message);
        }
      } catch (callErr: any) {
        const errMsg = (callErr?.message || "").toLowerCase();
        // If native binary was compiled expecting 2 arguments: call with (cleanNumber, message)
        if (
          errMsg.includes("expected 2") ||
          (errMsg.includes("3") && errMsg.includes("2")) ||
          errMsg.includes("argument")
        ) {
          result = await SmsModule.sendSms(cleanNumber, message);
        } else if (
          errMsg.includes("expected 3") ||
          (errMsg.includes("2") && errMsg.includes("3"))
        ) {
          // If native binary was compiled expecting 3 arguments: call with (cleanNumber, message, subId)
          result = await SmsModule.sendSms(
            cleanNumber,
            message,
            subscriptionId >= 0 ? subscriptionId : -1
          );
        } else {
          throw callErr;
        }
      }
    }
    return {
      success: true,
      message: result?.message || `Sent to ${cleanNumber}`,
      parts: result?.parts || 1,
    };
  } catch (error: any) {
    console.error("SMS Dispatch Error:", error);
    return {
      success: false,
      message: error?.message || "Failed to dispatch SMS",
    };
  }
}

// ── SMS Inbox, Rule Matching (Important / Flushing), Bulk Delete ─────────────

export type InboxSmsItem = {
  id: string;
  threadId: string;
  address: string;
  contactName?: string;
  body: string;
  date: number;
  type: "inbox" | "sent" | "draft" | "outbox" | "failed" | "other";
  read: boolean;
  subId: number;
  simSlotIndex?: number;
};

export type SmsRule = {
  id: string;
  pattern: string;
  label: string;
  matchType: "extension" | "exact";
  createdAt: number;
};

export type PendingFlushItem = {
  smsId: string;
  address: string;
  preview: string;
  date: number;
  expiresAt: number;
};

/**
 * Extracts operator/company extension from carrier DLT headers (e.g. "JM-JIOINF" -> "JIOINF", "AX-HDFCBK-S" -> "HDFCBK").
 */
export function extractSenderExtension(address: string): string {
  const trimmed = (address || "").trim().toUpperCase();
  if (!trimmed) return "";
  let work = trimmed;
  const prefixMatch = work.match(/^[A-Z0-9]{2}[-_](.+)$/);
  if (prefixMatch && prefixMatch[1]) {
    work = prefixMatch[1];
  }
  const suffixMatch = work.match(/^(.+?)[-_][SPTG]$/);
  if (suffixMatch && suffixMatch[1]) {
    work = suffixMatch[1];
  }
  return work;
}

export function matchesSmsRule(address: string, rule: SmsRule): boolean {
  const pattern = (rule.pattern || "").trim();
  if (!pattern || !address) return false;

  const upperAddr = address.trim().toUpperCase();
  const upperPattern = pattern.toUpperCase();
  const candDigits = address.replace(/[^0-9]/g, "");
  const patDigits = pattern.replace(/[^0-9]/g, "");

  if (rule.matchType === "exact") {
    if (candDigits.length >= 7 && patDigits.length >= 7) {
      return candDigits.slice(-10) === patDigits.slice(-10) || candDigits === patDigits;
    }
    return upperAddr === upperPattern;
  }

  if (
    patDigits.length >= 7 &&
    candDigits.length >= 7 &&
    (candDigits.slice(-10) === patDigits.slice(-10) || candDigits.includes(patDigits))
  ) {
    return true;
  }

  const addrExt = extractSenderExtension(upperAddr);
  const patExt = extractSenderExtension(upperPattern);

  return (
    upperAddr.includes(upperPattern) ||
    (Boolean(addrExt) &&
      Boolean(patExt) &&
      (addrExt.includes(patExt) || patExt.includes(addrExt)))
  );
}

export function matchesAnySmsRule(address: string, rules: SmsRule[]): SmsRule | undefined {
  for (const r of rules) {
    if (matchesSmsRule(address, r)) return r;
  }
  return undefined;
}

export async function isDefaultSmsApp(): Promise<boolean> {
  if (Platform.OS !== "android" || !SmsModule?.isDefaultSmsApp) return false;
  try {
    return Boolean(await SmsModule.isDefaultSmsApp());
  } catch {
    return false;
  }
}

export async function requestDefaultSmsApp(): Promise<boolean> {
  if (Platform.OS !== "android" || !SmsModule?.requestDefaultSmsApp) return false;
  try {
    return Boolean(await SmsModule.requestDefaultSmsApp());
  } catch (e) {
    console.warn("requestDefaultSmsApp error:", e);
    return false;
  }
}

export async function fetchDeviceSmsInbox(
  limit: number = 400,
  offset: number = 0
): Promise<{ granted: boolean; items: InboxSmsItem[] }> {
  if (Platform.OS !== "android" || !SmsModule?.getSmsInbox) {
    return { granted: false, items: [] };
  }
  try {
    let hasSms = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS);
    if (!hasSms) {
      const req = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS);
      hasSms = req === PermissionsAndroid.RESULTS.GRANTED;
    }
    if (!hasSms) return { granted: false, items: [] };

    const items: InboxSmsItem[] = await SmsModule.getSmsInbox(limit, offset);
    return { granted: true, items: Array.isArray(items) ? items : [] };
  } catch (err: any) {
    if (err?.code === "PERMISSION_DENIED") return { granted: false, items: [] };
    console.warn("fetchDeviceSmsInbox error:", err);
    return { granted: true, items: [] };
  }
}

export async function markSmsThreadRead(threadId: string): Promise<boolean> {
  if (Platform.OS !== "android" || !SmsModule?.markThreadAsRead) return false;
  try {
    return Boolean(await SmsModule.markThreadAsRead(threadId));
  } catch {
    return false;
  }
}

export async function deleteDeviceSmsMessages(ids: string[]): Promise<number> {
  if (Platform.OS !== "android" || !SmsModule?.deleteSmsMessages || ids.length === 0) {
    return 0;
  }
  return Number(await SmsModule.deleteSmsMessages(ids)) || 0;
}

export async function deleteDeviceSmsThreads(threadIds: string[]): Promise<number> {
  if (Platform.OS !== "android" || !SmsModule?.deleteSmsThreads || threadIds.length === 0) {
    return 0;
  }
  return Number(await SmsModule.deleteSmsThreads(threadIds)) || 0;
}

export async function flushMatchingSmsImmediately(): Promise<{
  deletedCount: number;
  pendingCount: number;
}> {
  if (Platform.OS !== "android" || !SmsModule?.flushMatchingSmsNow) {
    return { deletedCount: 0, pendingCount: 0 };
  }
  try {
    const res = await SmsModule.flushMatchingSmsNow();
    return {
      deletedCount: Number(res?.deletedCount) || 0,
      pendingCount: Number(res?.pendingCount) || 0,
    };
  } catch {
    return { deletedCount: 0, pendingCount: 0 };
  }
}

export async function sweepExpiredFlushingSms(): Promise<{
  deletedCount: number;
  pendingCount: number;
}> {
  if (Platform.OS !== "android" || !SmsModule?.sweepExpiredFlushingSmsNow) {
    return { deletedCount: 0, pendingCount: 0 };
  }
  try {
    const res = await SmsModule.sweepExpiredFlushingSmsNow();
    return {
      deletedCount: Number(res?.deletedCount) || 0,
      pendingCount: Number(res?.pendingCount) || 0,
    };
  } catch {
    return { deletedCount: 0, pendingCount: 0 };
  }
}

export async function getPendingFlushQueue(): Promise<PendingFlushItem[]> {
  if (Platform.OS !== "android" || !SmsModule?.getPendingFlushQueue) return [];
  try {
    const list = await SmsModule.getPendingFlushQueue();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
