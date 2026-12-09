import React, {
  memo,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Animated,
  Easing,
  FlatList,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TextInput as RNTextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Button, Card, Divider, Switch, Text, TextInput } from "react-native-paper";
import { useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  ChevronDown,
  ChevronUp,
  Clock,
  Delete,
  ExternalLink,
  FileText,
  GripHorizontal,
  Menu,
  MessageSquare,
  Mic,
  Phone,
  PhoneCall,
  PhoneMissed,
  RefreshCcw,
  Repeat,
  Send,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  UserPlus,
  X,
  Zap,
} from "lucide-react-native";
import { AppContext, Contact, SpeedDialEntry } from "../context/AppContext";
import {
  buildT9ContactIndex,
  CallLogEntry,
  ensureDialerPermissions,
  formatCallDuration,
  formatCallTimestamp,
  formatRelativeCallTime,
  getAvatarColor,
  IndexedT9Contact,
  searchT9Index,
  triggerKeyHaptic,
} from "../services/callService";
import { sendTheSms, SimCardInfo } from "../services/smsService";
import { useAppTheme } from "../theme/theme";

const DIALPAD_KEYS: Array<{ digit: string; letters: string }> = [
  { digit: "1", letters: "oo" },
  { digit: "2", letters: "ABC" },
  { digit: "3", letters: "DEF" },
  { digit: "4", letters: "GHI" },
  { digit: "5", letters: "JKL" },
  { digit: "6", letters: "MNO" },
  { digit: "7", letters: "PQRS" },
  { digit: "8", letters: "TUV" },
  { digit: "9", letters: "WXYZ" },
  { digit: "*", letters: "" },
  { digit: "0", letters: "+" },
  { digit: "#", letters: "" },
];

type FilterTab = "all" | "missed" | "incoming" | "outgoing" | "favorites";

type DialerPalette = {
  isDark: boolean;
  bg: string;
  surface: string;
  surfaceElevated: string;
  keyBg: string;
  keyPressed: string;
  pillActiveBg: string;
  pillActiveText: string;
  chipBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentOperator: string;
  callBtnBg: string;
  callBtnText: string;
  keypadFabBg: string;
  keypadFabIcon: string;
  divider: string;
  missedColor: string;
  incomingColor: string;
  outgoingColor: string;
};

function getDialerPalette(isDark: boolean): DialerPalette {
  if (isDark) {
    return {
      isDark: true,
      bg: "#000000",
      surface: "#0A0A0A",
      surfaceElevated: "#121212",
      keyBg: "#0F0F0F",
      keyPressed: "#262626",
      pillActiveBg: "#FFFFFF",
      pillActiveText: "#000000",
      chipBorder: "rgba(255, 255, 255, 0.6)",
      textPrimary: "#FFFFFF",
      textSecondary: "#E4E4E7",
      textMuted: "#A1A1AA",
      accentOperator: "#60A5FA",
      callBtnBg: "#22C55E",
      callBtnText: "#000000",
      keypadFabBg: "#FFFFFF",
      keypadFabIcon: "#000000",
      divider: "rgba(255, 255, 255, 0.3)",
      missedColor: "#F87171",
      incomingColor: "#34D399",
      outgoingColor: "#E4E4E7",
    };
  }
  return {
    isDark: false,
    bg: "#FFFFFF",
    surface: "#FFFFFF",
    surfaceElevated: "#F4F4F5",
    keyBg: "#F4F4F5",
    keyPressed: "#E4E4E7",
    pillActiveBg: "#000000",
    pillActiveText: "#FFFFFF",
    chipBorder: "rgba(0, 0, 0, 0.35)",
    textPrimary: "#000000",
    textSecondary: "#18181B",
    textMuted: "#52525B",
    accentOperator: "#2563EB",
    callBtnBg: "#16A34A",
    callBtnText: "#FFFFFF",
    keypadFabBg: "#000000",
    keypadFabIcon: "#FFFFFF",
    divider: "rgba(0, 0, 0, 0.22)",
    missedColor: "#DC2626",
    incomingColor: "#16A34A",
    outgoingColor: "#3F3F46",
  };
}

type GroupedCallRow = {
  id: string;
  entry: CallLogEntry;
  count: number;
};

type CallListRow =
  | { kind: "header"; id: string; title: string }
  | { kind: "call"; id: string; group: GroupedCallRow };

