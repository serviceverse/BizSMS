import AsyncStorage from "@react-native-async-storage/async-storage";
import { Linking, NativeModules, PermissionsAndroid, Platform, Vibration } from "react-native";

const { CallModule } = NativeModules;

/**
 * Trigger a crisp short key-press vibration (safe no-op if unavailable).
 */
export function triggerKeyHaptic(durationMs: number = 18): void {
  try {
    Vibration.vibrate(durationMs);
  } catch {}
}

export type CallType =
  | "INCOMING"
  | "OUTGOING"
  | "MISSED"
  | "REJECTED"
  | "BLOCKED"
  | "VOICEMAIL"
  | "OTHER";

/**
 * Extensible Call Intelligence metadata for upcoming features:
 * - Call Recording audio path & duration
 * - Speech-to-Text Transcription
 * - AI Call Summarization & Action Items
 */
export type CallAiMetadata = {
  callId: string;
  recordingUri?: string;
  recordingDurationSec?: number;
  transcriptionStatus?: "none" | "pending" | "completed" | "failed";
  transcript?: string;
  aiSummary?: string;
  actionItems?: string[];
  sentiment?: "positive" | "neutral" | "negative";
  updatedAt?: string;
};

export type CallLogEntry = {
  id: string;
  number: string;
  cachedName?: string;
  contactName?: string;
  type: CallType;
  timestamp: number;
  duration: number;
  simSlotIndex?: number;
  phoneAccountId?: string;
  ai?: CallAiMetadata;
};

export type PlaceCallResult = {
  success: boolean;
  mode: "telecom" | "action_call" | "dialer_intent" | "linking_fallback" | "error";
  simSlotUsed?: number;
  message?: string;
};

const CALL_AI_STORAGE_KEY = "APP_CALL_AI_METADATA";

/**
 * Request CALL_PHONE + READ_CALL_LOG + READ_PHONE_STATE for regular dialer & call log access.
 */
export async function ensureDialerPermissions(): Promise<{
  canCallDirectly: boolean;
  canReadCallLog: boolean;
}> {
  if (Platform.OS !== "android") {
    return { canCallDirectly: true, canReadCallLog: false };
  }

  try {
    const hasCall = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CALL_PHONE);
    const hasLog = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
    const hasState = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE);

    if (hasCall && hasLog && hasState) {
      return { canCallDirectly: true, canReadCallLog: true };
    }

    const toRequest: Array<typeof PermissionsAndroid.PERMISSIONS[keyof typeof PermissionsAndroid.PERMISSIONS]> = [];
    if (!hasCall) toRequest.push(PermissionsAndroid.PERMISSIONS.CALL_PHONE);
    if (!hasLog) toRequest.push(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
    if (!hasState) toRequest.push(PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE);

    if (toRequest.length > 0) {
      const results = await PermissionsAndroid.requestMultiple(toRequest);
      return {
        canCallDirectly:
          hasCall || results[PermissionsAndroid.PERMISSIONS.CALL_PHONE] === PermissionsAndroid.RESULTS.GRANTED,
        canReadCallLog:
          hasLog || results[PermissionsAndroid.PERMISSIONS.READ_CALL_LOG] === PermissionsAndroid.RESULTS.GRANTED,
      };
    }

    return { canCallDirectly: hasCall, canReadCallLog: hasLog };
  } catch (e) {
    console.log("Dialer permission notice:", e);
    return { canCallDirectly: false, canReadCallLog: false };
  }
}

/**
 * Place an outgoing call using native TelecomManager / ACTION_CALL with optional Dual-SIM routing.
 */
