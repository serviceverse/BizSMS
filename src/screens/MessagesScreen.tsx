import React, { useContext, useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  TextInput as RNTextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Divider, Switch, Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Flame,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Star,
  Trash2,
  X,
} from "lucide-react-native";
import { AppContext } from "../context/AppContext";
import { AppColorPalette, useAppTheme } from "../theme/theme";
import {
  extractSenderExtension,
  InboxSmsItem,
  matchesAnySmsRule,
  sendTheSms,
  SmsRule,
} from "../services/smsService";

type FilterTab = "all" | "important" | "other" | "flushing";

type ThreadGroup = {
  threadId: string;
  address: string;
  contactName?: string;
  extension: string | null;
  messages: InboxSmsItem[];
  latestMessage: InboxSmsItem;
  unreadCount: number;
  isImportant: boolean;
  isFlushing: boolean;
  pendingFlushCount: number;
  earliestExpiresAt?: number;
};

const IMPORTANT_PRESETS = [
  { pattern: "PHONEPE", label: "PhonePe" },
  { pattern: "GPAY", label: "Google Pay" },
  { pattern: "PAYTM", label: "Paytm" },
  { pattern: "HDFCBK", label: "HDFC Bank" },
  { pattern: "SBIINB", label: "SBI" },
  { pattern: "SBIN", label: "SBI Alerts" },
  { pattern: "ICICIB", label: "ICICI Bank" },
  { pattern: "AXISBK", label: "Axis Bank" },
  { pattern: "KOTAKB", label: "Kotak Bank" },
  { pattern: "UPI", label: "UPI Alerts" },
];

const formatShortTime = (ts: number) => {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
};

const formatCountdown = (expiresAt: number, nowMs: number) => {
  const diffSec = Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
  if (diffSec === 0) return "Flushing due";
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
};