function getDaySectionKey(timestamp: number): string {
  if (!timestamp) return "earlier";
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return "earlier";
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function getDaySectionTitle(timestamp: number): string {
  if (!timestamp) return "Earlier";
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return "Earlier";

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const yestKey = `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`;
  const itemKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  if (itemKey === todayKey) return "Today";
  if (itemKey === yestKey) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

type DialpadSheetProps = {
  visible: boolean;
  palette: DialerPalette;
  incomingDialNumber?: string;
  incomingDialNonce: number;
  selectedSim: SimCardInfo;
  simCards: SimCardInfo[];
  contacts: Contact[];
  t9Index: Array<IndexedT9Contact<Contact>>;
  contactByLast10: Map<string, Contact>;
  speedDial: Record<string, SpeedDialEntry>;
  getSimOperator: (sim: SimCardInfo) => string;
  onCycleSim: () => void;
  onClose: () => void;
  onPlaceCall: (numToCall: string, simIdOrSlot?: number) => void;
  onRequestCallWithSim: (numToCall: string, contactName?: string) => void;
  onOpenSimPicker: (numToCall: string, contactName?: string) => void;
  onOpenAutoCaller: (numToCall: string, contactName?: string) => void;
  onTriggerSpeedDial: (digit: string) => void;
  onRedialLast: (simIdOrSlot?: number) => string | undefined;
  onSaveContact: (number: string) => void;
  onQuickSms: (number: string, name?: string) => void;
  topInset: number;
};

const DialpadSheet = memo(function DialpadSheet({
  visible,
  palette: p,
  incomingDialNumber,
  incomingDialNonce,
  selectedSim,
  simCards,
  contacts,
  t9Index,
  contactByLast10,
  speedDial,
  getSimOperator,
  onCycleSim,
  onClose,
  onPlaceCall,
  onRequestCallWithSim,
  onOpenSimPicker,
  onOpenAutoCaller,
  onTriggerSpeedDial,
  onRedialLast,
  onSaveContact,
  onQuickSms,
  topInset,
}: DialpadSheetProps) {
  const [rendered, setRendered] = useState(visible);
  const [dialNumber, setDialNumber] = useState(incomingDialNumber || "");
  const deferredDial = useDeferredValue(dialNumber);
  const dialLengthRef = useRef(dialNumber.length);
  dialLengthRef.current = dialNumber.length;
  const backspaceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backspaceIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const slideAnim = useRef(new Animated.Value(visible ? 0 : 620)).current;
  const backdropAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;

  useEffect(() => {
    if (visible) {
      setRendered(true);
      Animated.parallel([
        Animated.spring(slideAnim, {
          toValue: 0,
          damping: 25,
          stiffness: 270,
          mass: 0.85,
          useNativeDriver: true,
        }),
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (rendered) {
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: 620,
          duration: 180,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setRendered(false);
      });
    }
  }, [visible, rendered, slideAnim, backdropAnim]);

  useEffect(() => {
    if (incomingDialNumber !== undefined && incomingDialNonce > 0) {
      setDialNumber(incomingDialNumber);
    }
  }, [incomingDialNumber, incomingDialNonce]);

  const stopBackspaceRepeat = useCallback(() => {
    if (backspaceTimerRef.current) {
      clearTimeout(backspaceTimerRef.current);
      backspaceTimerRef.current = null;
    }
    if (backspaceIntervalRef.current) {
      clearInterval(backspaceIntervalRef.current);
      backspaceIntervalRef.current = null;
    }
  }, []);

  useEffect(() => stopBackspaceRepeat, [stopBackspaceRepeat]);

  useEffect(() => {
    if (dialNumber.length === 0 || !visible) {
      stopBackspaceRepeat();
    }
  }, [dialNumber.length, visible, stopBackspaceRepeat]);

  const handleDigitPressIn = useCallback(
    (digit: string) => {
      stopBackspaceRepeat();
      triggerKeyHaptic(18);
      setDialNumber((prev) => prev + digit);
    },
    [stopBackspaceRepeat]
  );

  const handleDigitLongPress = useCallback(
    (digit: string) => {
      if (digit === "0") {
        stopBackspaceRepeat();
        triggerKeyHaptic(24);
        setDialNumber((prev) =>
          prev.endsWith("0") ? prev.slice(0, -1) + "+" : prev + "+"
        );
        return;
      }
      if (digit >= "2" && digit <= "9") {
        stopBackspaceRepeat();
        triggerKeyHaptic(28);
        setDialNumber((prev) => (prev.endsWith(digit) ? prev.slice(0, -1) : prev));
        onTriggerSpeedDial(digit);
      }
    },
    [stopBackspaceRepeat, onTriggerSpeedDial]
  );

  const handleBackspacePressIn = useCallback(() => {
    if (dialLengthRef.current === 0) return;
    triggerKeyHaptic(18);
    setDialNumber((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
    stopBackspaceRepeat();
    backspaceTimerRef.current = setTimeout(() => {
      backspaceIntervalRef.current = setInterval(() => {
        if (dialLengthRef.current > 0) {
          triggerKeyHaptic(14);
          setDialNumber((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
        } else {
          stopBackspaceRepeat();
        }
      }, 65);
    }, 360);
  }, [stopBackspaceRepeat]);

  // Suggested list: shows live T9 matches while typing, or top Suggested contacts when empty (just like screenshot 1)
  const suggestedList = useMemo(() => {
    if (!deferredDial.trim()) {
      const favs = contacts.filter((c) => c.favorite && !c.blocked);
      const others = contacts.filter((c) => !c.favorite && !c.blocked);
      return [...favs, ...others].slice(0, 12);
    }
    return searchT9Index(deferredDial, t9Index, 12);
  }, [deferredDial, contacts, t9Index]);

  const dialExactContact = useMemo(() => {
    const clean = deferredDial.replace(/[^0-9]/g, "").slice(-10);
    if (clean.length < 7) return undefined;
    return contactByLast10.get(clean);
  }, [deferredDial, contactByLast10]);

  const handleCallTap = useCallback(() => {
    triggerKeyHaptic(22);
    const target = dialNumber.trim();
    if (!target) {
      const last = onRedialLast(selectedSim.subscriptionId);
      if (last) setDialNumber(last);
      return;
    }
    onRequestCallWithSim(target, dialExactContact?.name);
  }, [dialNumber, onRequestCallWithSim, onRedialLast, selectedSim.subscriptionId, dialExactContact]);

  const handleCallLongPress = useCallback(() => {
    triggerKeyHaptic(28);
    const target = dialNumber.trim() || onRedialLast(selectedSim.subscriptionId) || "";
    if (target) {
      onOpenSimPicker(target, dialExactContact?.name);
    }
  }, [dialNumber, onRedialLast, selectedSim.subscriptionId, onOpenSimPicker, dialExactContact]);

  if (!rendered) return null;

  const displayFontSize =
    dialNumber.length > 16 ? 21 : dialNumber.length > 12 ? 25 : 29;

  return (
    <View style={styles.dialpadOverlayContainer} pointerEvents="box-none">
      {/* Full-screen backdrop matching screenshot 1 */}
      <Animated.View
        style={[
          styles.dialpadBackdrop,
          { backgroundColor: p.bg, opacity: backdropAnim },
        ]}
        pointerEvents={visible ? "auto" : "none"}
      />

      <Animated.View
        style={[
          styles.dialpadFullWrapper,
          { transform: [{ translateY: slideAnim }] },
        ]}
      >
        {/* Top Suggested Contacts Area (exact Screenshot 1 stacked card list) */}
        <View style={[styles.suggestedSection, { paddingTop: Math.max(topInset, 8) + 8 }]}>
          <View style={styles.suggestedHeaderRow}>
            <Text style={[styles.suggestedTitle, { color: p.textSecondary }]}>
              {deferredDial.trim() ? `T9 Matches (${suggestedList.length})` : "Suggested"}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <TouchableOpacity
                onPress={() => {
                  triggerKeyHaptic(16);
                  onOpenAutoCaller(dialNumber.trim(), dialExactContact?.name);
                }}
                style={[styles.keypadHeaderPill, { backgroundColor: p.surface }]}
              >
                <Repeat size={13} color={p.accentOperator} />
                <Text style={[styles.keypadHeaderPillText, { color: p.textPrimary }]}>
                  Auto Call
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  triggerKeyHaptic(15);
                  onClose();
                }}
                hitSlop={10}
                style={{ padding: 4 }}
              >
                <ChevronDown size={20} color={p.textMuted} />
              </TouchableOpacity>
            </View>
          </View>

          <FlatList
            data={suggestedList}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 8 }}
            renderItem={({ item, index }) => {
              const avatarBg = getAvatarColor(item.name || item.number);
              const isFirst = index === 0;
              const isLast = index === suggestedList.length - 1;
              return (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => {
                    triggerKeyHaptic(16);
                    setDialNumber(item.number);
                  }}
                  style={[
                    styles.suggestedCard,
                    { backgroundColor: p.surface },
                    isFirst && { borderTopLeftRadius: 16, borderTopRightRadius: 16 },
                    isLast && { borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
                  ]}
                >
                  <View style={[styles.suggestedAvatar, { backgroundColor: avatarBg }]}>
                    <Text style={styles.suggestedAvatarText}>
                      {(item.name || "?")[0].toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text
                      style={[styles.suggestedName, { color: p.textPrimary }]}
                      numberOfLines={1}
                    >
                      {item.name}
                    </Text>
                    <Text
                      style={[styles.suggestedNum, { color: p.textMuted }]}
                      numberOfLines={1}
                    >
                      Mobile {item.number}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={{ padding: 8 }}
                    onPress={() => {
                      triggerKeyHaptic(22);
                      onRequestCallWithSim(item.number, item.name);
                    }}
                    onLongPress={() => {
                      triggerKeyHaptic(26);
                      onOpenSimPicker(item.number, item.name);
                    }}
                  >
                    <Phone size={19} color={p.textSecondary} />
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <View style={{ paddingVertical: 20, alignItems: "center" }}>
                {dialNumber.replace(/[^0-9]/g, "").length >= 4 ? (
                  <TouchableOpacity
                    onPress={() => onSaveContact(dialNumber)}
                    style={[styles.saveChipBtn, { backgroundColor: p.pillActiveBg }]}
                  >
                    <UserPlus size={15} color={p.pillActiveText} />
                    <Text style={[styles.saveChipText, { color: p.pillActiveText }]}>
                      Save {dialNumber} as new contact
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={{ fontSize: 12.5, color: p.textMuted }}>
                    No matching contacts
                  </Text>
                )}
              </View>
            }
          />
        </View>

        {/* Bottom Keypad Surface (exact Screenshot 1 rounded top tray + oval pill keys + green Call pill) */}
        <View
          style={[
            styles.keypadSheet,
            { backgroundColor: p.surfaceElevated, borderColor: p.chipBorder },
          ]}
        >
          {/* Dialed Number + Backspace Row */}
          <View style={styles.dialDisplayRow}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              {dialNumber ? (
                <>
                  <Text
                    style={[
                      styles.dialDisplayText,
                      { fontSize: displayFontSize, color: p.textPrimary },
                    ]}
                    numberOfLines={1}
                  >
                    {dialNumber}
                  </Text>
                  {dialExactContact ? (
                    <Text style={{ fontSize: 12, fontWeight: "600", color: p.incomingColor }}>
                      {dialExactContact.name}
                    </Text>
                  ) : dialNumber.replace(/[^0-9]/g, "").length >= 4 ? (
                    <TouchableOpacity onPress={() => onSaveContact(dialNumber)}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: p.accentOperator }}>
                        + Add to contacts
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : (
                <TouchableOpacity
                  onPress={onCycleSim}
                  onLongPress={() => onOpenSimPicker(onRedialLast(selectedSim.subscriptionId) || "")}
                  activeOpacity={0.75}
                  style={styles.inlineSimSelector}
                >
                  <Smartphone size={13} color={p.accentOperator} />
                  <Text style={[styles.inlineSimText, { color: p.textSecondary }]}>
                    SIM {selectedSim.simSlotIndex + 1} • {getSimOperator(selectedSim)}
                    {simCards.length >= 2 ? " • Hold 2-9 Speed Dial" : " • Hold 2-9 Speed Dial"}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <Pressable
              style={({ pressed }) => [
                styles.backspaceBtn,
                dialNumber.length === 0 && { opacity: 0.4 },
                pressed && dialNumber.length > 0 && { opacity: 0.65 },
              ]}
              onPressIn={handleBackspacePressIn}
              onPressOut={stopBackspaceRepeat}
              hitSlop={12}
            >
              <Delete size={22} color={p.textSecondary} />
            </Pressable>
          </View>

          {/* 3x4 Material Oval/Pill Floating Keys */}
          <View style={styles.keypadGrid}>
            {DIALPAD_KEYS.map((k) => {
              const sd = k.digit >= "2" && k.digit <= "9" ? speedDial[k.digit] : undefined;
              const sdShort = sd
                ? (sd.name ? sd.name.split(" ")[0] : sd.number.slice(-4)).slice(0, 6)
                : "";
              return (
                <Pressable
                  key={k.digit}
                  style={({ pressed }) => [
                    styles.keypadKey,
                    {
                      backgroundColor: pressed ? p.keyPressed : p.keyBg,
                      borderColor: p.divider,
                    },
                    pressed && styles.keypadKeyPressed,
                  ]}
                  onPressIn={() => handleDigitPressIn(k.digit)}
                  onLongPress={
                    k.digit === "0" || (k.digit >= "2" && k.digit <= "9")
                      ? () => handleDigitLongPress(k.digit)
                      : undefined
                  }
                  delayLongPress={420}
                >
                  <Text style={[styles.keypadDigit, { color: p.textPrimary }]}>
                    {k.digit}
                  </Text>
                  {sd ? (
                    <Text
                      style={[styles.keypadLetters, { color: p.accentOperator, letterSpacing: 0.2 }]}
                      numberOfLines={1}
                    >
                      ★ {sdShort}
                    </Text>
                  ) : k.letters ? (
                    <Text style={[styles.keypadLetters, { color: p.textMuted }]}>
                      {k.letters}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          {/* Bottom Centered Green Call Pill (with subtle SMS & SIM picker flanks) */}
          <View style={styles.dialBottomActionBar}>
            <View style={{ width: 64, alignItems: "flex-start" }}>
              {dialNumber.trim().length > 0 && (
                <TouchableOpacity
                  style={[styles.miniCircleAction, { backgroundColor: p.keyBg }]}
                  onPress={() => {
                    triggerKeyHaptic(18);
                    onQuickSms(dialNumber, dialExactContact?.name);
                  }}
                >
                  <MessageSquare size={18} color={p.textPrimary} />
                </TouchableOpacity>
              )}
            </View>

            <Pressable
              style={({ pressed }) => [
                styles.greenCallPill,
                { backgroundColor: p.callBtnBg },
                pressed && { opacity: 0.85 },
              ]}
              onPress={handleCallTap}
              onLongPress={handleCallLongPress}
              delayLongPress={380}
            >
              <Phone size={19} color={p.callBtnText} fill={p.callBtnText} />
              <Text style={[styles.greenCallPillText, { color: p.callBtnText }]}>
                Call
              </Text>
            </Pressable>

            <View style={{ width: 64, alignItems: "flex-end" }}>
              {simCards.length >= 2 && (
                <Pressable
                  onPress={onCycleSim}
                  onLongPress={handleCallLongPress}
                  style={[styles.simMiniPill, { backgroundColor: p.keyBg }]}
                >
                  <Text style={[styles.simMiniPillText, { color: p.accentOperator }]}>
                    SIM {selectedSim.simSlotIndex + 1}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>
      </Animated.View>
    </View>
  );
});

export default function DialerScreen({ navigation, route }: { navigation?: any; route?: any }) {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { isDark, colors } = useAppTheme();
  const p = useMemo(() => getDialerPalette(isDark), [isDark]);

  const {
    callLogs,
    callLogsLoading,
    callLogsPermissionGranted,
    isDefaultDialer,
    promptDefaultDialer,
    isCallScreeningEnabled,
    promptCallScreening,
    speedDial,
    setSpeedDialSlot,
    autoCallerStatus,
    startAutoCaller,
    stopAutoCaller,
    refreshCallLogs,
    placeCall,
    deleteCallHistoryItem,
    contacts,
    simCards,
    setSelectedSimId,
    getSelectedSim,
    getSimOperator,
    getSimPhoneNumber,
    blockContact,
    unblockContact,
    blockSpamContact,
    unblockSpamContact,
    addManualContact,
    addLog,
    incrementQuota,
    replaceTags,
    automations,
  } = useContext(AppContext);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [favouritesExpanded, setFavouritesExpanded] = useState(true);
  const [dialpadOpen, setDialpadOpen] = useState(false);
  const [defaultBannerDismissed, setDefaultBannerDismissed] = useState(false);
  const [incomingDialNumber, setIncomingDialNumber] = useState<string | undefined>(
    undefined
  );
  const [incomingDialNonce, setIncomingDialNonce] = useState(0);

  // Per-Call SIM Picker state
  const [askSimEveryCall, setAskSimEveryCall] = useState(false);
  const [simPickerTarget, setSimPickerTarget] = useState<{
    number: string;
    name?: string;
  } | null>(null);

  // Speed Dial (2-9) Management & Assign state
  const [speedDialModalVisible, setSpeedDialModalVisible] = useState(false);
  const [assignSpeedDigit, setAssignSpeedDigit] = useState<string | null>(null);
  const [speedDialSearch, setSpeedDialSearch] = useState("");

  // Auto Caller Modal state (e.g. call 9 times after 1m each call)
  const [autoCallerModalVisible, setAutoCallerModalVisible] = useState(false);
  const [autoTargetNumber, setAutoTargetNumber] = useState("");
  const [autoTargetName, setAutoTargetName] = useState("");
  const [autoTotalCalls, setAutoTotalCalls] = useState("9");
  const [autoIntervalValue, setAutoIntervalValue] = useState("1");
  const [autoIntervalUnit, setAutoIntervalUnit] = useState<"sec" | "min">("min");
  const [autoSimId, setAutoSimId] = useState<number>(automations.selectedSimId);
  const [autoStopOnAnswer, setAutoStopOnAnswer] = useState(false);

  // Call Detail Modal State
  const [selectedCall, setSelectedCall] = useState<CallLogEntry | null>(null);

  // Quick Save Contact Modal State
  const [saveContactVisible, setSaveContactVisible] = useState(false);
  const [saveContactNumber, setSaveContactNumber] = useState("");
  const [saveContactName, setSaveContactName] = useState("");

  // Quick SMS Modal State
  const [quickSmsVisible, setQuickSmsVisible] = useState(false);
  const [quickSmsNumber, setQuickSmsNumber] = useState("");
  const [quickSmsName, setQuickSmsName] = useState<string | undefined>(undefined);
  const [quickSmsBody, setQuickSmsBody] = useState("");
  const [quickSmsSending, setQuickSmsSending] = useState(false);

  const selectedSim = getSelectedSim();

  useEffect(() => {
    const initDialer = async () => {
      await ensureDialerPermissions();
      await refreshCallLogs(true);
    };
    initDialer();
  }, []);

  // Close Keypad cleanly if user switches tab (e.g. clicking Home)
  useEffect(() => {
    if (!navigation) return;
    const unsubBlur = navigation.addListener("blur", () => {
      setDialpadOpen(false);
    });
    return unsubBlur;
  }, [navigation]);

  useEffect(() => {
    const incomingDial = route?.params?.dialNumber;
    if (incomingDial) {
      setIncomingDialNumber(String(incomingDial).replace(/[^0-9+*#,;]/g, ""));
      setIncomingDialNonce((n) => n + 1);
      setDialpadOpen(true);
    }
  }, [route?.params?.dialNumber]);

  const contactByLast10 = useMemo(() => {
    const map = new Map<string, Contact>();
    for (const c of contacts) {
      const clean = c.number.replace(/[^0-9]/g, "").slice(-10);
      if (clean && !map.has(clean)) {
        map.set(clean, c);
      }
    }
    return map;
  }, [contacts]);

  const t9Index = useMemo(() => buildT9ContactIndex(contacts), [contacts]);

  const favoriteContacts = useMemo(() => {
    const favs = contacts.filter((c) => c.favorite && !c.blocked);
    if (favs.length > 0) return favs;
    return contacts.filter((c) => !c.blocked).slice(0, 8);
  }, [contacts]);

  const missedCount = useMemo(
    () => callLogs.filter((c) => c.type === "MISSED" || c.type === "REJECTED").length,
    [callLogs]
  );

  const spamCount = useMemo(
    () => contacts.filter((c) => c.callBlocked).length,
    [contacts]
  );

  // Also search saved contacts directly when typing in the top search bar
  const matchingContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const qDigits = q.replace(/[^0-9]/g, "");
    return contacts
      .filter((c) => {
        const nameHit = c.name.toLowerCase().includes(q);
        const numHit = qDigits
          ? c.number.replace(/[^0-9]/g, "").includes(qDigits)
          : c.number.includes(q);
        return nameHit || numHit;
      })
      .slice(0, 8);
  }, [contacts, searchQuery]);

  const speedDialPickContacts = useMemo(() => {
    const q = speedDialSearch.trim().toLowerCase();
    const qDigits = q.replace(/[^0-9]/g, "");
    const base = contacts.filter((c) => !c.callBlocked);
    if (!q) return base.slice(0, 40);
    return base
      .filter((c) => {
        const n = c.name.toLowerCase().includes(q);
        const pNum = qDigits
          ? c.number.replace(/[^0-9]/g, "").includes(qDigits)
          : c.number.includes(q);
        return n || pNum;
      })
      .slice(0, 40);
  }, [contacts, speedDialSearch]);

  const filteredCalls = useMemo(() => {
    let list = callLogs;

    if (filterTab === "missed") {
      list = list.filter((c) => c.type === "MISSED" || c.type === "REJECTED");
    } else if (filterTab === "incoming") {
      list = list.filter((c) => c.type === "INCOMING");
    } else if (filterTab === "outgoing") {
      list = list.filter((c) => c.type === "OUTGOING");
    } else if (filterTab === "favorites") {
      const favNums = new Set(
        favoriteContacts.map((c) => c.number.replace(/[^0-9]/g, "").slice(-10))
      );
      list = list.filter((c) => {
        const clean = (c.number || "").replace(/[^0-9]/g, "").slice(-10);
        return clean && favNums.has(clean);
      });
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const qDigits = q.replace(/[^0-9]/g, "");
      list = list.filter((c) => {
        const nameMatch = (c.contactName || c.cachedName || "")
          .toLowerCase()
          .includes(q);
        const numMatch = qDigits
          ? (c.number || "").replace(/[^0-9]/g, "").includes(qDigits)
          : (c.number || "").toLowerCase().includes(q);
        return nameMatch || numMatch;
      });
    }

    return list;
  }, [callLogs, filterTab, searchQuery, favoriteContacts]);

  // Group consecutive same-number calls on the same day into clean "(count)" rows
  const sectionedRows = useMemo<CallListRow[]>(() => {
    const rows: CallListRow[] = [];
    let lastDayKey = "";
    let currentGroup: GroupedCallRow | null = null;

    for (const entry of filteredCalls) {
      const dayKey = getDaySectionKey(entry.timestamp);
      const numKey = (entry.number || "").replace(/[^0-9]/g, "").slice(-10) || entry.id;

      if (dayKey !== lastDayKey) {
        if (currentGroup) {
          rows.push({ kind: "call", id: currentGroup.id, group: currentGroup });
          currentGroup = null;
        }
        lastDayKey = dayKey;
        const title = getDaySectionTitle(entry.timestamp);
        rows.push({ kind: "header", id: `hdr_${dayKey}`, title });
      }

      if (
        currentGroup &&
        ((currentGroup.entry.number || "").replace(/[^0-9]/g, "").slice(-10) ||
          currentGroup.entry.id) === numKey
      ) {
        currentGroup.count += 1;
      } else {
        if (currentGroup) {
          rows.push({ kind: "call", id: currentGroup.id, group: currentGroup });
        }
        currentGroup = {
          id: entry.id,
          entry,
          count: 1,
        };
      }
    }

    if (currentGroup) {
      rows.push({ kind: "call", id: currentGroup.id, group: currentGroup });
    }

    return rows;
  }, [filteredCalls]);

  const handleGrantPermissions = useCallback(async () => {
    const res = await ensureDialerPermissions();
    if (res.canReadCallLog) {
      await refreshCallLogs(false);
    } else {
      Alert.alert(
        "Permission Needed",
        "Please enable Phone & Call Log permissions in Settings to view call history and place direct calls.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Open Settings", onPress: () => Linking.openSettings() },
        ]
      );
    }
  }, [refreshCallLogs]);

  const handlePlaceDialCall = useCallback(
    async (numToCall: string, simIdOrSlot?: number) => {
      const target = numToCall.trim();
      if (!target) return;
      await placeCall(target, simIdOrSlot);
    },
    [placeCall]
  );

  const handleOpenSimPicker = useCallback(
    (numToCall: string, contactName?: string) => {
      const clean = numToCall.trim();
      if (!clean) return;
      setSimPickerTarget({ number: clean, name: contactName });
    },
    []
  );

  const handleRequestCallWithSim = useCallback(
    (numToCall: string, contactName?: string) => {
      const target = numToCall.trim();
      if (!target) return;
      if (askSimEveryCall && simCards.length >= 2) {
        setSimPickerTarget({ number: target, name: contactName });
      } else {
        handlePlaceDialCall(target, selectedSim.subscriptionId);
      }
    },
    [askSimEveryCall, simCards.length, handlePlaceDialCall, selectedSim.subscriptionId]
  );

  const handleTriggerSpeedDial = useCallback(
    (digit: string) => {
      const entry = speedDial[digit];
      if (entry && entry.number) {
        handleRequestCallWithSim(entry.number, entry.name);
      } else {
        setSpeedDialSearch("");
        setAssignSpeedDigit(digit);
      }
    },
    [speedDial, handleRequestCallWithSim]
  );

  const openAutoCallerModal = useCallback(
    (prefillNumber: string = "", prefillName: string = "") => {
      setAutoTargetNumber(prefillNumber);
      setAutoTargetName(prefillName);
      setAutoSimId(selectedSim.subscriptionId);
      setAutoCallerModalVisible(true);
    },
    [selectedSim.subscriptionId]
  );

  const handleStartAutoCaller = async () => {
    const cleanNum = autoTargetNumber.replace(/[^0-9+*#,;]/g, "").trim();
    if (cleanNum.length < 3) {
      Alert.alert("Invalid Number", "Enter a valid phone number to auto-call.");
      return;
    }
    const calls = Math.max(1, Math.min(100, parseInt(autoTotalCalls, 10) || 9));
    const rawVal = Math.max(1, parseInt(autoIntervalValue, 10) || 1);
    const intervalSec = autoIntervalUnit === "min" ? rawVal * 60 : rawVal;

    const status = await startAutoCaller({
      phoneNumber: cleanNum,
      contactName: autoTargetName.trim() || undefined,
      totalCalls: calls,
      intervalSec: Math.max(5, intervalSec),
      simIdOrSlot: autoSimId,
      stopOnAnswer: autoStopOnAnswer,
    });
    if (status) {
      setAutoCallerModalVisible(false);
    } else {
      Alert.alert(
        "Permission Needed",
        "Please allow Phone permission to start automated redialing."
      );
    }
  };

  const handleRedialLast = useCallback((): string | undefined => {
    const lastOutgoing = callLogs.find((c) => c.type === "OUTGOING" && c.number);
    return lastOutgoing?.number || callLogs[0]?.number;
  }, [callLogs]);

  const handleCloseDialpad = useCallback(() => {
    setDialpadOpen(false);
  }, []);

  const cycleActiveSim = useCallback(() => {
    if (simCards.length < 2) return;
    triggerKeyHaptic(16);
    const currentIdx = simCards.findIndex(
      (s) => s.subscriptionId === selectedSim.subscriptionId
    );
    const next = simCards[(currentIdx + 1) % simCards.length];
    if (next) setSelectedSimId(next.subscriptionId);
  }, [simCards, selectedSim, setSelectedSimId]);

  const openSaveContactModal = useCallback((number: string) => {
    setSaveContactNumber(number);
    setSaveContactName("");
    setSaveContactVisible(true);
  }, []);

  const confirmSaveContact = async () => {
    if (!saveContactNumber.trim()) return;
    await addManualContact(
      saveContactName.trim() || "Customer",
      saveContactNumber.trim()
    );
    setSaveContactVisible(false);
    Alert.alert(
      "Saved",
      `${saveContactName.trim() || saveContactNumber} added to BizSMS Contacts.`
    );
  };

  const openQuickSmsModal = useCallback(
    (number: string, name?: string) => {
      setQuickSmsNumber(number);
      setQuickSmsName(name);
      const defaultBody = replaceTags(automations.callEndedTemplate || "", name);
      setQuickSmsBody(defaultBody);
      setQuickSmsVisible(true);
    },
    [replaceTags, automations.callEndedTemplate]
  );

  const handleSendQuickSms = async () => {
    if (!quickSmsNumber.trim() || !quickSmsBody.trim()) return;
    setQuickSmsSending(true);
    try {
      const sim = getSelectedSim();
      const res = await sendTheSms(
        quickSmsNumber.trim(),
        quickSmsBody.trim(),
        sim.subscriptionId
      );
      const parts = res.parts || 1;
      if (res.success) {
        await incrementQuota(sim.subscriptionId, parts);
        await addLog({
          number: quickSmsNumber.trim(),
          contactName: quickSmsName,
          message: quickSmsBody.trim(),
          status: "sent",
          parts,
          trigger: "manual",
        });
        setQuickSmsVisible(false);
        Alert.alert("SMS Sent", `Delivered to ${quickSmsName || quickSmsNumber}`);
      } else {
        await addLog({
          number: quickSmsNumber.trim(),
          contactName: quickSmsName,
          message: quickSmsBody.trim(),
          status: "failed",
          parts,
          trigger: "manual",
        });
        Alert.alert("Failed", res.message || "Could not send SMS");
      }
    } finally {
      setQuickSmsSending(false);
    }
  };

  const handleDeleteCallLog = (entry: CallLogEntry) => {
    Alert.alert(
      "Delete Call Record",
      `Remove this call with ${entry.contactName || entry.number || "Unknown"} from your device call log?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            const ok = await deleteCallHistoryItem(entry.id);
            if (ok) {
              setSelectedCall(null);
            } else {
              Alert.alert(
                "Permission Required",
                "Could not delete entry. Ensure Call Log write permission is granted."
              );
            }
          },
        },
      ]
    );
  };

  const renderCallTypeIcon = (type: CallLogEntry["type"]) => {
    switch (type) {
      case "INCOMING":
        return <ArrowDownLeft size={14} color={p.incomingColor} />;
      case "OUTGOING":
        return <ArrowUpRight size={14} color={p.outgoingColor} />;
      case "MISSED":
      case "REJECTED":
        return <PhoneMissed size={13} color={p.missedColor} />;
      case "BLOCKED":
        return <Ban size={13} color={p.textMuted} />;
      default:
        return <PhoneCall size={13} color={p.textMuted} />;
    }
  };

  const getCallTypeLabel = (type: CallLogEntry["type"]) => {
    switch (type) {
      case "INCOMING":
        return "Incoming";
      case "OUTGOING":
        return "Outgoing";
      case "MISSED":
        return "Missed";
      case "REJECTED":
        return "Rejected";
      case "BLOCKED":
        return "Blocked";
      default:
        return "Call";
    }
  };

  const resolveOperatorLabel = (simSlotIndex?: number) => {
    if (simSlotIndex === undefined || simSlotIndex < 0) return "";
    const sim = simCards.find((s) => s.simSlotIndex === simSlotIndex);
    if (sim) return getSimOperator(sim).toLowerCase();
    return `sim ${simSlotIndex + 1}`;
  };

  const selectedCallContact = useMemo(() => {
    if (!selectedCall) return undefined;
    const clean = (selectedCall.number || "").replace(/[^0-9]/g, "").slice(-10);
    return clean ? contactByLast10.get(clean) : undefined;
  }, [selectedCall, contactByLast10]);

  const filterOptions: Array<{ key: FilterTab; label: string }> = useMemo(
    () => [
      { key: "all", label: "All" },
      { key: "missed", label: missedCount > 0 ? `Missed (${missedCount})` : "Missed" },
      { key: "incoming", label: "Incoming" },
      { key: "outgoing", label: "Outgoing" },
      { key: "favorites", label: "Contacts" },
    ],
    [missedCount]
  );

  return (
    <View style={[styles.container, { backgroundColor: p.bg }]}>
      {isFocused && (
        <StatusBar
          barStyle={p.isDark ? "light-content" : "dark-content"}
          backgroundColor={p.bg}
        />
      )}

      {/* Top Search Pill Bar (exact Screenshot 2 look) */}
      <View
        style={[
          styles.topHeader,
          { paddingTop: Math.max(insets.top, 8) + 6, backgroundColor: p.bg },
        ]}
      >
        <View style={[styles.searchPillWrap, { backgroundColor: p.surface, borderColor: p.chipBorder }]}>
          <TouchableOpacity
            onPress={() => {
              triggerKeyHaptic(16);
              navigation?.navigate("Dashboard");
            }}
            hitSlop={8}
            style={{ padding: 4 }}
          >
            <Menu size={20} color={p.textSecondary} />
          </TouchableOpacity>

          <RNTextInput
            style={[styles.searchPillInput, { color: p.textPrimary }]}
            placeholder="Search contacts"
            placeholderTextColor={p.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
          />

          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchQuery("")}
              hitSlop={8}
              style={{ padding: 4 }}
            >
              <X size={16} color={p.textMuted} />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={cycleActiveSim}
            style={[styles.topSimChip, { backgroundColor: p.surfaceElevated }]}
          >
            <Text style={[styles.topSimChipText, { color: p.accentOperator }]}>
              SIM {selectedSim.simSlotIndex + 1}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              triggerKeyHaptic(16);
              refreshCallLogs(false);
            }}
            hitSlop={8}
            style={{ padding: 4 }}
          >
            <RefreshCcw size={17} color={p.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* Rounded-Rectangle Filter Chips (matching Screenshot 2) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {filterOptions.map((opt) => {
            const active = filterTab === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                activeOpacity={0.75}
                onPress={() => {
                  triggerKeyHaptic(14);
                  setFilterTab(opt.key);
                }}
                style={[
                  styles.filterChip,
                  {
                    borderColor: active ? p.pillActiveBg : p.chipBorder,
                    backgroundColor: active ? p.pillActiveBg : "transparent",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    {
                      color: active ? p.pillActiveText : p.textSecondary,
                      fontWeight: active ? "700" : "500",
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.content}>
        {/* Utility Pills: Auto Caller, Speed Dial, Call Screening */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.utilityStrip}
        >
          <TouchableOpacity
            style={[styles.utilityPill, { backgroundColor: p.surface, borderColor: p.chipBorder }]}
            onPress={() => {
              triggerKeyHaptic(16);
              openAutoCallerModal();
            }}
          >
            <Repeat size={13} color={p.accentOperator} />
            <Text style={[styles.utilityPillText, { color: p.textPrimary }]}>
              Auto Caller
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.utilityPill, { backgroundColor: p.surface, borderColor: p.chipBorder }]}
            onPress={() => {
              triggerKeyHaptic(16);
              setSpeedDialModalVisible(true);
            }}
          >
            <Zap size={13} color="#F59E0B" />
            <Text style={[styles.utilityPillText, { color: p.textPrimary }]}>
              Speed Dial (2-9)
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.utilityPill,
              {
                backgroundColor: isCallScreeningEnabled ? p.surface : p.pillActiveBg,
                borderColor: isCallScreeningEnabled ? p.chipBorder : p.pillActiveBg,
              },
            ]}
            onPress={async () => {
              triggerKeyHaptic(16);
              if (!isCallScreeningEnabled) {
                await promptCallScreening();
              } else {
                navigation?.navigate("Contacts");
              }
            }}
          >
            {isCallScreeningEnabled ? (
              <ShieldCheck size={13} color={p.incomingColor} />
            ) : (
              <ShieldOff size={13} color={p.pillActiveText} />
            )}
            <Text
              style={[
                styles.utilityPillText,
                { color: isCallScreeningEnabled ? p.textPrimary : p.pillActiveText },
              ]}
            >
              {isCallScreeningEnabled
                ? `Spam Shield${spamCount > 0 ? ` (${spamCount})` : ""}`
                : "Enable Spam Shield"}
            </Text>
          </TouchableOpacity>
        </ScrollView>

        {/* Live Auto-Caller Running Banner */}
        {autoCallerStatus?.isRunning && (
          <View
            style={[
              styles.autoCallerBanner,
              { backgroundColor: p.surface, borderColor: p.callBtnBg },
            ]}
          >
            <Repeat size={18} color={p.callBtnBg} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.defaultDialerTitle, { color: p.textPrimary }]} numberOfLines={1}>
                Auto Caller: {autoCallerStatus.currentAttempt}/{autoCallerStatus.totalCalls} •{" "}
                {autoCallerStatus.targetName || autoCallerStatus.targetNumber}
              </Text>
              <Text style={[styles.defaultDialerSub, { color: p.textMuted }]}>
                {autoCallerStatus.phase === "waiting"
                  ? `Next call in ${autoCallerStatus.countdownSec}s (interval ${autoCallerStatus.intervalSec}s)`
                  : autoCallerStatus.phase === "active"
                  ? "Call connected..."
                  : "Dialing..."}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.stopAutoBtn}
              onPress={() => {
                triggerKeyHaptic(22);
                stopAutoCaller();
              }}
            >
              <Text style={styles.stopAutoBtnText}>Stop</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Default Phone App Prompt Banner */}
        {!isDefaultDialer && !defaultBannerDismissed && !dialpadOpen && (
          <View
            style={[
              styles.defaultDialerCard,
              {
                backgroundColor: p.surface,
                borderColor: p.chipBorder,
              },
            ]}
          >
            <PhoneCall size={17} color={p.accentOperator} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.defaultDialerTitle, { color: p.textPrimary }]}>
                Set BizSMS as Default Phone App
              </Text>
              <Text style={[styles.defaultDialerSub, { color: p.textMuted }]}>
                Answer & manage incoming calls directly here
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.defaultDialerBtn, { backgroundColor: p.pillActiveBg }]}
              onPress={async () => {
                triggerKeyHaptic(18);
                await promptDefaultDialer();
              }}
            >
              <Text style={[styles.defaultDialerBtnText, { color: p.pillActiveText }]}>
                Enable
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ padding: 4 }}
              onPress={() => setDefaultBannerDismissed(true)}
              hitSlop={8}
            >
              <X size={15} color={p.textMuted} />
            </TouchableOpacity>
          </View>
        )}

        {/* Permission Missing Notice */}
        {!callLogsPermissionGranted && (
          <Card style={[styles.permCard, { backgroundColor: p.surface }]}>
            <Card.Content>
              <Text style={[styles.permTitle, { color: p.textPrimary }]}>
                Enable Call Log & Dialer Access
              </Text>
              <Text style={[styles.permDesc, { color: p.textMuted }]}>
                Allow Phone & Call Log permissions so BizSMS can show your call history and place direct calls.
              </Text>
              <Button
                mode="contained"
                buttonColor={p.callBtnBg}
                textColor={p.callBtnText}
                onPress={handleGrantPermissions}
                style={{ marginTop: 10, borderRadius: 12 }}
              >
                Allow Access
              </Button>
            </Card.Content>
          </Card>
        )}

        {/* Main Scrollable Call History with Favourites Header */}
        <FlatList
          data={sectionedRows}
          keyExtractor={(item) => item.id}
          refreshing={callLogsLoading}
          onRefresh={() => refreshCallLogs(false)}
          contentContainerStyle={{ paddingBottom: 100 }}
          initialNumToRender={18}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <>
              {/* Direct Contacts Search Matches (when searching by name/number) */}
              {matchingContacts.length > 0 && (
                <View style={{ marginBottom: 8 }}>
                  <View style={styles.daySectionHeader}>
                    <Text style={[styles.daySectionText, { color: p.textSecondary }]}>
                      Contacts ({matchingContacts.length})
                    </Text>
                  </View>
                  {matchingContacts.map((c) => {
                    const cBg = getAvatarColor(c.name || c.number);
                    return (
                      <TouchableOpacity
                        key={`search_${c.id}`}
                        activeOpacity={0.75}
                        style={[styles.callCard, { backgroundColor: p.surface }]}
                        onPress={() => {
                          triggerKeyHaptic(20);
                          handleRequestCallWithSim(c.number, c.name);
                        }}
                        onLongPress={() => handleOpenSimPicker(c.number, c.name)}
                      >
                        <View style={[styles.avatarWrap, { backgroundColor: cBg }]}>
                          <Text style={styles.avatarText}>
                            {(c.name || "?")[0].toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1, marginLeft: 14 }}>
                          <Text style={[styles.callerName, { color: p.textPrimary }]} numberOfLines={1}>
                            {c.name}
                          </Text>
                          <Text style={[styles.callMetaText, { color: p.textMuted }]} numberOfLines={1}>
                            {c.number}
                            {c.callBlocked ? " • Spam Blocked" : c.blocked ? " • VIP" : ""}
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={styles.quickCallBtn}
                          onPress={() => {
                            triggerKeyHaptic(22);
                            handleRequestCallWithSim(c.number, c.name);
                          }}
                          onLongPress={() => handleOpenSimPicker(c.number, c.name)}
                        >
                          <Phone size={20} color={p.incomingColor} />
                        </TouchableOpacity>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {favoriteContacts.length > 0 ? (
                <View style={styles.favSection}>
                  <View style={styles.favHeaderRow}>
                    <TouchableOpacity
                      style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                      onPress={() => setFavouritesExpanded((v) => !v)}
                    >
                      <Text style={[styles.favHeaderTitle, { color: p.textSecondary }]}>
                        Favourites
                      </Text>
                      {favouritesExpanded ? (
                        <ChevronUp size={16} color={p.textMuted} />
                      ) : (
                        <ChevronDown size={16} color={p.textMuted} />
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.viewContactsBtn, { backgroundColor: p.surface }]}
                      onPress={() => {
                        triggerKeyHaptic(15);
                        navigation?.navigate("Contacts");
                      }}
                    >
                      <Text style={[styles.viewContactsText, { color: p.textPrimary }]}>
                        View contacts
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {favouritesExpanded && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 14, paddingVertical: 6 }}
                    >
                      {favoriteContacts.slice(0, 10).map((fav) => {
                        const avatarBg = getAvatarColor(fav.name || fav.number);
                        return (
                          <TouchableOpacity
                            key={fav.id}
                            style={styles.favAvatarItem}
                            onPress={() => {
                              triggerKeyHaptic(20);
                              handleRequestCallWithSim(fav.number, fav.name);
                            }}
                            onLongPress={() => {
                              triggerKeyHaptic(26);
                              handleOpenSimPicker(fav.number, fav.name);
                            }}
                          >
                            <View
                              style={[
                                styles.favAvatarCircle,
                                { backgroundColor: avatarBg },
                              ]}
                            >
                              <Text style={styles.favAvatarInitial}>
                                {(fav.name || "?")[0].toUpperCase()}
                              </Text>
                            </View>
                            <Text
                              style={[styles.favAvatarName, { color: p.textSecondary }]}
                              numberOfLines={2}
                            >
                              {fav.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  )}
                </View>
              ) : null}
            </>
          }
          renderItem={({ item }) => {
            if (item.kind === "header") {
              return (
                <View style={styles.daySectionHeader}>
                  <Text style={[styles.daySectionText, { color: p.textSecondary }]}>
                    {item.title}
                  </Text>
                </View>
              );
            }

            const { entry, count } = item.group;
            const displayName =
              entry.contactName ||
              entry.cachedName ||
              entry.number ||
              "Private Number";
            const hasName = Boolean(entry.contactName || entry.cachedName);
            const isMissed =
              entry.type === "MISSED" || entry.type === "REJECTED";
            const avatarBg = hasName
              ? getAvatarColor(displayName)
              : p.isDark
              ? "#34302E"
              : "#E2E8F0";
            const opLabel = resolveOperatorLabel(entry.simSlotIndex);

            return (
              <TouchableOpacity
                activeOpacity={0.75}
                style={[styles.callCard, { backgroundColor: p.surface, borderColor: p.chipBorder }]}
                onPress={() => setSelectedCall(entry)}
              >
                <View style={[styles.avatarWrap, { backgroundColor: avatarBg }]}>
                  {hasName ? (
                    <Text style={styles.avatarText}>
                      {displayName[0].toUpperCase()}
                    </Text>
                  ) : (
                    <User
                      size={20}
                      color={p.isDark ? "#9C918C" : "#64748B"}
                    />
                  )}
                </View>

                <View style={{ flex: 1, marginLeft: 14 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text
                      style={[
                        styles.callerName,
                        { color: isMissed ? p.missedColor : p.textPrimary },
                      ]}
                      numberOfLines={1}
                    >
                      {displayName}
                    </Text>
                    {count > 1 && (
                      <Text style={[styles.groupCountText, { color: p.textSecondary }]}>
                        ({count})
                      </Text>
                    )}
                    {entry.ai?.aiSummary && (
                      <View style={styles.aiTag}>
                        <Sparkles size={10} color="#7C3AED" />
                        <Text style={styles.aiTagText}>AI</Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.callMetaRow}>
                    {renderCallTypeIcon(entry.type)}
                    <Text
                      style={[styles.callMetaText, { color: p.textSecondary }]}
                      numberOfLines={1}
                    >
                      {hasName ? "Mobile • " : ""}
                      {formatRelativeCallTime(entry.timestamp)}
                    </Text>
                  </View>

                  {opLabel ? (
                    <Text
                      style={[styles.operatorLabel, { color: p.accentOperator }]}
                      numberOfLines={1}
                    >
                      {opLabel}
                    </Text>
                  ) : null}
                </View>

                <TouchableOpacity
                  style={styles.quickCallBtn}
                  onPress={() => {
                    if (entry.number) {
                      triggerKeyHaptic(22);
                      handleRequestCallWithSim(
                        entry.number,
                        entry.contactName || entry.cachedName
                      );
                    }
                  }}
                  onLongPress={() => {
                    if (entry.number) {
                      triggerKeyHaptic(26);
                      handleOpenSimPicker(
                        entry.number,
                        entry.contactName || entry.cachedName
                      );
                    }
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Phone size={20} color={p.textSecondary} />
                </TouchableOpacity>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyView}>
              <PhoneCall color={p.textMuted} size={40} />
              <Text style={[styles.emptyText, { color: p.textSecondary }]}>
                {callLogsLoading ? "Loading call log..." : "No call records found"}
              </Text>
              <Text style={[styles.emptySub, { color: p.textMuted }]}>
                Tap the Keypad button below to place a call.
              </Text>
            </View>
          }
        />
      </View>

      {/* Material 3 Expressive Keypad Trigger Button */}
      {!dialpadOpen && (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: p.keypadFabBg, borderColor: p.chipBorder }]}
          activeOpacity={0.85}
          onPress={() => {
            triggerKeyHaptic(20);
            setDialpadOpen(true);
          }}
        >
          <GripHorizontal color={p.keypadFabIcon} size={24} />
        </TouchableOpacity>
      )}

      {/* Material Slide-Up Keypad & Suggested Sheet */}
      <DialpadSheet
        visible={dialpadOpen}
        palette={p}
        incomingDialNumber={incomingDialNumber}
        incomingDialNonce={incomingDialNonce}
        selectedSim={selectedSim}
        simCards={simCards}
        contacts={contacts}
        t9Index={t9Index}
        contactByLast10={contactByLast10}
        speedDial={speedDial}
        getSimOperator={getSimOperator}
        onCycleSim={cycleActiveSim}
        onClose={handleCloseDialpad}
        onPlaceCall={handlePlaceDialCall}
        onRequestCallWithSim={handleRequestCallWithSim}
        onOpenSimPicker={handleOpenSimPicker}
        onOpenAutoCaller={(num, nm) => {
          setDialpadOpen(false);
          openAutoCallerModal(num, nm || "");
        }}
        onTriggerSpeedDial={handleTriggerSpeedDial}
        onRedialLast={handleRedialLast}
        onSaveContact={openSaveContactModal}
        onQuickSms={openQuickSmsModal}
        topInset={insets.top}
      />

      {/* Call Detail & Future AI Intelligence Modal */}
      <Modal
        visible={selectedCall !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedCall(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.detailModalBox, { backgroundColor: p.surface, borderColor: p.chipBorder }]}>
            {selectedCall && (
              <>
                <View style={styles.detailHeader}>
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <Text
                      style={[styles.detailName, { color: p.textPrimary }]}
                      numberOfLines={1}
                    >
                      {selectedCall.contactName ||
                        selectedCall.cachedName ||
                        selectedCall.number ||
                        "Unknown"}
                    </Text>
                    <Text style={[styles.detailNumber, { color: p.textMuted }]}>
                      {selectedCall.number || "Private / Hidden Number"}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setSelectedCall(null)}
                    style={[styles.modalCloseBtn, { backgroundColor: p.surfaceElevated }]}
                  >
                    <X size={20} color={p.textMuted} />
                  </TouchableOpacity>
                </View>

                <View
                  style={[
                    styles.detailMetaCard,
                    { backgroundColor: p.bg, borderColor: p.divider },
                  ]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {renderCallTypeIcon(selectedCall.type)}
                    <Text style={[styles.detailMetaType, { color: p.textPrimary }]}>
                      {getCallTypeLabel(selectedCall.type)} Call
                    </Text>
                    {selectedCall.simSlotIndex !== undefined &&
                      selectedCall.simSlotIndex >= 0 && (
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: "700",
                            color: p.accentOperator,
                            marginLeft: 4,
                          }}
                        >
                          • {resolveOperatorLabel(selectedCall.simSlotIndex)}
                        </Text>
                      )}
                  </View>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 12,
                      marginTop: 6,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Clock size={13} color={p.textMuted} />
                      <Text style={{ fontSize: 12, color: p.textSecondary }}>
                        {formatCallTimestamp(selectedCall.timestamp)}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12, color: p.textSecondary }}>
                      Duration: {formatCallDuration(selectedCall.duration)}
                    </Text>
                  </View>
                </View>

                {selectedCall.number ? (
                  <View style={styles.detailCallRow}>
                    {simCards.length >= 2 ? (
                      simCards.slice(0, 2).map((sim, idx) => (
                        <Button
                          key={sim.subscriptionId}
                          mode="contained"
                          icon={() => <Phone size={15} color="#FFFFFF" />}
                          buttonColor={idx === 0 ? "#16A34A" : colors.primary}
                          textColor="#FFFFFF"
                          style={{ flex: 1, borderRadius: 12 }}
                          onPress={() => {
                            const num = selectedCall.number;
                            setSelectedCall(null);
                            handlePlaceDialCall(num, sim.subscriptionId);
                          }}
                        >
                          Call SIM {sim.simSlotIndex + 1}
                        </Button>
                      ))
                    ) : (
                      <Button
                        mode="contained"
                        icon={() => <Phone size={16} color="#FFFFFF" />}
                        buttonColor="#16A34A"
                        textColor="#FFFFFF"
                        style={{ flex: 1, borderRadius: 12 }}
                        onPress={() => {
                          const num = selectedCall.number;
                          setSelectedCall(null);
                          handlePlaceDialCall(num);
                        }}
                      >
                        Call Now
                      </Button>
                    )}
                  </View>
                ) : null}

                <View style={styles.detailActionGrid}>
                  {selectedCall.number ? (
                    <TouchableOpacity
                      style={[
                        styles.detailTileBtn,
                        { backgroundColor: p.bg, borderColor: p.divider },
                      ]}
                      onPress={() => {
                        const num = selectedCall.number;
                        const nm = selectedCall.contactName || selectedCall.cachedName;
                        setSelectedCall(null);
                        openQuickSmsModal(num, nm);
                      }}
                    >
                      <MessageSquare size={17} color={colors.primary} />
                      <Text style={[styles.detailTileText, { color: p.textPrimary }]}>
                        Send BizSMS
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {selectedCall.number ? (
                    <TouchableOpacity
                      style={[
                        styles.detailTileBtn,
                        { backgroundColor: p.bg, borderColor: p.divider },
                      ]}
                      onPress={() => {
                        const clean = selectedCall.number.replace(/[^0-9]/g, "");
                        const waNum = clean.length === 10 ? `91${clean}` : clean;
                        Linking.openURL(`https://wa.me/${waNum}`).catch(() => {});
                      }}
                    >
                      <ExternalLink size={17} color="#16A34A" />
                      <Text style={[styles.detailTileText, { color: p.textPrimary }]}>
                        WhatsApp
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {selectedCall.number && !selectedCallContact ? (
                    <TouchableOpacity
                      style={[
                        styles.detailTileBtn,
                        { backgroundColor: p.bg, borderColor: p.divider },
                      ]}
                      onPress={() => {
                        const num = selectedCall.number;
                        setSelectedCall(null);
                        openSaveContactModal(num);
                      }}
                    >
                      <UserPlus size={17} color={colors.primary} />
                      <Text style={[styles.detailTileText, { color: p.textPrimary }]}>
                        Save Contact
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {selectedCall.number ? (
                    <TouchableOpacity
                      style={[
                        styles.detailTileBtn,
                        { backgroundColor: p.bg, borderColor: p.divider },
                      ]}
                      onPress={() => {
                        const num = selectedCall.number;
                        const nm = selectedCall.contactName || selectedCall.cachedName || "";
                        setSelectedCall(null);
                        openAutoCallerModal(num, nm);
                      }}
                    >
                      <Repeat size={17} color={colors.primary} />
                      <Text style={[styles.detailTileText, { color: p.textPrimary }]}>
                        Auto-Redial
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {selectedCall.number ? (
                    <TouchableOpacity
                      style={[
                        styles.detailTileBtn,
                        { backgroundColor: p.bg, borderColor: p.divider },
                      ]}
                      onPress={() => {
                        const isBlocked = Boolean(selectedCallContact?.blocked);
                        if (isBlocked && selectedCallContact) {
                          unblockContact(selectedCallContact.id);
                        } else {
                          blockContact(
                            selectedCallContact?.id || selectedCall.number,
                            selectedCall.contactName || selectedCall.cachedName
                          );
                        }
                      }}
                    >
                      {selectedCallContact?.blocked ? (
                        <ShieldCheck size={17} color="#16A34A" />
                      ) : (
                        <Ban size={17} color="#D97706" />
                      )}
                      <Text
                        style={[
                          styles.detailTileText,
                          {
                            color: selectedCallContact?.blocked
                              ? p.textPrimary
                              : "#D97706",
                          },
                        ]}
                      >
                        {selectedCallContact?.blocked ? "Unblock VIP" : "Exclude SMS"}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {selectedCall.number ? (
                    <TouchableOpacity
                      style={[
                        styles.detailTileBtn,
                        { backgroundColor: p.bg, borderColor: p.divider },
                      ]}
                      onPress={() => {
                        const isSpam = Boolean(selectedCallContact?.callBlocked);
                        if (isSpam && selectedCallContact) {
                          unblockSpamContact(selectedCallContact.id);
                        } else {
                          blockSpamContact(
                            selectedCallContact?.id || selectedCall.number,
                            selectedCall.contactName || selectedCall.cachedName
                          );
                          if (!isCallScreeningEnabled) {
                            promptCallScreening();
                          }
                        }
                      }}
                    >
                      {selectedCallContact?.callBlocked ? (
                        <ShieldCheck size={17} color="#16A34A" />
                      ) : (
                        <ShieldOff size={17} color="#EF4444" />
                      )}
                      <Text
                        style={[
                          styles.detailTileText,
                          {
                            color: selectedCallContact?.callBlocked
                              ? p.textPrimary
                              : "#EF4444",
                          },
                        ]}
                      >
                        {selectedCallContact?.callBlocked ? "Unblock Calls" : "Spam / Block Call"}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  <TouchableOpacity
                    style={[
                      styles.detailTileBtn,
                      { backgroundColor: p.bg, borderColor: p.divider },
                    ]}
                    onPress={() => handleDeleteCallLog(selectedCall)}
                  >
                    <Trash2 size={17} color="#EF4444" />
                    <Text style={[styles.detailTileText, { color: "#EF4444" }]}>
                      Delete Call
                    </Text>
                  </TouchableOpacity>
                </View>

                <Divider style={{ marginVertical: 12, backgroundColor: p.divider }} />

                <View
                  style={[
                    styles.aiInsightCard,
                    { backgroundColor: p.bg, borderColor: p.divider },
                  ]}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Sparkles size={16} color="#8B5CF6" />
                      <Text style={[styles.aiInsightTitle, { color: p.textPrimary }]}>
                        Call Recording & AI Summary
                      </Text>
                    </View>
                    <View style={styles.aiRoadmapPill}>
                      <Text style={styles.aiRoadmapText}>
                        {selectedCall.ai?.aiSummary ? "Ready" : "Phase 2"}
                      </Text>
                    </View>
                  </View>

                  {selectedCall.ai?.aiSummary ? (
                    <View style={{ marginTop: 8 }}>
                      <Text style={[styles.aiSummaryBody, { color: p.textSecondary }]}>
                        {selectedCall.ai.aiSummary}
                      </Text>
                    </View>
                  ) : (
                    <View style={{ marginTop: 8, gap: 6 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Mic size={14} color={p.textMuted} />
                        <Text style={{ fontSize: 12, color: p.textMuted, flex: 1 }}>
                          Auto call recording & audio capture support
                        </Text>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <FileText size={14} color={p.textMuted} />
                        <Text style={{ fontSize: 12, color: p.textMuted, flex: 1 }}>
                          AI speech-to-text transcription & key summary notes
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Quick Save Contact Modal */}
      <Modal
        visible={saveContactVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSaveContactVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.smallModalBox, { backgroundColor: p.surface, borderColor: p.chipBorder }]}>
            <Text style={[styles.smallModalTitle, { color: p.textPrimary }]}>
              Save to BizSMS Contacts
            </Text>
            <Text style={[styles.smallModalSub, { color: p.textMuted }]}>
              Number: {saveContactNumber}
            </Text>
            <TextInput
              mode="outlined"
              label="Contact / Customer Name"
              placeholder="e.g., Rahul Sharma"
              value={saveContactName}
              onChangeText={setSaveContactName}
              style={{ backgroundColor: p.bg, marginTop: 10 }}
              textColor={p.textPrimary}
              outlineColor={p.chipBorder}
              activeOutlineColor={colors.primary}
            />
            <View
              style={{
                flexDirection: "row",
                justifyContent: "flex-end",
                gap: 8,
                marginTop: 14,
              }}
            >
              <Button onPress={() => setSaveContactVisible(false)} textColor={p.textMuted}>
                Cancel
              </Button>
              <Button
                mode="contained"
                buttonColor={colors.primary}
                textColor="#FFFFFF"
                onPress={confirmSaveContact}
              >
                Save Contact
              </Button>
            </View>
          </View>
        </View>
      </Modal>

      {/* Quick Send BizSMS Modal */}
      <Modal
        visible={quickSmsVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setQuickSmsVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.smallModalBox, { backgroundColor: p.surface, borderColor: p.chipBorder }]}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <View>
                <Text style={[styles.smallModalTitle, { color: p.textPrimary }]}>
                  Send SMS to {quickSmsName || quickSmsNumber}
                </Text>
                <Text style={[styles.smallModalSub, { color: p.textMuted }]}>
                  Via SIM {selectedSim.simSlotIndex + 1} ({getSimOperator(selectedSim)})
                </Text>
              </View>
              <TouchableOpacity onPress={() => setQuickSmsVisible(false)}>
                <X size={20} color={p.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              mode="outlined"
              multiline
              numberOfLines={4}
              value={quickSmsBody}
              onChangeText={setQuickSmsBody}
              placeholder="Write your SMS or business card message..."
              style={{ backgroundColor: p.bg, marginTop: 12, minHeight: 100 }}
              textColor={p.textPrimary}
              outlineColor={p.chipBorder}
              activeOutlineColor={colors.primary}
            />

            <View
              style={{
                flexDirection: "row",
                justifyContent: "flex-end",
                gap: 8,
                marginTop: 14,
              }}
            >
              <Button onPress={() => setQuickSmsVisible(false)} textColor={p.textMuted}>
                Cancel
              </Button>
              <Button
                mode="contained"
                icon={() => <Send size={15} color="#FFFFFF" />}
                buttonColor={colors.primary}
                textColor="#FFFFFF"
                loading={quickSmsSending}
                disabled={quickSmsSending || !quickSmsBody.trim()}
                onPress={handleSendQuickSms}
              >
                Send SMS
              </Button>
            </View>
          </View>
        </View>
      </Modal>

      {/* Per-Call SIM Picker Modal */}
      <Modal
        visible={simPickerTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSimPickerTarget(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.smallModalBox, { backgroundColor: p.surface, borderColor: p.chipBorder }]}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.smallModalTitle, { color: p.textPrimary }]}>
                  Choose SIM to Call
                </Text>
                <Text style={[styles.smallModalSub, { color: p.textMuted }]} numberOfLines={1}>
                  {simPickerTarget?.name
                    ? `${simPickerTarget.name} (${simPickerTarget.number})`
                    : simPickerTarget?.number}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSimPickerTarget(null)}>
                <X size={20} color={p.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={{ marginTop: 14, gap: 10 }}>
              {simCards.map((sim) => {
                const op = getSimOperator(sim);
                const phone = getSimPhoneNumber(sim);
                return (
                  <TouchableOpacity
                    key={sim.subscriptionId}
                    activeOpacity={0.8}
                    style={[
                      styles.simPickerCard,
                      { backgroundColor: p.bg, borderColor: p.chipBorder },
                    ]}
                    onPress={() => {
                      const target = simPickerTarget?.number;
                      setSimPickerTarget(null);
                      if (target) {
                        handlePlaceDialCall(target, sim.subscriptionId);
                      }
                    }}
                  >
                    <Smartphone size={19} color={p.accentOperator} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: p.textPrimary }}>
                        SIM {sim.simSlotIndex + 1} • {op}
                      </Text>
                      {phone ? (
                        <Text style={{ fontSize: 12, color: p.textMuted }}>{phone}</Text>
                      ) : null}
                    </View>
                    <Phone size={18} color={p.callBtnBg} />
                  </TouchableOpacity>
                );
              })}
            </View>

            {simCards.length >= 2 && (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginTop: 14,
                  paddingTop: 10,
                  borderTopWidth: 1,
                  borderTopColor: p.divider,
                }}
              >
                <Text style={{ fontSize: 12.5, color: p.textSecondary, fontWeight: "600", flex: 1 }}>
                  Always ask which SIM before calling
                </Text>
                <Switch
                  value={askSimEveryCall}
                  onValueChange={setAskSimEveryCall}
                  color={colors.primary}
                />
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Auto Caller Configuration Modal (e.g. Call 9x with 1m interval) */}
      <Modal
        visible={autoCallerModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setAutoCallerModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.detailModalBox, { backgroundColor: p.surface, borderColor: p.chipBorder }]}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Repeat size={19} color={p.accentOperator} />
                <Text style={[styles.smallModalTitle, { color: p.textPrimary }]}>
                  Auto Caller / Redialer
                </Text>
              </View>
              <TouchableOpacity onPress={() => setAutoCallerModalVisible(false)}>
                <X size={20} color={p.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={[styles.smallModalSub, { color: p.textMuted, marginBottom: 10 }]}>
                Automatically redials a number on schedule after each call ends.
              </Text>

              <TextInput
                mode="outlined"
                label="Phone Number to Call"
                value={autoTargetNumber}
                onChangeText={setAutoTargetNumber}
                keyboardType="phone-pad"
                placeholder="e.g., 9876543210"
                style={{ backgroundColor: p.bg, marginBottom: 8 }}
                textColor={p.textPrimary}
                outlineColor={p.chipBorder}
                activeOutlineColor={colors.primary}
              />

              {favoriteContacts.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6, marginBottom: 12 }}
                >
                  {favoriteContacts.slice(0, 8).map((c) => (
                    <TouchableOpacity
                      key={`ac_fav_${c.id}`}
                      onPress={() => {
                        setAutoTargetNumber(c.number);
                        setAutoTargetName(c.name);
                      }}
                      style={[
                        styles.utilityPill,
                        { backgroundColor: p.bg, borderColor: p.chipBorder },
                      ]}
                    >
                      <Text style={{ fontSize: 11.5, color: p.textPrimary, fontWeight: "600" }}>
                        {c.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <Text style={{ fontSize: 12, fontWeight: "700", color: p.textSecondary, marginBottom: 6 }}>
                Number of Calls
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 }}>
                {["3", "5", "9", "15"].map((preset) => (
                  <TouchableOpacity
                    key={preset}
                    onPress={() => setAutoTotalCalls(preset)}
                    style={[
                      styles.presetCountChip,
                      {
                        backgroundColor:
                          autoTotalCalls === preset ? p.pillActiveBg : p.bg,
                        borderColor:
                          autoTotalCalls === preset ? p.pillActiveBg : p.chipBorder,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: "700",
                        color: autoTotalCalls === preset ? p.pillActiveText : p.textPrimary,
                      }}
                    >
                      {preset}x
                    </Text>
                  </TouchableOpacity>
                ))}
                <TextInput
                  mode="outlined"
                  value={autoTotalCalls}
                  onChangeText={setAutoTotalCalls}
                  keyboardType="number-pad"
                  dense
                  style={{ width: 68, backgroundColor: p.bg }}
                  textColor={p.textPrimary}
                  outlineColor={p.chipBorder}
                  activeOutlineColor={colors.primary}
                />
              </View>

              <Text style={{ fontSize: 12, fontWeight: "700", color: p.textSecondary, marginBottom: 6 }}>
                Wait Interval After Each Call Ends
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                {[
                  { label: "15s", v: "15", u: "sec" as const },
                  { label: "30s", v: "30", u: "sec" as const },
                  { label: "1m", v: "1", u: "min" as const },
                  { label: "2m", v: "2", u: "min" as const },
                  { label: "5m", v: "5", u: "min" as const },
                ].map((opt) => {
                  const active = autoIntervalValue === opt.v && autoIntervalUnit === opt.u;
                  return (
                    <TouchableOpacity
                      key={opt.label}
                      onPress={() => {
                        setAutoIntervalValue(opt.v);
                        setAutoIntervalUnit(opt.u);
                      }}
                      style={[
                        styles.presetCountChip,
                        {
                          backgroundColor: active ? p.pillActiveBg : p.bg,
                          borderColor: active ? p.pillActiveBg : p.chipBorder,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: "700",
                          color: active ? p.pillActiveText : p.textPrimary,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 }}>
                <TextInput
                  mode="outlined"
                  label={autoIntervalUnit === "min" ? "Minutes" : "Seconds"}
                  value={autoIntervalValue}
                  onChangeText={setAutoIntervalValue}
                  keyboardType="number-pad"
                  dense
                  style={{ flex: 1, backgroundColor: p.bg }}
                  textColor={p.textPrimary}
                  outlineColor={p.chipBorder}
                  activeOutlineColor={colors.primary}
                />
                <TouchableOpacity
                  onPress={() =>
                    setAutoIntervalUnit((u) => (u === "min" ? "sec" : "min"))
                  }
                  style={[
                    styles.presetCountChip,
                    { backgroundColor: p.bg, borderColor: p.chipBorder, paddingVertical: 10 },
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: "700", color: p.accentOperator }}>
                    Unit: {autoIntervalUnit === "min" ? "Minutes" : "Seconds"}
                  </Text>
                </TouchableOpacity>
              </View>

              {simCards.length >= 2 && (
                <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
                  {simCards.map((sim) => {
                    const active = autoSimId === sim.subscriptionId;
                    return (
                      <TouchableOpacity
                        key={`ac_sim_${sim.subscriptionId}`}
                        onPress={() => setAutoSimId(sim.subscriptionId)}
                        style={[
                          styles.presetCountChip,
                          {
                            flex: 1,
                            alignItems: "center",
                            backgroundColor: active ? p.pillActiveBg : p.bg,
                            borderColor: active ? p.pillActiveBg : p.chipBorder,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "700",
                            color: active ? p.pillActiveText : p.textPrimary,
                          }}
                        >
                          SIM {sim.simSlotIndex + 1} • {getSimOperator(sim)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 14,
                }}
              >
                <Text style={{ fontSize: 12.5, color: p.textSecondary, flex: 1 }}>
                  Stop automatically if call is answered
                </Text>
                <Switch
                  value={autoStopOnAnswer}
                  onValueChange={setAutoStopOnAnswer}
                  color={colors.primary}
                />
              </View>

              <Button
                mode="contained"
                icon={() => <PhoneCall size={16} color="#FFFFFF" />}
                buttonColor="#16A34A"
                textColor="#FFFFFF"
                style={{ borderRadius: 12 }}
                onPress={handleStartAutoCaller}
              >
                Start Calling ({autoTotalCalls || 9}x every {autoIntervalValue || 1}
                {autoIntervalUnit === "min" ? "m" : "s"})
              </Button>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Speed Dial Slots (2-9) Manager Modal */}
      <Modal
        visible={speedDialModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSpeedDialModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.detailModalBox, { backgroundColor: p.surface, borderColor: p.chipBorder }]}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Zap size={18} color="#F59E0B" />
                <Text style={[styles.smallModalTitle, { color: p.textPrimary }]}>
                  Speed Dial Keys (2–9)
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSpeedDialModalVisible(false)}>
                <X size={20} color={p.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.smallModalSub, { color: p.textMuted, marginBottom: 10 }]}>
              Hold any digit 2–9 on the keypad to call that contact immediately.
            </Text>

            <ScrollView style={{ maxHeight: 380 }}>
              {["2", "3", "4", "5", "6", "7", "8", "9"].map((d) => {
                const entry = speedDial[d];
                return (
                  <View
                    key={`sd_row_${d}`}
                    style={[
                      styles.simPickerCard,
                      { backgroundColor: p.bg, borderColor: p.divider, marginBottom: 8 },
                    ]}
                  >
                    <View
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        backgroundColor: p.pillActiveBg,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 15, fontWeight: "800", color: p.pillActiveText }}>
                        {d}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: "700", color: p.textPrimary }}>
                        {entry ? entry.name || entry.number : "Unassigned"}
                      </Text>
                      {entry?.name ? (
                        <Text style={{ fontSize: 11.5, color: p.textMuted }}>{entry.number}</Text>
                      ) : null}
                    </View>
                    {entry ? (
                      <TouchableOpacity
                        onPress={() => setSpeedDialSlot(d, null)}
                        style={{ padding: 6 }}
                      >
                        <Trash2 size={16} color="#EF4444" />
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      onPress={() => {
                        setSpeedDialModalVisible(false);
                        setSpeedDialSearch("");
                        setAssignSpeedDigit(d);
                      }}
                      style={[styles.defaultDialerBtn, { backgroundColor: p.pillActiveBg }]}
                    >
                      <Text style={[styles.defaultDialerBtnText, { color: p.pillActiveText }]}>
                        {entry ? "Change" : "Assign"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Assign Contact to Speed Dial Key Modal */}
      <Modal
        visible={assignSpeedDigit !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setAssignSpeedDigit(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.detailModalBox, { backgroundColor: p.surface, borderColor: p.chipBorder }]}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <Text style={[styles.smallModalTitle, { color: p.textPrimary }]}>
                Assign Speed Dial Key {assignSpeedDigit}
              </Text>
              <TouchableOpacity onPress={() => setAssignSpeedDigit(null)}>
                <X size={20} color={p.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              mode="outlined"
              placeholder="Search contact name or number..."
              value={speedDialSearch}
              onChangeText={setSpeedDialSearch}
              dense
              style={{ backgroundColor: p.bg, marginBottom: 10 }}
              textColor={p.textPrimary}
              outlineColor={p.chipBorder}
              activeOutlineColor={colors.primary}
            />

            <FlatList
              data={speedDialPickContacts}
              keyExtractor={(item) => `sd_pick_${item.id}`}
              style={{ maxHeight: 330 }}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    styles.simPickerCard,
                    { backgroundColor: p.bg, borderColor: p.divider, marginBottom: 6 },
                  ]}
                  onPress={async () => {
                    if (assignSpeedDigit) {
                      await setSpeedDialSlot(assignSpeedDigit, {
                        number: item.number,
                        name: item.name,
                      });
                    }
                    setAssignSpeedDigit(null);
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: p.textPrimary }}>
                      {item.name}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: p.textMuted }}>{item.number}</Text>
                  </View>
                  <Zap size={15} color={p.accentOperator} />
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <Text style={{ textAlign: "center", color: p.textMuted, paddingVertical: 20 }}>
                  No contacts found
                </Text>
              }
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

  topHeader: {
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  searchPillWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 26,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 48,
    marginBottom: 12,
    gap: 10,
  },
  searchPillInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  topSimChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
  },
  topSimChipText: {
    fontSize: 11,
    fontWeight: "700",
  },

  filterRow: { flexDirection: "row", gap: 8, paddingRight: 12 },
  filterChip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterChipText: {
    fontSize: 13,
  },

  content: { flex: 1, paddingHorizontal: 14 },

  defaultDialerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  defaultDialerTitle: { fontSize: 13, fontWeight: "700" },
  defaultDialerSub: { fontSize: 11, marginTop: 1 },
  defaultDialerBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  defaultDialerBtnText: { fontSize: 12, fontWeight: "700" },

  favSection: { marginTop: 4, marginBottom: 8 },
  favHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  favHeaderTitle: { fontSize: 13.5, fontWeight: "600" },
  viewContactsBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
  },
  viewContactsText: { fontSize: 12, fontWeight: "600" },
  favAvatarItem: {
    width: 66,
    alignItems: "center",
  },
  favAvatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 6,
  },
  favAvatarInitial: {
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "600",
  },
  favAvatarName: {
    fontSize: 11.5,
    textAlign: "center",
    lineHeight: 15,
  },

  permCard: { borderRadius: 14, marginBottom: 12 },
  permTitle: { fontSize: 14, fontWeight: "700" },
  permDesc: { fontSize: 12, marginTop: 4, lineHeight: 17 },

  daySectionHeader: {
    paddingTop: 12,
    paddingBottom: 8,
    paddingHorizontal: 4,
  },
  daySectionText: {
    fontSize: 13.5,
    fontWeight: "600",
  },

  callCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  avatarWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: { fontSize: 18, fontWeight: "500", color: "#FFFFFF" },
  callerName: { fontSize: 15.5, fontWeight: "600", flexShrink: 1 },
  groupCountText: { fontSize: 14, fontWeight: "500" },
  aiTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    backgroundColor: "#F3E8FF",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  aiTagText: { fontSize: 10, fontWeight: "700", color: "#7C3AED" },
  callMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  callMetaText: { fontSize: 12.5, flexShrink: 1 },
  operatorLabel: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 2,
  },
  quickCallBtn: {
    padding: 8,
    marginLeft: 6,
  },

  emptyView: { alignItems: "center", justifyContent: "center", paddingTop: 54 },
  emptyText: { fontSize: 15, fontWeight: "700", marginTop: 12 },
  emptySub: {
    fontSize: 12,
    textAlign: "center",
    marginTop: 4,
    paddingHorizontal: 30,
  },

  fab: {
    position: "absolute",
    right: 18,
    bottom: 18,
    width: 58,
    height: 58,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
    elevation: 6,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },

  dialpadOverlayContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
  },
  dialpadBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  dialpadFullWrapper: {
    flex: 1,
    justifyContent: "flex-end",
  },

  suggestedSection: {
    flex: 1,
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  suggestedHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    marginBottom: 8,
  },
  suggestedTitle: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  suggestedCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 2,
    borderRadius: 6,
  },
  suggestedAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: "center",
    alignItems: "center",
  },
  suggestedAvatarText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  suggestedName: { fontSize: 15, fontWeight: "500" },
  suggestedNum: { fontSize: 12.5, marginTop: 1 },
  saveChipBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  saveChipText: { fontSize: 13, fontWeight: "600" },

  keypadSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 14,
    elevation: 18,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
  },
  dialDisplayRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    minHeight: 42,
    marginBottom: 8,
  },
  dialDisplayText: {
    fontWeight: "600",
    letterSpacing: 1.2,
  },
  inlineSimSelector: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  inlineSimText: { fontSize: 12, fontWeight: "600" },
  backspaceBtn: {
    padding: 8,
    justifyContent: "center",
    alignItems: "center",
  },

  keypadGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  keypadKey: {
    width: "31.5%",
    height: 58,
    borderRadius: 30,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 9,
  },
  keypadKeyPressed: {
    transform: [{ scale: 0.95 }],
  },
  keypadDigit: { fontSize: 26, fontWeight: "400", lineHeight: 29 },
  keypadLetters: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 1,
    marginTop: 1,
  },

  dialBottomActionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    marginTop: 2,
  },
  miniCircleAction: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: "center",
    alignItems: "center",
  },
  greenCallPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    height: 52,
    paddingHorizontal: 32,
    borderRadius: 26,
    elevation: 3,
  },
  greenCallPillText: {
    fontSize: 16,
    fontWeight: "700",
  },
  simMiniPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
  },
  simMiniPillText: { fontSize: 12, fontWeight: "700" },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 18,
  },
  detailModalBox: {
    width: "100%",
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    maxHeight: "90%",
  },
  detailHeader: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  detailName: { fontSize: 19, fontWeight: "700" },
  detailNumber: { fontSize: 13, marginTop: 2 },
  modalCloseBtn: { padding: 6, borderRadius: 12 },

  detailMetaCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  detailMetaType: { fontSize: 13, fontWeight: "700" },

  detailCallRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  detailActionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  detailTileBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
  },
  detailTileText: { fontSize: 12, fontWeight: "600" },

  aiInsightCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  aiInsightTitle: { fontSize: 13, fontWeight: "700" },
  aiRoadmapPill: {
    backgroundColor: "#EDE9FE",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  aiRoadmapText: { fontSize: 10, fontWeight: "700", color: "#7C3AED" },
  aiSummaryBody: { fontSize: 13, lineHeight: 18 },

  smallModalBox: {
    width: "100%",
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
  },
  smallModalTitle: { fontSize: 16, fontWeight: "700" },
  smallModalSub: { fontSize: 12, marginTop: 2 },

  utilityStrip: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 6,
    paddingRight: 12,
  },
  utilityPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  utilityPillText: {
    fontSize: 12,
    fontWeight: "600",
  },
  autoCallerBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  stopAutoBtn: {
    backgroundColor: "#EF4444",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  stopAutoBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  keypadHeaderPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  keypadHeaderPillText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  simPickerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  presetCountChip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
});