export async function placeDirectCall(
  phoneNumber: string,
  simIdOrSlot: number = -1
): Promise<PlaceCallResult> {
  const cleanNumber = phoneNumber.replace(/[^0-9+*#,;]/g, "");
  if (!cleanNumber) {
    return { success: false, mode: "error", message: "Invalid phone number" };
  }

  if (Platform.OS === "android") {
    try {
      const hasCallPerm = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CALL_PHONE);
      if (!hasCallPerm) {
        await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CALL_PHONE, {
          title: "Allow Direct Calling",
          message: "BizSMS needs Phone access so you can dial directly using SIM 1 or SIM 2.",
          buttonPositive: "Allow",
          buttonNegative: "Cancel",
        });
      }
    } catch {}

    if (CallModule && CallModule.placeCall) {
      try {
        const res = await CallModule.placeCall(cleanNumber, simIdOrSlot);
        return {
          success: Boolean(res?.success ?? true),
          mode: res?.mode || "telecom",
          simSlotUsed: res?.simSlotUsed,
        };
      } catch (err: any) {
        console.warn("Native placeCall fallback to Linking:", err?.message);
      }
    }
  }

  try {
    const encoded = cleanNumber.replace(/#/g, "%23");
    await Linking.openURL(`tel:${encoded}`);
    return { success: true, mode: "linking_fallback" };
  } catch (e: any) {
    return { success: false, mode: "error", message: e?.message || "Could not open dialer" };
  }
}

/**
 * Fetch device CallLog entries (Incoming, Outgoing, Missed, Rejected) via native ContentResolver.
 */
export async function fetchDeviceCallHistory(
  limit: number = 250,
  offset: number = 0
): Promise<{ granted: boolean; items: CallLogEntry[] }> {
  if (Platform.OS !== "android" || !CallModule?.getCallHistory) {
    return { granted: false, items: [] };
  }

  try {
    let hasLog = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
    if (!hasLog) {
      const req = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
      hasLog = req === PermissionsAndroid.RESULTS.GRANTED;
    }
    if (!hasLog) {
      return { granted: false, items: [] };
    }

    const rawItems: CallLogEntry[] = await CallModule.getCallHistory(limit, offset);
    return { granted: true, items: Array.isArray(rawItems) ? rawItems : [] };
  } catch (err: any) {
    if (err?.code === "PERMISSION_DENIED") {
      return { granted: false, items: [] };
    }
    console.warn("fetchDeviceCallHistory error:", err);
    return { granted: true, items: [] };
  }
}

/**
 * Delete a single call log entry from Android's CallLog provider.
 */
export async function deleteDeviceCallLogEntry(callId: string): Promise<boolean> {
  if (Platform.OS !== "android" || !CallModule?.deleteCallLogEntry) return false;

  try {
    let hasWrite = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.WRITE_CALL_LOG);
    if (!hasWrite) {
      const req = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_CALL_LOG, {
        title: "Call Log Delete Permission",
        message: "Allow BizSMS to delete selected entries from your call history.",
        buttonPositive: "Allow",
        buttonNegative: "Cancel",
      });
      hasWrite = req === PermissionsAndroid.RESULTS.GRANTED;
    }
    if (!hasWrite) return false;

    const deleted = await CallModule.deleteCallLogEntry(callId);
    return Boolean(deleted);
  } catch (e) {
    console.warn("deleteDeviceCallLogEntry error:", e);
    return false;
  }
}

/**
 * Check if BizSMS is currently selected as Android's Default Phone / Dialer app.
 */
export async function isDefaultPhoneApp(): Promise<boolean> {
  if (Platform.OS !== "android" || !CallModule?.isDefaultDialer) return false;
  try {
    return Boolean(await CallModule.isDefaultDialer());
  } catch {
    return false;
  }
}

/**
 * Prompt Android's system dialog to set BizSMS as the Default Phone / Dialer app.
 */
export async function requestDefaultPhoneApp(): Promise<boolean> {
  if (Platform.OS !== "android" || !CallModule?.requestDefaultDialer) return false;
  try {
    return Boolean(await CallModule.requestDefaultDialer());
  } catch (e) {
    console.warn("requestDefaultPhoneApp error:", e);
    return false;
  }
}

/**
 * Load locally cached AI / Recording metadata indexed by callId.
 */