export default function MessagesScreen({ route }: { route?: any }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const {
    isDefaultSmsAppState,
    promptDefaultSmsApp,
    smsInbox,
    smsInboxLoading,
    smsPermissionGranted,
    pendingFlushList,
    importantSmsRules,
    flushingSmsRules,
    smsFlushDelayMinutes,
    setSmsFlushDelayMinutes,
    addImportantSmsRule,
    removeImportantSmsRule,
    addFlushingSmsRule,
    removeFlushingSmsRule,
    refreshSmsInbox,
    markSmsThreadReadById,
    deleteSmsMessagesByIds,
    deleteSmsThreadsByIds,
    flushMatchingSmsNow,
    simCards,
    getSimDisplayLabel,
  } = useContext(AppContext);

  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedThreadIds, setSelectedThreadIds] = useState<Set<string>>(new Set());
  const [protectImportantInBulk, setProtectImportantInBulk] = useState(true);

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [selectedSimSubId, setSelectedSimSubId] = useState<number>(
    simCards[0]?.subscriptionId ?? -1
  );

  const [rulesModalVisible, setRulesModalVisible] = useState(false);
  const [newRulePattern, setNewRulePattern] = useState("");
  const [newRuleLabel, setNewRuleLabel] = useState("");
  const [newRuleMatchType, setNewRuleMatchType] = useState<"extension" | "exact">("extension");
  const [providerDropdownOpen, setProviderDropdownOpen] = useState(false);
  const [providerDropdownSearch, setProviderDropdownSearch] = useState("");
  const [selectedProviderKey, setSelectedProviderKey] = useState<string | null>(null);

  const [composeModalVisible, setComposeModalVisible] = useState(false);
  const [composeAddress, setComposeAddress] = useState("");
  const [composeBody, setComposeBody] = useState("");

  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    refreshSmsInbox(true);
  }, []);

  useEffect(() => {
    const target = route?.params?.composeTo;
    if (target) {
      setComposeAddress(String(target));
      setComposeModalVisible(true);
    }
  }, [route?.params?.composeTo]);

  useEffect(() => {
    if (simCards.length > 0 && selectedSimSubId <= 0) {
      setSelectedSimSubId(simCards[0].subscriptionId);
    }
  }, [simCards]);

  // Live 1s countdown ticker when there are pending auto-flush SMS items
  useEffect(() => {
    if (pendingFlushList.length === 0) return;
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [pendingFlushList.length]);

  const pendingBySmsId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of pendingFlushList) {
      map.set(item.smsId, item.expiresAt);
    }
    return map;
  }, [pendingFlushList]);

  // Group device SMS items into threads
  const threads: ThreadGroup[] = useMemo(() => {
    const grouped = new Map<string, InboxSmsItem[]>();
    for (const sms of smsInbox) {
      const list = grouped.get(sms.threadId);
      if (list) {
        list.push(sms);
      } else {
        grouped.set(sms.threadId, [sms]);
      }
    }

    const result: ThreadGroup[] = [];
    for (const [threadId, msgs] of grouped.entries()) {
      // msgs come descending from Android, sort descending to guarantee latest[0]
      const sortedDesc = [...msgs].sort((a, b) => b.date - a.date);
      const latest = sortedDesc[0];
      const address = latest.address;
      const contactName = sortedDesc.find((m) => m.contactName)?.contactName;
      const isImportant = Boolean(matchesAnySmsRule(address, importantSmsRules));
      // Important always takes precedence over Flushing
      const isFlushing = !isImportant && Boolean(matchesAnySmsRule(address, flushingSmsRules));
      const ext = extractSenderExtension(address);
      const unreadCount = sortedDesc.filter((m) => m.type === "inbox" && !m.read).length;

      let pendingFlushCount = 0;
      let earliestExpiresAt: number | undefined;
      for (const m of sortedDesc) {
        const exp = pendingBySmsId.get(m.id);
        if (exp !== undefined) {
          pendingFlushCount += 1;
          if (earliestExpiresAt === undefined || exp < earliestExpiresAt) {
            earliestExpiresAt = exp;
          }
        }
      }

      result.push({
        threadId,
        address,
        contactName,
        extension: ext,
        messages: sortedDesc,
        latestMessage: latest,
        unreadCount,
        isImportant,
        isFlushing: isFlushing || pendingFlushCount > 0,
        pendingFlushCount,
        earliestExpiresAt,
      });
    }

    return result.sort((a, b) => b.latestMessage.date - a.latestMessage.date);
  }, [smsInbox, importantSmsRules, flushingSmsRules, pendingBySmsId]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      if (activeTab === "important" && !t.isImportant) return false;
      if (activeTab === "other" && t.isImportant) return false;
      if (activeTab === "flushing" && !t.isFlushing) return false;

      if (!q) return true;
      return (
        t.address.toLowerCase().includes(q) ||
        (t.contactName || "").toLowerCase().includes(q) ||
        (t.extension || "").toLowerCase().includes(q) ||
        t.latestMessage.body.toLowerCase().includes(q)
      );
    });
  }, [threads, activeTab, searchQuery]);

  const activeThread = useMemo(
    () => threads.find((t) => t.threadId === selectedThreadId) || null,
    [threads, selectedThreadId]
  );

  const unreadTotal = useMemo(
    () => threads.reduce((acc, t) => acc + t.unreadCount, 0),
    [threads]
  );

  type ProviderDropdownOption = {
    key: string;
    pattern: string;
    label: string;
    address: string;
    matchType: "extension" | "exact";
    messageCount: number;
    isImportant: boolean;
    isFlushing: boolean;
  };

  const providerOptions: ProviderDropdownOption[] = useMemo(() => {
    const map = new Map<string, ProviderDropdownOption>();
    for (const t of threads) {
      const ext = t.extension;
      const isExt = Boolean(ext && ext !== t.address.toUpperCase());
      const pattern = isExt && ext ? ext : t.address;
      const key = `${isExt ? "ext" : "exact"}:${pattern.toUpperCase()}`;
      const existing = map.get(key);
      if (existing) {
        existing.messageCount += t.messages.length;
        if (t.isImportant) existing.isImportant = true;
        if (t.isFlushing) existing.isFlushing = true;
      } else {
        map.set(key, {
          key,
          pattern,
          label: t.contactName || (isExt && ext ? ext : t.address),
          address: t.address,
          matchType: isExt ? "extension" : "exact",
          messageCount: t.messages.length,
          isImportant: t.isImportant,
          isFlushing: t.isFlushing,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.messageCount - a.messageCount);
  }, [threads]);

  const filteredProviderOptions = useMemo(() => {
    const q = providerDropdownSearch.trim().toLowerCase();
    if (!q) return providerOptions;
    return providerOptions.filter(
      (opt) =>
        opt.pattern.toLowerCase().includes(q) ||
        opt.label.toLowerCase().includes(q) ||
        opt.address.toLowerCase().includes(q)
    );
  }, [providerOptions, providerDropdownSearch]);

  const handleSelectProviderFromDropdown = (opt: ProviderDropdownOption) => {
    setSelectedProviderKey(opt.key);
    setNewRulePattern(opt.pattern);
    setNewRuleLabel(opt.label);
    setNewRuleMatchType(opt.matchType);
    setProviderDropdownOpen(false);
    setProviderDropdownSearch("");
  };

  const handleBulkSendToFlushing = async () => {
    if (selectedThreadIds.size === 0) return;
    const selectedThreads = threads.filter((t) => selectedThreadIds.has(t.threadId));
    const eligible = selectedThreads.filter((t) => !(protectImportantInBulk && t.isImportant));

    if (eligible.length === 0) {
      Alert.alert(
        "Protected by ★ Important",
        "All selected threads are marked Important. Turn off 'Protect ★ Important' if you want to flush them."
      );
      return;
    }

    Alert.alert(
      "Add Selected Providers to Flushing",
      `Add ${eligible.length} selected sender(s)/provider(s) to Auto-Flush (${smsFlushDelayMinutes}m)?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Add Rules Only",
          onPress: async () => {
            for (const t of eligible) {
              const ext = t.extension;
              const isExt = Boolean(ext && ext !== t.address.toUpperCase());
              await addFlushingSmsRule({
                pattern: isExt && ext ? ext : t.address,
                label: t.contactName || (isExt && ext ? `${ext} (Extension)` : t.address),
                matchType: isExt ? "extension" : "exact",
              });
            }
            setSelectedThreadIds(new Set());
            setBulkMode(false);
          },
        },
        {
          text: "Add & Flush Now",
          style: "destructive",
          onPress: async () => {
            for (const t of eligible) {
              const ext = t.extension;
              const isExt = Boolean(ext && ext !== t.address.toUpperCase());
              await addFlushingSmsRule({
                pattern: isExt && ext ? ext : t.address,
                label: t.contactName || (isExt && ext ? `${ext} (Extension)` : t.address),
                matchType: isExt ? "extension" : "exact",
              });
            }
            const canDelete = await ensureDefaultSmsAppOrPrompt();
            if (canDelete) {
              await flushMatchingSmsNow();
            }
            setSelectedThreadIds(new Set());
            setBulkMode(false);
          },
        },
      ]
    );
  };

  const handleQuickFlushFromList = (item: ThreadGroup) => {
    if (item.isImportant) {
      Alert.alert(
        "Protected ★ Important Sender",
        `"${item.contactName || item.address}" is marked Important. Remove Important status first if you want to send it to Flushing.`
      );
      return;
    }

    if (item.isFlushing) {
      const matching = flushingSmsRules.filter((r) => matchesAnySmsRule(item.address, [r]));
      Alert.alert(
        `Flushing Active: ${item.contactName || item.address}`,
        `Messages from this provider auto-delete in ${smsFlushDelayMinutes} min.`,
        [
          { text: "Keep", style: "cancel" },
          {
            text: "Flush Existing Now",
            style: "destructive",
            onPress: async () => {
              const ok = await ensureDefaultSmsAppOrPrompt();
              if (ok) await flushMatchingSmsNow();
            },
          },
          ...(matching.length > 0
            ? [
                {
                  text: "Stop Flushing",
                  onPress: async () => {
                    for (const rule of matching) {
                      await removeFlushingSmsRule(rule.id);
                    }
                  },
                },
              ]
            : []),
        ]
      );
      return;
    }

    handleSendToFlushingPrompt(item.address, item.contactName);
  };

  const ensureDefaultSmsAppOrPrompt = async (): Promise<boolean> => {
    if (isDefaultSmsAppState) return true;
    return new Promise((resolve) => {
      Alert.alert(
        "Default SMS App Required",
        "Android allows deleting SMS messages and running automatic 5-minute flushing only when BizSMS is set as your Default SMS App.",
        [
          { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
          {
            text: "Set as Default SMS",
            onPress: async () => {
              const ok = await promptDefaultSmsApp();
              resolve(ok);
            },
          },
        ]
      );
    });
  };

  const toggleSelectThread = (threadId: string) => {
    setSelectedThreadIds((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      return next;
    });
  };

  const selectAllVisible = () => {
    const next = new Set<string>();
    for (const t of filteredThreads) {
      if (protectImportantInBulk && t.isImportant) continue;
      next.add(t.threadId);
    }
    setSelectedThreadIds(next);
  };

  const handleBulkDeleteSelected = async () => {
    if (selectedThreadIds.size === 0) return;

    const chosenIds = Array.from(selectedThreadIds).filter((id) => {
      if (!protectImportantInBulk) return true;
      const t = threads.find((tr) => tr.threadId === id);
      return !t?.isImportant;
    });

    const skippedCount = selectedThreadIds.size - chosenIds.length;
    if (chosenIds.length === 0) {
      Alert.alert(
        "Protected by ★ Important",
        "All selected threads belong to Important senders. Turn off 'Protect ★ Important' if you want to delete them."
      );
      return;
    }

    const canDelete = await ensureDefaultSmsAppOrPrompt();
    if (!canDelete) return;

    Alert.alert(
      "Bulk Delete SMS Threads",
      `Permanently delete ${chosenIds.length} conversation(s)?` +
        (skippedCount > 0 ? `\n\n(${skippedCount} ★ Important conversation(s) will be kept safe.)` : ""),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: `Delete (${chosenIds.length})`,
          style: "destructive",
          onPress: async () => {
            const res = await deleteSmsThreadsByIds(chosenIds);
            setSelectedThreadIds(new Set());
            setBulkMode(false);
            if (!res.isDefaultSmsApp) {
              Alert.alert("Action Blocked", "BizSMS needs Default SMS App role to delete SMS.");
            }
          },
        },
      ]
    );
  };

  const handleSendToFlushingPrompt = (address: string, contactName?: string) => {
    const ext = extractSenderExtension(address);
    const displayLabel = contactName || address;

    if (ext && ext !== address.toUpperCase()) {
      Alert.alert(
        `Auto-Flush "${displayLabel}"`,
        `Choose how incoming messages should match and auto-delete after ${smsFlushDelayMinutes} minute(s):`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: `All "*-${ext}" Extension`,
            onPress: () => confirmFlushAction(ext, `${ext} (Extension)`, "extension"),
          },
          {
            text: `Exact "${address}"`,
            onPress: () => confirmFlushAction(address, displayLabel, "exact"),
          },
        ]
      );
    } else {
      confirmFlushAction(address, displayLabel, "exact");
    }
  };

  const confirmFlushAction = (
    pattern: string,
    label: string,
    matchType: "extension" | "exact"
  ) => {
    Alert.alert(
      "Add to Auto-Flush Queue",
      `Future SMS matching "${pattern}" will be auto-deleted within ${smsFlushDelayMinutes} min.\n\nDo you also want to delete existing messages from this sender right now?`,
      [
        {
          text: "Rule Only (Keep Current)",
          onPress: async () => {
            await addFlushingSmsRule({ pattern, label, matchType });
            if (!isDefaultSmsAppState) {
              ensureDefaultSmsAppOrPrompt();
            }
          },
        },
        {
          text: "Add & Flush Existing Now",
          style: "destructive",
          onPress: async () => {
            await addFlushingSmsRule({ pattern, label, matchType });
            const canDelete = await ensureDefaultSmsAppOrPrompt();
            if (canDelete) {
              const res = await flushMatchingSmsNow();
              if (res.deleted > 0) {
                setSelectedThreadId(null);
              }
            }
          },
        },
      ]
    );
  };

  const handleToggleImportantForSender = async (thread: ThreadGroup) => {
    if (thread.isImportant) {
      const matching = importantSmsRules.filter((r) => matchesAnySmsRule(thread.address, [r]));
      Alert.alert(
        "Remove ★ Important Status?",
        `Stop marking "${thread.contactName || thread.address}" as Important?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Remove",
            style: "destructive",
            onPress: async () => {
              for (const rule of matching) {
                await removeImportantSmsRule(rule.id);
              }
            },
          },
        ]
      );
      return;
    }

    const ext = thread.extension;
    const displayLabel = thread.contactName || thread.address;
    if (ext && ext !== thread.address.toUpperCase()) {
      Alert.alert(
        "Mark Sender as ★ Important",
        "Protect transactional/bank alerts from accidental deletion or flushing:",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: `All "*-${ext}" Extension`,
            onPress: () =>
              addImportantSmsRule({ pattern: ext, label: `${ext}`, matchType: "extension" }),
          },
          {
            text: `Exact "${thread.address}"`,
            onPress: () =>
              addImportantSmsRule({
                pattern: thread.address,
                label: displayLabel,
                matchType: "exact",
              }),
          },
        ]
      );
    } else {
      await addImportantSmsRule({
        pattern: thread.address,
        label: displayLabel,
        matchType: "exact",
      });
    }
  };

  const handleDeleteSingleMessage = async (msg: InboxSmsItem) => {
    const canDelete = await ensureDefaultSmsAppOrPrompt();
    if (!canDelete) return;
    Alert.alert("Delete SMS?", "This message will be permanently deleted from your phone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          await deleteSmsMessagesByIds([msg.id]);
        },
      },
    ]);
  };

  const handleDeleteCurrentThread = async (thread: ThreadGroup) => {
    if (thread.isImportant) {
      Alert.alert(
        "★ Important Conversation",
        `This sender (${thread.contactName || thread.address}) is marked Important. Still delete the whole thread?`,
        [
          { text: "Keep Safe", style: "cancel" },
          {
            text: "Delete Anyway",
            style: "destructive",
            onPress: async () => {
              const ok = await ensureDefaultSmsAppOrPrompt();
              if (!ok) return;
              await deleteSmsThreadsByIds([thread.threadId]);
              setSelectedThreadId(null);
            },
          },
        ]
      );
      return;
    }

    const ok = await ensureDefaultSmsAppOrPrompt();
    if (!ok) return;
    Alert.alert("Delete Conversation?", "Delete all SMS in this conversation?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          await deleteSmsThreadsByIds([thread.threadId]);
          setSelectedThreadId(null);
        },
      },
    ]);
  };

  const handleSendReply = async () => {
    if (!activeThread || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const ok = await sendTheSms(activeThread.address, replyText.trim(), selectedSimSubId);
      if (ok) {
        setReplyText("");
        setTimeout(() => refreshSmsInbox(true), 600);
      } else {
        Alert.alert("SMS Failed", "Could not send message. Check SIM balance & SMS permission.");
      }
    } finally {
      setSendingReply(false);
    }
  };

  const handleSendNewSms = async () => {
    const to = composeAddress.trim();
    const body = composeBody.trim();
    if (!to || !body) {
      Alert.alert("Missing Fields", "Enter both recipient number and message text.");
      return;
    }
    setSendingReply(true);
    try {
      const ok = await sendTheSms(to, body, selectedSimSubId);
      if (ok) {
        setComposeModalVisible(false);
        setComposeAddress("");
        setComposeBody("");
        setTimeout(() => refreshSmsInbox(true), 600);
      } else {
        Alert.alert("SMS Failed", "Could not dispatch SMS.");
      }
    } finally {
      setSendingReply(false);
    }
  };

  const handleAddManualRule = async (target: "important" | "flushing") => {
    const pat = newRulePattern.trim().toUpperCase();
    if (!pat) {
      Alert.alert("Enter Pattern", "Enter an operator extension (e.g. JIOINF, PHONEPE, HDFCBK) or number.");
      return;
    }
    const label = newRuleLabel.trim() || pat;
    if (target === "important") {
      await addImportantSmsRule({ pattern: pat, label, matchType: newRuleMatchType });
    } else {
      await addFlushingSmsRule({ pattern: pat, label, matchType: newRuleMatchType });
    }
    setNewRulePattern("");
    setNewRuleLabel("");
    setSelectedProviderKey(null);
  };

  const handleFlushNowButton = async () => {
    if (flushingSmsRules.length === 0) {
      Alert.alert("No Flushing Rules", "Add at least one operator extension or number to Flushing first.");
      return;
    }
    const ok = await ensureDefaultSmsAppOrPrompt();
    if (!ok) return;
    const res = await flushMatchingSmsNow();
    Alert.alert(
      "Flush Complete",
      `Deleted ${res.deleted} matching SMS message(s).\nProtected ${res.skippedImportant} ★ Important message(s).`
    );
  };

  const renderThreadRow = ({ item }: { item: ThreadGroup }) => {
    const isSelected = selectedThreadIds.has(item.threadId);
    const displayTitle = item.contactName || item.address;
    const initial = (displayTitle.replace(/[^A-Za-z0-9]/g, "")[0] || "#").toUpperCase();

    return (
      <TouchableOpacity
        activeOpacity={0.75}
        style={[
          styles.threadCard,
          item.unreadCount > 0 && styles.threadCardUnread,
          isSelected && styles.threadCardSelected,
        ]}
        onLongPress={() => {
          setBulkMode(true);
          toggleSelectThread(item.threadId);
        }}
        onPress={() => {
          if (bulkMode) {
            toggleSelectThread(item.threadId);
          } else {
            if (item.unreadCount > 0) {
              markSmsThreadReadById(item.threadId);
            }
            setSelectedThreadId(item.threadId);
          }
        }}
      >
        {bulkMode && (
          <View style={styles.checkboxWrap}>
            {isSelected ? (
              <CheckSquare size={22} color={colors.primary} />
            ) : (
              <Square size={22} color={colors.textMuted} />
            )}
          </View>
        )}

        <View
          style={[
            styles.avatar,
            item.isImportant
              ? { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }
              : item.isFlushing
              ? { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }
              : { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
          ]}
        >
          {item.isImportant ? (
            <Star size={18} color={colors.warning} fill={colors.warning} />
          ) : item.isFlushing ? (
            <Flame size={18} color={colors.danger} />
          ) : (
            <Text style={[styles.avatarText, { color: colors.primary }]}>{initial}</Text>
          )}
        </View>

        <View style={styles.threadBody}>
          <View style={styles.threadTopRow}>
            <Text
              numberOfLines={1}
              style={[
                styles.senderName,
                item.unreadCount > 0 && { fontWeight: "800" },
              ]}
            >
              {displayTitle}
            </Text>
            <Text style={styles.timeText}>{formatShortTime(item.latestMessage.date)}</Text>
          </View>

          <View style={styles.badgeRow}>
            {item.contactName ? (
              <Text style={styles.subAddress}>{item.address}</Text>
            ) : item.extension && item.extension !== item.address.toUpperCase() ? (
              <View style={[styles.tagPill, { backgroundColor: colors.bgCardSubtle }]}>
                <Text style={[styles.tagText, { color: colors.textSecondary }]}>
                  EXT: {item.extension}
                </Text>
              </View>
            ) : null}

            {item.isImportant && (
              <View style={[styles.tagPill, { backgroundColor: colors.warningBg }]}>
                <Text style={[styles.tagText, { color: colors.warningText }]}>★ IMPORTANT</Text>
              </View>
            )}

            {item.isFlushing && (
              <View style={[styles.tagPill, { backgroundColor: colors.dangerBg }]}>
                <Text style={[styles.tagText, { color: colors.dangerText }]}>
                  {item.earliestExpiresAt
                    ? `⏳ ${formatCountdown(item.earliestExpiresAt, nowTick)}`
                    : `🔥 FLUSH (${smsFlushDelayMinutes}m)`}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.previewRow}>
            <Text
              numberOfLines={2}
              style={[
                styles.previewText,
                item.unreadCount > 0 && { color: colors.textPrimary, fontWeight: "600" },
              ]}
            >
              {item.latestMessage.type === "sent" ? "You: " : ""}
              {item.latestMessage.body}
            </Text>
            {item.unreadCount > 0 && (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadBadgeText}>{item.unreadCount}</Text>
              </View>
            )}
          </View>
        </View>

        {!bulkMode && (
          <TouchableOpacity
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            style={[
              styles.rowFlushBtn,
              item.isFlushing && styles.rowFlushBtnActive,
              item.isImportant && { opacity: 0.4 },
            ]}
            onPress={(e) => {
              e.stopPropagation();
              handleQuickFlushFromList(item);
            }}
          >
            <Flame
              size={14}
              color={item.isFlushing ? "#FFFFFF" : colors.danger}
            />
            <Text
              style={[
                styles.rowFlushBtnText,
                item.isFlushing && { color: "#FFFFFF" },
              ]}
            >
              {item.isFlushing ? "Flushing" : "Flush"}
            </Text>
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar
        barStyle={isDark ? "light-content" : "dark-content"}
        backgroundColor={colors.bgCanvas}
      />

      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Messages</Text>
          <Text style={styles.headerSubtitle}>
            {threads.length} threads
            {unreadTotal > 0 ? ` · ${unreadTotal} unread` : ""}
            {pendingFlushList.length > 0 ? ` · ${pendingFlushList.length} flushing soon` : ""}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.iconActionBtn}
            onPress={() => setRulesModalVisible(true)}
          >
            <SlidersHorizontal size={18} color={colors.primary} />
            <Text style={styles.actionBtnLabel}>Rules</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.iconActionBtn,
              bulkMode && { backgroundColor: colors.primaryLight, borderColor: colors.primary },
            ]}
            onPress={() => {
              if (bulkMode) {
                setBulkMode(false);
                setSelectedThreadIds(new Set());
              } else {
                setBulkMode(true);
              }
            }}
          >
            <CheckSquare size={18} color={bulkMode ? colors.primary : colors.textPrimary} />
            <Text style={[styles.actionBtnLabel, bulkMode && { color: colors.primary }]}>
              {bulkMode ? "Done" : "Bulk"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.roundIconBtn}
            onPress={() => setComposeModalVisible(true)}
          >
            <Plus size={19} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Default SMS Role / Permission Prompt */}
      {!smsPermissionGranted ? (
        <View style={[styles.bannerCard, { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }]}>
          <ShieldAlert size={20} color={colors.warning} />
          <Text style={[styles.bannerText, { color: colors.warningText }]}>
            Grant SMS permission to view your inbox and filter promotional senders.
          </Text>
          <TouchableOpacity
            style={[styles.bannerBtn, { backgroundColor: colors.warning }]}
            onPress={() => refreshSmsInbox(false)}
          >
            <Text style={styles.bannerBtnText}>Allow</Text>
          </TouchableOpacity>
        </View>
      ) : !isDefaultSmsAppState ? (
        <View style={[styles.bannerCard, { backgroundColor: colors.infoBg, borderColor: colors.infoBorder }]}>
          <ShieldCheck size={20} color={colors.infoText} />
          <Text style={[styles.bannerText, { color: colors.infoText }]}>
            Enable BizSMS as Default SMS App to delete junk SMS & run {smsFlushDelayMinutes}-min auto-flush.
          </Text>
          <TouchableOpacity
            style={[styles.bannerBtn, { backgroundColor: colors.primary }]}
            onPress={promptDefaultSmsApp}
          >
            <Text style={styles.bannerBtnText}>Enable</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Search Box */}
      <View style={styles.searchWrap}>
        <Search size={17} color={colors.textMuted} />
        <RNTextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search sender, extension (JIO, HDFCBK) or text..."
          placeholderTextColor={colors.textPlaceholder}
          style={styles.searchInput}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery("")}>
            <X size={16} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.filterRow}
      >
        {(
          [
            { key: "all", label: `All (${threads.length})` },
            {
              key: "important",
              label: `★ Important (${threads.filter((t) => t.isImportant).length})`,
            },
            {
              key: "other",
              label: `Promo / Other (${threads.filter((t) => !t.isImportant).length})`,
            },
            {
              key: "flushing",
              label: `🔥 Flushing (${threads.filter((t) => t.isFlushing).length})`,
            },
          ] as { key: FilterTab; label: string }[]
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Bulk Action Bar */}
      {bulkMode && (
        <View style={styles.bulkBar}>
          <View style={styles.bulkTopRow}>
            <Text style={styles.bulkTitle}>{selectedThreadIds.size} selected</Text>
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
              <TouchableOpacity style={styles.bulkSmallBtn} onPress={selectAllVisible}>
                <Text style={styles.bulkSmallBtnText}>Visible</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.bulkSmallBtn}
                onPress={() => setSelectedThreadIds(new Set())}
              >
                <Text style={styles.bulkSmallBtnText}>Clear</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.bulkFlushBtn,
                  selectedThreadIds.size === 0 && { opacity: 0.45 },
                ]}
                disabled={selectedThreadIds.size === 0}
                onPress={handleBulkSendToFlushing}
              >
                <Flame size={14} color={colors.danger} />
                <Text style={[styles.bulkDeleteText, { color: colors.dangerText }]}>Flush</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.bulkDeleteBtn,
                  selectedThreadIds.size === 0 && { opacity: 0.45 },
                ]}
                disabled={selectedThreadIds.size === 0}
                onPress={handleBulkDeleteSelected}
              >
                <Trash2 size={14} color="#fff" />
                <Text style={styles.bulkDeleteText}>Delete ({selectedThreadIds.size})</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.bulkProtectRow}>
            <Text style={styles.bulkProtectLabel}>
              Protect ★ Important bank/UPI messages during bulk select & delete
            </Text>
            <Switch
              value={protectImportantInBulk}
              onValueChange={setProtectImportantInBulk}
              color={colors.primary}
            />
          </View>
        </View>
      )}

      {/* Pending Auto-Flush Status Strip */}
      {pendingFlushList.length > 0 && !bulkMode && (
        <TouchableOpacity
          style={styles.flushStrip}
          onPress={handleFlushNowButton}
          activeOpacity={0.8}
        >
          <Clock size={15} color={colors.dangerText} />
          <Text style={styles.flushStripText}>
            {pendingFlushList.length} junk SMS queued for auto-delete · Tap to Flush Now
          </Text>
        </TouchableOpacity>
      )}

      {/* Thread List */}
      <FlatList
        data={filteredThreads}
        keyExtractor={(item) => item.threadId}
        renderItem={renderThreadRow}
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={smsInboxLoading}
            onRefresh={() => refreshSmsInbox(false)}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <MessageSquare size={40} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No Messages Found</Text>
            <Text style={styles.emptySub}>
              {activeTab === "flushing"
                ? "No conversations are currently queued in Flushing. Open any promotional SMS thread and tap 'Send to Flushing'."
                : activeTab === "important"
                ? "Mark banks, PhonePe, or VIP contacts as ★ Important to see them here."
                : "Pull down to refresh your device SMS inbox."}
            </Text>
          </View>
        }
      />

      {/* ================= THREAD CONVERSATION MODAL ================= */}
      <Modal
        visible={!!activeThread}
        animationType="slide"
        onRequestClose={() => setSelectedThreadId(null)}
      >
        {activeThread && (
          <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                style={styles.roundIconBtn}
                onPress={() => setSelectedThreadId(null)}
              >
                <ChevronLeft size={22} color={colors.textPrimary} />
              </TouchableOpacity>
              <View style={{ flex: 1, marginHorizontal: 10 }}>
                <Text numberOfLines={1} style={styles.modalTitle}>
                  {activeThread.contactName || activeThread.address}
                </Text>
                <Text numberOfLines={1} style={styles.modalSub}>
                  {activeThread.address}
                  {activeThread.extension &&
                  activeThread.extension !== activeThread.address.toUpperCase()
                    ? ` · Ext: ${activeThread.extension}`
                    : ""}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.roundIconBtn}
                onPress={() => handleDeleteCurrentThread(activeThread)}
              >
                <Trash2 size={19} color={colors.danger} />
              </TouchableOpacity>
            </View>

            {/* Quick Sender Rule Action Bar */}
            <View style={styles.threadActionStrip}>
              <TouchableOpacity
                style={[
                  styles.senderRuleBtn,
                  activeThread.isImportant && {
                    backgroundColor: colors.warningBg,
                    borderColor: colors.warning,
                  },
                ]}
                onPress={() => handleToggleImportantForSender(activeThread)}
              >
                <Star
                  size={15}
                  color={activeThread.isImportant ? colors.warning : colors.textSecondary}
                  fill={activeThread.isImportant ? colors.warning : "transparent"}
                />
                <Text
                  style={[
                    styles.senderRuleBtnText,
                    activeThread.isImportant && { color: colors.warningText },
                  ]}
                >
                  {activeThread.isImportant ? "★ Important (Safe)" : "Mark ★ Important"}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.senderRuleBtn,
                  activeThread.isFlushing && {
                    backgroundColor: colors.dangerBg,
                    borderColor: colors.danger,
                  },
                ]}
                onPress={() =>
                  handleSendToFlushingPrompt(activeThread.address, activeThread.contactName)
                }
              >
                <Flame
                  size={15}
                  color={activeThread.isFlushing ? colors.danger : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.senderRuleBtnText,
                    activeThread.isFlushing && { color: colors.dangerText },
                  ]}
                >
                  {activeThread.isFlushing
                    ? `Flushing (${smsFlushDelayMinutes}m)`
                    : `Send to Flushing (${smsFlushDelayMinutes}m)`}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Chronological Messages */}
            <FlatList
              data={[...activeThread.messages].reverse()}
              keyExtractor={(m) => m.id}
              contentContainerStyle={{ padding: 14, gap: 10 }}
              renderItem={({ item: msg }) => {
                const isSent = msg.type === "sent" || msg.type === "outbox";
                const flushExp = pendingBySmsId.get(msg.id);
                return (
                  <View
                    style={[
                      styles.bubbleWrap,
                      isSent ? { alignSelf: "flex-end" } : { alignSelf: "flex-start" },
                    ]}
                  >
                    <View
                      style={[
                        styles.bubble,
                        isSent ? styles.bubbleSent : styles.bubbleInbox,
                      ]}
                    >
                      <Text
                        selectable
                        style={[
                          styles.bubbleText,
                          isSent && { color: "#ffffff" },
                        ]}
                      >
                        {msg.body}
                      </Text>

                      <View style={styles.bubbleMeta}>
                        <Text
                          style={[
                            styles.bubbleTime,
                            isSent && { color: "rgba(255,255,255,0.78)" },
                          ]}
                        >
                          {new Date(msg.date).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {msg.simSlotIndex !== undefined && msg.simSlotIndex >= 0
                            ? ` · SIM ${msg.simSlotIndex + 1}`
                            : ""}
                        </Text>

                        {flushExp !== undefined && (
                          <Text style={styles.bubbleCountdown}>
                            ⏳ {formatCountdown(flushExp, nowTick)}
                          </Text>
                        )}

                        <TouchableOpacity
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          onPress={() => handleDeleteSingleMessage(msg)}
                        >
                          <Trash2
                            size={13}
                            color={isSent ? "rgba(255,255,255,0.85)" : colors.textMuted}
                          />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              }}
            />

            {/* Reply Composer */}
            <View style={styles.composerContainer}>
              {simCards.length > 0 && (
                <View style={styles.simRow}>
                  {simCards.map((sim) => {
                    const active = sim.subscriptionId === selectedSimSubId;
                    return (
                      <TouchableOpacity
                        key={sim.subscriptionId}
                        style={[styles.simChip, active && styles.simChipActive]}
                        onPress={() => setSelectedSimSubId(sim.subscriptionId)}
                      >
                        <Text style={[styles.simChipText, active && { color: colors.primary }]}>
                          SIM {sim.simSlotIndex + 1}: {getSimDisplayLabel(sim)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              <View style={styles.composerInputRow}>
                <RNTextInput
                  value={replyText}
                  onChangeText={setReplyText}
                  placeholder="Write SMS reply..."
                  placeholderTextColor={colors.textPlaceholder}
                  multiline
                  style={styles.replyInput}
                />
                <TouchableOpacity
                  style={[
                    styles.sendBtn,
                    (!replyText.trim() || sendingReply) && { opacity: 0.45 },
                  ]}
                  disabled={!replyText.trim() || sendingReply}
                  onPress={handleSendReply}
                >
                  <Send size={18} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </Modal>

      {/* ================= RULES & AUTO-FLUSH SETTINGS MODAL ================= */}
      <Modal
        visible={rulesModalVisible}
        animationType="slide"
        onRequestClose={() => setRulesModalVisible(false)}
      >
        <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>SMS Rules & Auto-Flush</Text>
            <TouchableOpacity
              style={styles.roundIconBtn}
              onPress={() => setRulesModalVisible(false)}
            >
              <X size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 16 }}>
            {/* Auto-flush Timer & Flush Now */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>⏳ Auto-Flush Delay (Default: 5 min)</Text>
              <Text style={styles.sectionSub}>
                Promotional/operator SMS sent to Flushing will stay briefly (e.g. if you need an OTP) and automatically delete after this delay.
              </Text>
              <View style={styles.delayRow}>
                {[1, 3, 5, 10, 15].map((mins) => {
                  const active = smsFlushDelayMinutes === mins;
                  return (
                    <TouchableOpacity
                      key={mins}
                      style={[styles.delayChip, active && styles.delayChipActive]}
                      onPress={() => setSmsFlushDelayMinutes(mins)}
                    >
                      <Text style={[styles.delayChipText, active && { color: "#fff" }]}>
                        {mins}m
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity style={styles.flushNowBtn} onPress={handleFlushNowButton}>
                <Flame size={17} color="#fff" />
                <Text style={styles.flushNowBtnText}>
                  Flush All Matching Junk Now ({pendingFlushList.length} queued)
                </Text>
              </TouchableOpacity>
            </View>

            {/* Quick Add Rule with Message Provider Dropdown */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Add Operator Extension or Number</Text>
              <Text style={styles.sectionSub}>
                Select a sender/provider directly from your messages or type a custom pattern below.
              </Text>

              {/* Dropdown Trigger */}
              <TouchableOpacity
                activeOpacity={0.8}
                style={styles.dropdownTrigger}
                onPress={() => setProviderDropdownOpen((prev) => !prev)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.dropdownTriggerLabel}>
                    {selectedProviderKey && newRulePattern
                      ? `${newRuleLabel || newRulePattern} (${newRulePattern})`
                      : providerOptions.length > 0
                      ? `Select Provider from Messages (${providerOptions.length})`
                      : "No message providers found yet"}
                  </Text>
                  <Text style={styles.dropdownTriggerSub}>
                    {selectedProviderKey
                      ? `Match: ${newRuleMatchType === "extension" ? "Extension (*-EXT)" : "Exact Sender"}`
                      : "Tap to pick an operator/number from inbox"}
                  </Text>
                </View>
                {providerDropdownOpen ? (
                  <ChevronUp size={18} color={colors.textPrimary} />
                ) : (
                  <ChevronDown size={18} color={colors.textPrimary} />
                )}
              </TouchableOpacity>

              {/* Dropdown Menu List */}
              {providerDropdownOpen && (
                <View style={styles.dropdownMenu}>
                  <View style={styles.dropdownSearchRow}>
                    <Search size={14} color={colors.textMuted} />
                    <RNTextInput
                      value={providerDropdownSearch}
                      onChangeText={setProviderDropdownSearch}
                      placeholder="Filter senders (e.g. JIO, HDFC, 9876...)"
                      placeholderTextColor={colors.textPlaceholder}
                      style={styles.dropdownSearchInput}
                    />
                    {providerDropdownSearch.length > 0 && (
                      <TouchableOpacity onPress={() => setProviderDropdownSearch("")}>
                        <X size={14} color={colors.textMuted} />
                      </TouchableOpacity>
                    )}
                  </View>

                  <ScrollView nestedScrollEnabled style={styles.dropdownScroll}>
                    {filteredProviderOptions.length === 0 ? (
                      <Text style={styles.dropdownEmptyText}>
                        No matching providers in your messages.
                      </Text>
                    ) : (
                      filteredProviderOptions.map((opt) => {
                        const isPicked = selectedProviderKey === opt.key;
                        return (
                          <TouchableOpacity
                            key={opt.key}
                            style={[
                              styles.dropdownItem,
                              isPicked && styles.dropdownItemActive,
                            ]}
                            onPress={() => handleSelectProviderFromDropdown(opt)}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={styles.dropdownItemTitle} numberOfLines={1}>
                                {opt.label}
                              </Text>
                              <Text style={styles.dropdownItemSub} numberOfLines={1}>
                                {opt.matchType === "extension" ? "EXT: " : "Number: "}
                                {opt.pattern} · {opt.messageCount} msg(s)
                              </Text>
                            </View>
                            {opt.isImportant && (
                              <View style={[styles.tagPill, { backgroundColor: colors.warningBg }]}>
                                <Text style={[styles.tagText, { color: colors.warningText }]}>★ IMP</Text>
                              </View>
                            )}
                            {opt.isFlushing && (
                              <View style={[styles.tagPill, { backgroundColor: colors.dangerBg }]}>
                                <Text style={[styles.tagText, { color: colors.dangerText }]}>🔥 FLUSH</Text>
                              </View>
                            )}
                            {isPicked && <Check size={16} color={colors.primary} />}
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                </View>
              )}

              <RNTextInput
                value={newRulePattern}
                onChangeText={(txt) => {
                  setNewRulePattern(txt);
                  setSelectedProviderKey(null);
                }}
                placeholder="Extension (e.g. JIOINF, PHONEPE, HDFCBK) or Phone #"
                placeholderTextColor={colors.textPlaceholder}
                autoCapitalize="characters"
                style={styles.modalInput}
              />
              <RNTextInput
                value={newRuleLabel}
                onChangeText={setNewRuleLabel}
                placeholder="Friendly Name (optional, e.g. Jio Recharge)"
                placeholderTextColor={colors.textPlaceholder}
                style={styles.modalInput}
              />

              <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                {(["extension", "exact"] as const).map((mt) => {
                  const active = newRuleMatchType === mt;
                  return (
                    <TouchableOpacity
                      key={mt}
                      style={[styles.modePill, active && styles.modePillActive]}
                      onPress={() => setNewRuleMatchType(mt)}
                    >
                      <Text style={[styles.modePillText, active && { color: colors.primary }]}>
                        {mt === "extension" ? "Match Extension (Any Prefix)" : "Exact Sender / Number"}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                <TouchableOpacity
                  style={[styles.addRuleBtn, { backgroundColor: colors.warning }]}
                  onPress={() => handleAddManualRule("important")}
                >
                  <Star size={15} color="#fff" fill="#fff" />
                  <Text style={styles.addRuleBtnText}>Add ★ Important</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.addRuleBtn, { backgroundColor: colors.danger }]}
                  onPress={() => handleAddManualRule("flushing")}
                >
                  <Flame size={15} color="#fff" />
                  <Text style={styles.addRuleBtnText}>Add 🔥 Flushing</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Quick Presets for Important Transactional Senders */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Quick 1-Tap ★ Important Presets</Text>
              <View style={styles.presetGrid}>
                {IMPORTANT_PRESETS.map((p) => {
                  const exists = importantSmsRules.some((r) => r.pattern === p.pattern);
                  return (
                    <TouchableOpacity
                      key={p.pattern}
                      style={[styles.presetChip, exists && styles.presetChipActive]}
                      onPress={() =>
                        exists
                          ? undefined
                          : addImportantSmsRule({
                              pattern: p.pattern,
                              label: p.label,
                              matchType: "extension",
                            })
                      }
                    >
                      {exists ? (
                        <Check size={13} color={colors.warningText} />
                      ) : (
                        <Plus size={13} color={colors.textSecondary} />
                      )}
                      <Text
                        style={[
                          styles.presetChipText,
                          exists && { color: colors.warningText, fontWeight: "700" },
                        ]}
                      >
                        {p.label} ({p.pattern})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Active Flushing Rules List */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>
                🔥 Flushing List ({flushingSmsRules.length})
              </Text>
              {flushingSmsRules.length === 0 ? (
                <Text style={styles.sectionSub}>
                  No Flushing rules yet. Add promotional senders like JIOINF to auto-delete within{" "}
                  {smsFlushDelayMinutes}m.
                </Text>
              ) : (
                flushingSmsRules.map((r: SmsRule) => (
                  <View key={r.id} style={styles.ruleItemRow}>
                    <Flame size={16} color={colors.danger} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ruleItemTitle}>{r.label}</Text>
                      <Text style={styles.ruleItemSub}>
                        Pattern: {r.pattern} · {r.matchType === "extension" ? "Extension" : "Exact"}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => removeFlushingSmsRule(r.id)}>
                      <X size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>

            {/* Active Important Rules List */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>
                ★ Important Protected List ({importantSmsRules.length})
              </Text>
              {importantSmsRules.length === 0 ? (
                <Text style={styles.sectionSub}>
                  No Important senders yet. Add PhonePe, banks, or numbers to protect them.
                </Text>
              ) : (
                importantSmsRules.map((r: SmsRule) => (
                  <View key={r.id} style={styles.ruleItemRow}>
                    <Star size={16} color={colors.warning} fill={colors.warning} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ruleItemTitle}>{r.label}</Text>
                      <Text style={styles.ruleItemSub}>
                        Pattern: {r.pattern} · {r.matchType === "extension" ? "Extension" : "Exact"}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => removeImportantSmsRule(r.id)}>
                      <X size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* ================= NEW SMS COMPOSE MODAL ================= */}
      <Modal
        visible={composeModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setComposeModalVisible(false)}
      >
        <View style={styles.composeOverlay}>
          <View style={styles.composeSheet}>
            <View style={styles.composeHeader}>
              <Text style={styles.modalTitle}>New SMS Message</Text>
              <TouchableOpacity onPress={() => setComposeModalVisible(false)}>
                <X size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <Divider />

            <RNTextInput
              value={composeAddress}
              onChangeText={setComposeAddress}
              placeholder="Recipient Phone Number"
              placeholderTextColor={colors.textPlaceholder}
              keyboardType="phone-pad"
              style={[styles.modalInput, { marginTop: 12 }]}
            />
            <RNTextInput
              value={composeBody}
              onChangeText={setComposeBody}
              placeholder="Type your SMS message..."
              placeholderTextColor={colors.textPlaceholder}
              multiline
              numberOfLines={4}
              style={[styles.modalInput, { minHeight: 100, textAlignVertical: "top" }]}
            />

            {simCards.length > 0 && (
              <View style={[styles.simRow, { marginTop: 6 }]}>
                {simCards.map((sim) => {
                  const active = sim.subscriptionId === selectedSimSubId;
                  return (
                    <TouchableOpacity
                      key={sim.subscriptionId}
                      style={[styles.simChip, active && styles.simChipActive]}
                      onPress={() => setSelectedSimSubId(sim.subscriptionId)}
                    >
                      <Text style={[styles.simChipText, active && { color: colors.primary }]}>
                        SIM {sim.simSlotIndex + 1}: {getSimDisplayLabel(sim)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <TouchableOpacity
              style={[styles.flushNowBtn, { backgroundColor: colors.primary, marginTop: 14 }]}
              onPress={handleSendNewSms}
              disabled={sendingReply}
            >
              <Send size={16} color="#fff" />
              <Text style={styles.flushNowBtnText}>
                {sendingReply ? "Sending..." : "Send SMS"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: AppColorPalette, isDark: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.bgCanvas,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 10,
      marginBottom: 8,
      backgroundColor: colors.bgCanvas,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    headerTitle: {
      fontSize: 24,
      fontWeight: "800",
      color: colors.textPrimary,
      letterSpacing: -0.4,
    },
    headerSubtitle: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 2,
    },
    headerActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    iconActionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 18,
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.border,
    },
    actionBtnLabel: {
      fontSize: 12,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    roundIconBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.border,
    },
    bannerCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginHorizontal: 14,
      marginBottom: 8,
      padding: 11,
      borderRadius: 12,
      borderWidth: 1,
    },
    bannerText: {
      flex: 1,
      fontSize: 12,
      fontWeight: "600",
      lineHeight: 16,
    },
    bannerBtn: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
    },
    bannerBtnText: {
      color: "#fff",
      fontSize: 12,
      fontWeight: "700",
    },
    searchWrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginHorizontal: 14,
      marginBottom: 8,
      paddingHorizontal: 12,
      paddingVertical: Platform.OS === "android" ? 4 : 9,
      borderRadius: 14,
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.border,
    },
    searchInput: {
      flex: 1,
      fontSize: 14,
      color: colors.textPrimary,
      paddingVertical: 6,
    },
    filterRow: {
      paddingHorizontal: 14,
      paddingBottom: 8,
      gap: 8,
    },
    filterChip: {
      paddingHorizontal: 13,
      paddingVertical: 7,
      borderRadius: 18,
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.border,
    },
    filterChipActive: {
      backgroundColor: colors.textPrimary,
      borderColor: colors.textPrimary,
    },
    filterChipText: {
      fontSize: 12,
      fontWeight: "700",
      color: colors.textSecondary,
    },
    filterChipTextActive: {
      color: colors.textInverse,
    },
    bulkBar: {
      marginHorizontal: 14,
      marginBottom: 6,
      padding: 12,
      borderRadius: 14,
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
    },
    bulkTopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    bulkTitle: {
      fontSize: 14,
      fontWeight: "800",
      color: colors.textPrimary,
    },
    bulkSmallBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.bgCardSubtle,
      borderWidth: 1,
      borderColor: colors.border,
    },
    bulkSmallBtnText: {
      fontSize: 12,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    bulkDeleteBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.danger,
    },
    bulkFlushBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.dangerBg,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
    },
    rowFlushBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: colors.dangerBg,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      alignSelf: "center",
    },
    rowFlushBtnActive: {
      backgroundColor: colors.danger,
      borderColor: colors.danger,
    },
    rowFlushBtnText: {
      fontSize: 11,
      fontWeight: "800",
      color: colors.dangerText,
    },
    bulkDeleteText: {
      color: "#fff",
      fontSize: 12,
      fontWeight: "700",
    },
    bulkProtectRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 8,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    bulkProtectLabel: {
      flex: 1,
      fontSize: 11,
      color: colors.textSecondary,
      marginRight: 8,
    },
    flushStrip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginHorizontal: 14,
      marginBottom: 4,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: colors.dangerBg,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
    },
    flushStripText: {
      flex: 1,
      fontSize: 12,
      fontWeight: "700",
      color: colors.dangerText,
    },
    threadCard: {
      flexDirection: "row",
      alignItems: "center",
      padding: 13,
      marginBottom: 10,
      borderRadius: 16,
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 12,
    },
    threadCardUnread: {
      borderColor: colors.primary,
      borderWidth: 1.5,
      backgroundColor: isDark ? "#0D1526" : "#EFF6FF",
    },
    threadCardSelected: {
      borderColor: colors.primary,
      borderWidth: 1.5,
    },
    checkboxWrap: {
      justifyContent: "center",
      alignItems: "center",
    },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: {
      fontSize: 17,
      fontWeight: "800",
    },
    threadBody: {
      flex: 1,
    },
    threadTopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    senderName: {
      flex: 1,
      fontSize: 15,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    timeText: {
      fontSize: 11,
      color: colors.textMuted,
    },
    badgeRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 6,
      marginTop: 3,
    },
    subAddress: {
      fontSize: 11,
      color: colors.textSecondary,
    },
    tagPill: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 6,
    },
    tagText: {
      fontSize: 10,
      fontWeight: "800",
    },
    previewRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 5,
    },
    previewText: {
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
      color: colors.textSecondary,
    },
    unreadBadge: {
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      paddingHorizontal: 6,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    unreadBadgeText: {
      color: "#fff",
      fontSize: 11,
      fontWeight: "800",
    },
    emptyWrap: {
      alignItems: "center",
      justifyContent: "center",
      paddingTop: 60,
      paddingHorizontal: 24,
      gap: 10,
    },
    emptyTitle: {
      fontSize: 17,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    emptySub: {
      fontSize: 13,
      textAlign: "center",
      color: colors.textSecondary,
      lineHeight: 19,
    },
    modalHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.bgCard,
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: "800",
      color: colors.textPrimary,
    },
    modalSub: {
      fontSize: 12,
      color: colors.textSecondary,
    },
    threadActionStrip: {
      flexDirection: "row",
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      backgroundColor: colors.bgCardSubtle,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    senderRuleBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 10,
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.border,
    },
    senderRuleBtnText: {
      fontSize: 12,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    bubbleWrap: {
      maxWidth: "84%",
    },
    bubble: {
      paddingHorizontal: 13,
      paddingVertical: 10,
      borderRadius: 16,
    },
    bubbleInbox: {
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.border,
      borderTopLeftRadius: 4,
    },
    bubbleSent: {
      backgroundColor: colors.primary,
      borderTopRightRadius: 4,
    },
    bubbleText: {
      fontSize: 14,
      lineHeight: 20,
      color: colors.textPrimary,
    },
    bubbleMeta: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: 10,
      marginTop: 6,
    },
    bubbleTime: {
      fontSize: 10,
      color: colors.textMuted,
    },
    bubbleCountdown: {
      fontSize: 10,
      fontWeight: "800",
      color: colors.danger,
    },
    composerContainer: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.bgCard,
    },
    simRow: {
      flexDirection: "row",
      gap: 8,
      marginBottom: 8,
    },
    simChip: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: colors.bgCardSubtle,
      borderWidth: 1,
      borderColor: colors.border,
    },
    simChipActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primaryLight,
    },
    simChipText: {
      fontSize: 11,
      fontWeight: "700",
      color: colors.textSecondary,
    },
    composerInputRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 8,
    },
    replyInput: {
      flex: 1,
      minHeight: 40,
      maxHeight: 110,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 20,
      backgroundColor: colors.bgInput,
      borderWidth: 1,
      borderColor: colors.borderInput,
      color: colors.textPrimary,
      fontSize: 14,
    },
    sendBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    sectionCard: {
      padding: 14,
      borderRadius: 16,
      backgroundColor: colors.bgCard,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 8,
    },
    sectionTitle: {
      fontSize: 15,
      fontWeight: "800",
      color: colors.textPrimary,
    },
    sectionSub: {
      fontSize: 12,
      color: colors.textSecondary,
      lineHeight: 17,
    },
    delayRow: {
      flexDirection: "row",
      gap: 8,
      marginTop: 4,
    },
    delayChip: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 10,
      alignItems: "center",
      backgroundColor: colors.bgCardSubtle,
      borderWidth: 1,
      borderColor: colors.border,
    },
    delayChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    delayChipText: {
      fontSize: 13,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    flushNowBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      marginTop: 6,
      paddingVertical: 11,
      borderRadius: 12,
      backgroundColor: colors.danger,
    },
    flushNowBtnText: {
      color: "#fff",
      fontSize: 13,
      fontWeight: "800",
    },
    modalInput: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: colors.bgInput,
      borderWidth: 1,
      borderColor: colors.borderInput,
      color: colors.textPrimary,
      fontSize: 14,
    },
    dropdownTrigger: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: colors.bgCardSubtle,
      borderWidth: 1,
      borderColor: colors.borderInput,
    },
    dropdownTriggerLabel: {
      fontSize: 13.5,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    dropdownTriggerSub: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 2,
    },
    dropdownMenu: {
      borderRadius: 12,
      backgroundColor: colors.bgInput,
      borderWidth: 1,
      borderColor: colors.borderInput,
      overflow: "hidden",
    },
    dropdownSearchRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.bgCardSubtle,
    },
    dropdownSearchInput: {
      flex: 1,
      fontSize: 13,
      color: colors.textPrimary,
      paddingVertical: 4,
    },
    dropdownScroll: {
      maxHeight: 220,
    },
    dropdownEmptyText: {
      padding: 14,
      textAlign: "center",
      fontSize: 12,
      color: colors.textMuted,
    },
    dropdownItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    dropdownItemActive: {
      backgroundColor: colors.primaryLight,
    },
    dropdownItemTitle: {
      fontSize: 13.5,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    dropdownItemSub: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
    modePill: {
      flex: 1,
      paddingVertical: 8,
      paddingHorizontal: 8,
      borderRadius: 8,
      alignItems: "center",
      backgroundColor: colors.bgCardSubtle,
      borderWidth: 1,
      borderColor: colors.border,
    },
    modePillActive: {
      backgroundColor: colors.primaryLight,
      borderColor: colors.primary,
    },
    modePillText: {
      fontSize: 11,
      fontWeight: "700",
      color: colors.textSecondary,
    },
    addRuleBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 10,
      borderRadius: 10,
    },
    addRuleBtnText: {
      color: "#fff",
      fontSize: 13,
      fontWeight: "800",
    },
    presetGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginTop: 4,
    },
    presetChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.bgCardSubtle,
      borderWidth: 1,
      borderColor: colors.border,
    },
    presetChipActive: {
      backgroundColor: colors.warningBg,
      borderColor: colors.warningBorder,
    },
    presetChipText: {
      fontSize: 11,
      color: colors.textPrimary,
    },
    ruleItemRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 9,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    ruleItemTitle: {
      fontSize: 14,
      fontWeight: "700",
      color: colors.textPrimary,
    },
    ruleItemSub: {
      fontSize: 11,
      color: colors.textSecondary,
    },
    composeOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.45)",
      justifyContent: "flex-end",
    },
    composeSheet: {
      backgroundColor: colors.bgCard,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      borderTopWidth: 1,
      borderLeftWidth: 1,
      borderRightWidth: 1,
      borderColor: colors.border,
      padding: 18,
      paddingBottom: 28,
      gap: 8,
    },
    composeHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 8,
    },
  });