export async function loadCallAiMetadataMap(): Promise<Record<string, CallAiMetadata>> {
  try {
    const raw = await AsyncStorage.getItem(CALL_AI_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * Persist or update AI / Recording metadata for a specific call.
 */
export async function saveCallAiMetadata(meta: CallAiMetadata): Promise<Record<string, CallAiMetadata>> {
  const existing = await loadCallAiMetadataMap();
  const updated = {
    ...existing,
    [meta.callId]: {
      ...existing[meta.callId],
      ...meta,
      updatedAt: new Date().toISOString(),
    },
  };
  await AsyncStorage.setItem(CALL_AI_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

/**
 * Format call duration cleanly (e.g. "0s", "42s", "3m 12s", "1h 04m").
 */
export function formatCallDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return "0s";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m`;
  }
  if (mins > 0) {
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
}

/**
 * Format timestamp nicely for dialer call log rows.
 */
export function formatCallTimestamp(timestamp: number): string {
  if (!timestamp) return "";
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return "";

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const yestStr = `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`;
  const itemStr = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  const timeStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (itemStr === todayStr) return `Today, ${timeStr}`;
  if (itemStr === yestStr) return `Yesterday, ${timeStr}`;

  const datePart = d.toLocaleDateString([], { month: "short", day: "numeric" });
  return `${datePart}, ${timeStr}`;
}

/**
 * Google-Phone-style relative time for recent calls ("2 min ago", "53 min ago", "10:03 pm").
 */
export function formatRelativeCallTime(timestamp: number): string {
  if (!timestamp) return "";
  const diffMs = Date.now() - timestamp;
  if (diffMs >= 0 && diffMs < 60 * 1000) return "Just now";
  if (diffMs >= 60 * 1000 && diffMs < 60 * 60 * 1000) {
    const mins = Math.floor(diffMs / 60000);
    return `${mins} min ago`;
  }
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const AVATAR_PALETTE = [
  "#15803D", // Forest Green
  "#9A3412", // Warm Terracotta
  "#6D28D9", // Deep Purple
  "#991B1B", // Rich Crimson
  "#0369A1", // Ocean Blue
  "#0F766E", // Deep Teal
  "#B45309", // Amber Ochre
  "#4338CA", // Indigo
  "#9D174D", // Magenta Rose
];

export function getAvatarColor(seed: string): string {
  if (!seed) return AVATAR_PALETTE[0];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

const T9_MAP: Record<string, string> = {
  a: "2", b: "2", c: "2",
  d: "3", e: "3", f: "3",
  g: "4", h: "4", i: "4",
  j: "5", k: "5", l: "5",
  m: "6", n: "6", o: "6",
  p: "7", q: "7", r: "7", s: "7",
  t: "8", u: "8", v: "8",
  w: "9", x: "9", y: "9", z: "9",
};

export function nameToT9Digits(name: string): string {
  let out = "";
  const lower = name.toLowerCase();
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    const mapped = T9_MAP[ch];
    if (mapped) {
      out += mapped;
    } else if (ch >= "0" && ch <= "9") {
      out += ch;
    }
  }
  return out;
}

export type IndexedT9Contact<T extends { name: string; number: string }> = {
  contact: T;
  cleanNum: string;
  t9Name: string;
  wordT9s: string[];
};

/**
 * Precompute clean numbers and T9-encoded names + per-word T9 prefixes once whenever contacts update,
 * so keypad presses perform zero allocations or regex splits.
 */
export function buildT9ContactIndex<T extends { name: string; number: string }>(
  contacts: T[]
): Array<IndexedT9Contact<T>> {
  return contacts.map((contact) => {
    const rawName = contact.name || "";
    const words = rawName
      .trim()
      .split(/\s+/)
      .map((w) => nameToT9Digits(w))
      .filter(Boolean);
    return {
      contact,
      cleanNum: (contact.number || "").replace(/[^0-9]/g, ""),
      t9Name: nameToT9Digits(rawName),
      wordT9s: words,
    };
  });
}

/**
 * Ultra-fast T9 lookup against a prebuilt contact index (< 1ms per keystroke).
 */
export function searchT9Index<T extends { name: string; number: string }>(
  dialDigits: string,
  indexedContacts: Array<IndexedT9Contact<T>>,
  maxResults: number = 8
): T[] {
  const cleanQuery = dialDigits.replace(/[^0-9]/g, "");
  if (!cleanQuery) return [];

  const exactEnd: T[] = [];
  const numIncludes: T[] = [];
  const t9Starts: T[] = [];
  const wordStarts: T[] = [];
  const t9Includes: T[] = [];

  for (let i = 0; i < indexedContacts.length; i++) {
    const item = indexedContacts[i];
    if (item.cleanNum.endsWith(cleanQuery)) {
      exactEnd.push(item.contact);
    } else if (item.cleanNum.includes(cleanQuery)) {
      numIncludes.push(item.contact);
    } else if (item.t9Name.startsWith(cleanQuery)) {
      t9Starts.push(item.contact);
    } else if (item.wordT9s.some((w) => w.startsWith(cleanQuery))) {
      wordStarts.push(item.contact);
    } else if (item.t9Name.includes(cleanQuery)) {
      t9Includes.push(item.contact);
    }

    if (exactEnd.length >= maxResults && cleanQuery.length >= 4) {
      break;
    }
  }

  return [...exactEnd, ...numIncludes, ...t9Starts, ...wordStarts, ...t9Includes].slice(0, maxResults);
}

/**
 * T9 smart dialer search: matches dialed digits against phone numbers AND T9-encoded contact names.
 */
export function matchT9Contacts<T extends { name: string; number: string }>(
  dialDigits: string,
  contacts: T[],
  maxResults: number = 12
): T[] {
  return searchT9Index(dialDigits, buildT9ContactIndex(contacts), maxResults);
}

// ── Call Screening, Auto-Caller & WhatsApp Native Helpers ─────────────────────

export type AutoCallerStatus = {
  isRunning: boolean;
  targetNumber: string;
  targetName: string;
  totalCalls: number;
  currentAttempt: number;
  intervalSec: number;
  simIdOrSlot: number;
  stopOnAnswer: boolean;
  phase: "idle" | "dialing" | "active" | "waiting" | "completed" | "stopped";
  countdownSec: number;
};

export async function isCallScreeningActive(): Promise<boolean> {
  if (Platform.OS !== "android" || !CallModule?.isCallScreeningEnabled) return false;
  try {
    return Boolean(await CallModule.isCallScreeningEnabled());
  } catch {
    return false;
  }
}

export async function requestCallScreeningAccess(): Promise<boolean> {
  if (Platform.OS !== "android" || !CallModule?.requestCallScreeningRole) return false;
  try {
    return Boolean(await CallModule.requestCallScreeningRole());
  } catch (e) {
    console.warn("requestCallScreeningAccess error:", e);
    return false;
  }
}

export async function startAutoCallerSequence(params: {
  phoneNumber: string;
  contactName?: string;
  totalCalls: number;
  intervalSec: number;
  simIdOrSlot?: number;
  stopOnAnswer?: boolean;
}): Promise<AutoCallerStatus | null> {
  if (Platform.OS !== "android" || !CallModule?.startAutoCaller) return null;
  try {
    const hasCall = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CALL_PHONE);
    if (!hasCall) {
      const req = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CALL_PHONE);
      if (req !== PermissionsAndroid.RESULTS.GRANTED) return null;
    }
    return await CallModule.startAutoCaller(
      params.phoneNumber,
      params.contactName || "",
      params.totalCalls,
      params.intervalSec,
      params.simIdOrSlot ?? -1,
      Boolean(params.stopOnAnswer)
    );
  } catch (e) {
    console.warn("startAutoCallerSequence error:", e);
    return null;
  }
}

export async function stopAutoCallerSequence(): Promise<AutoCallerStatus | null> {
  if (Platform.OS !== "android" || !CallModule?.stopAutoCaller) return null;
  try {
    return await CallModule.stopAutoCaller();
  } catch {
    return null;
  }
}

export async function fetchAutoCallerStatus(): Promise<AutoCallerStatus | null> {
  if (Platform.OS !== "android" || !CallModule?.getAutoCallerStatus) return null;
  try {
    return await CallModule.getAutoCallerStatus();
  } catch {
    return null;
  }
}

export async function openWhatsAppWithText(
  phoneNumber: string,
  message: string,
  appPreference: "auto" | "whatsapp" | "whatsapp_business" = "auto",
  countryCode: string = "91"
): Promise<boolean> {
  if (Platform.OS === "android" && CallModule?.openWhatsAppChat) {
    try {
      return Boolean(
        await CallModule.openWhatsAppChat(phoneNumber, message, appPreference, countryCode)
      );
    } catch {}
  }
  try {
    const digits = phoneNumber.replace(/[^0-9]/g, "");
    const cc = countryCode.replace(/[^0-9]/g, "") || "91";
    const waNum = digits.length === 10 ? `${cc}${digits}` : digits;
    await Linking.openURL(`https://wa.me/${waNum}?text=${encodeURIComponent(message)}`);
    return true;
  } catch {
    return false;
  }
}

export async function notifyWhatsAppFollowUp(
  phoneNumber: string,
  contactName: string | undefined,
  message: string,
  isMissed: boolean,
  appPreference: "auto" | "whatsapp" | "whatsapp_business" = "auto",
  countryCode: string = "91"
): Promise<boolean> {
  if (Platform.OS !== "android" || !CallModule?.showWhatsAppNotification) return false;
  try {
    return Boolean(
      await CallModule.showWhatsAppNotification(
        phoneNumber,
        contactName || "",
        message,
        isMissed,
        appPreference,
        countryCode
      )
    );
  } catch {
    return false;
  }
}

export async function sendWhatsAppCloudApi(
  phoneNumberId: string,
  accessToken: string,
  recipientPhone: string,
  messageBody: string,
  countryCode: string = "91"
): Promise<{ success: boolean; detail?: string }> {
  if (Platform.OS !== "android" || !CallModule?.sendWhatsAppCloudMessageNative) {
    return { success: false, detail: "Native WhatsApp Cloud helper unavailable" };
  }
  try {
    const res = await CallModule.sendWhatsAppCloudMessageNative(
      phoneNumberId,
      accessToken,
      recipientPhone,
      messageBody,
      countryCode
    );
    return { success: Boolean(res?.success), detail: res?.detail };
  } catch (e: any) {
    return { success: false, detail: e?.message || "Failed to call Cloud API" };
  }
}
