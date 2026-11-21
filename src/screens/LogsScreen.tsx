import React, { useContext, useState, useMemo } from "react";
import {
  View,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Modal,
  ScrollView,
} from "react-native";
import { AppContext, Log } from "../context/AppContext";
import { Text, Appbar, Chip, Button, TextInput, Card, Divider } from "react-native-paper";
import { colors } from "../theme/theme";
import {
  CheckCircle2,
  XCircle,
  RefreshCcw,
  RotateCw,
  Trash2,
  PhoneMissed,
  PhoneCall,
  Sparkles,
  Send,
  Calendar,
  User,
  ChevronLeft,
  ChevronRight,
  X,
  Ban,
  ShieldCheck,
  Clock,
  MessageSquare,
} from "lucide-react-native";

type GroupedContact = {
  key: string;
  phoneNumber: string;
  contactName: string | null;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  lastMessage: string;
  lastTimestamp: string | number;
  isBlocked: boolean;
  contactId?: string;
};

export default function LogsScreen({ navigation }: { navigation?: any }) {
  const {
    logs,
    contacts,
    refreshLogs,
    retryFailedLog,
    clearLogs,
    blockContact,
    unblockContact,
    deleteContactLogs,
    deleteSingleLog,
  } = useContext(AppContext);

  // Date filter mode: "today" (default), "yesterday", "custom", or "all"
  const [dateMode, setDateMode] = useState<"today" | "yesterday" | "custom" | "all">("today");
  const [selectedCustomDate, setSelectedCustomDate] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });

  // Status filter: "all" | "sent" | "failed"
  const [statusFilter, setStatusFilter] = useState<"all" | "sent" | "failed">("all");
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [dateModalVisible, setDateModalVisible] = useState(false);

  // Contact Dialog state
  const [activeContactNumber, setActiveContactNumber] = useState<string | null>(null);

  // Helper to extract YYYY-MM-DD in local time
  const toLocalDateString = (timestampOrId?: string | number): string => {
    if (!timestampOrId) return "";
    const d = new Date(timestampOrId);
    if (isNaN(d.getTime())) return "";
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const todayKey = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  const yesterdayKey = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  // Distinct dates present in logs with counts
  const availableDatesWithCounts = useMemo(() => {
    const map = new Map<string, number>();
    logs.forEach((l) => {
      const key = toLocalDateString(l.timestamp || l.id);
      if (key) {
        map.set(key, (map.get(key) || 0) + 1);
      }
    });
    return Array.from(map.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [logs]);

  // Logs filtered by date
  const dateFilteredLogs = useMemo(() => {
    return logs.filter((l) => {
      const key = toLocalDateString(l.timestamp || l.id);
      if (dateMode === "today") return key === todayKey;
      if (dateMode === "yesterday") return key === yesterdayKey;
      if (dateMode === "custom") return key === selectedCustomDate;
      return true; // "all"
    });
  }, [logs, dateMode, todayKey, yesterdayKey, selectedCustomDate]);

  // Counts for the currently active date filter
  const dateTotalCount = dateFilteredLogs.length;
  const dateSentCount = dateFilteredLogs.filter((l) => l.status === "sent").length;
  const dateFailedCount = dateFilteredLogs.filter((l) => l.status === "failed").length;

  // Counts for the date tabs
  const todayCount = useMemo(
    () => logs.filter((l) => toLocalDateString(l.timestamp || l.id) === todayKey).length,
    [logs, todayKey]
  );
  const yesterdayCount = useMemo(
    () => logs.filter((l) => toLocalDateString(l.timestamp || l.id) === yesterdayKey).length,
    [logs, yesterdayKey]
  );

  // Look up contact name for a number
  const resolveContactName = (number: string, storedName?: string): string | null => {
    if (storedName && storedName.trim()) {
      return storedName.trim();
    }
    const cleanNum = number.replace(/[^0-9]/g, "").slice(-10);
    if (!cleanNum) return null;

    const match = contacts.find((c) => {
      const cClean = c.number.replace(/[^0-9]/g, "").slice(-10);
      return cClean && cClean === cleanNum;
    });
    return match?.name || null;
  };

  // Check if a number is blocked in contacts
  const isNumberBlocked = (number: string): boolean => {
    const cleanNum = number.replace(/[^0-9]/g, "").slice(-10);
    if (!cleanNum) return false;
    const match = contacts.find((c) => {
      const cClean = c.number.replace(/[^0-9]/g, "").slice(-10);
      return cClean && cClean === cleanNum;
    });
    return !!match?.blocked;
  };

  // Grouped contacts for "All Dates" mode
  const groupedContacts = useMemo((): GroupedContact[] => {
    if (dateMode !== "all") return [];

    const map = new Map<string, Log[]>();
    logs.forEach((l) => {
      const key = l.number.replace(/[^0-9]/g, "").slice(-10) || l.number;
      const arr = map.get(key) || [];
      arr.push(l);
      map.set(key, arr);
    });

    const groups: GroupedContact[] = [];
    map.forEach((contactLogs, key) => {
      // sort logs descending by time
      const sorted = [...contactLogs].sort((a, b) => {
        const timeA = a.timestamp ? new Date(a.timestamp).getTime() : a.id;
        const timeB = b.timestamp ? new Date(b.timestamp).getTime() : b.id;
        return timeB - timeA;
      });

      const representative = sorted[0];
      const phoneNumber = representative.number;
      const contactName = resolveContactName(phoneNumber, representative.contactName);
      const isBlocked = isNumberBlocked(phoneNumber);

      // filter by statusFilter if not "all"
      const matchingStatus = sorted.filter((l) => {
        if (statusFilter === "sent") return l.status === "sent";
        if (statusFilter === "failed") return l.status === "failed";
        return true;
      });

      if (matchingStatus.length > 0) {
        groups.push({
          key,
          phoneNumber,
          contactName,
          totalCount: sorted.length,
          sentCount: sorted.filter((l) => l.status === "sent").length,
          failedCount: sorted.filter((l) => l.status === "failed").length,
          lastMessage: representative.message,
          lastTimestamp: representative.timestamp || representative.id,
          isBlocked,
        });
      }
    });

    // Sort by latest message date descending
    return groups.sort((a, b) => {
      const timeA = typeof a.lastTimestamp === "string" ? new Date(a.lastTimestamp).getTime() : a.lastTimestamp;
      const timeB = typeof b.lastTimestamp === "string" ? new Date(b.lastTimestamp).getTime() : b.lastTimestamp;
      return timeB - timeA;
    });
  }, [logs, dateMode, contacts, statusFilter]);

  // Final filtered logs for specific date modes (Today, Yesterday, Custom)
  const finalFilteredLogs = useMemo(() => {
    if (dateMode === "all") return [];
    return dateFilteredLogs.filter((l) => {
      if (statusFilter === "sent") return l.status === "sent";
      if (statusFilter === "failed") return l.status === "failed";
      return true;
    });
  }, [dateFilteredLogs, statusFilter, dateMode]);

  // Logs for active contact in the dialog
  const activeContactLogs = useMemo(() => {
    if (!activeContactNumber) return [];
    const cleanActive = activeContactNumber.replace(/[^0-9]/g, "").slice(-10);
    return logs
      .filter((l) => {
        const clean = l.number.replace(/[^0-9]/g, "").slice(-10);
        return clean === cleanActive || l.number === activeContactNumber;
      })
      .sort((a, b) => {
        const timeA = a.timestamp ? new Date(a.timestamp).getTime() : a.id;
        const timeB = b.timestamp ? new Date(b.timestamp).getTime() : b.id;
        return timeB - timeA;
      });
  }, [logs, activeContactNumber]);

  const activeContactDetails = useMemo(() => {
    if (!activeContactNumber) return null;
    const name = resolveContactName(activeContactNumber);
    const blocked = isNumberBlocked(activeContactNumber);
    const total = activeContactLogs.length;
    const sent = activeContactLogs.filter((l) => l.status === "sent").length;
    const failed = activeContactLogs.filter((l) => l.status === "failed").length;

    return {
      name,
      number: activeContactNumber,
      blocked,
      total,
      sent,
      failed,
    };
  }, [activeContactNumber, activeContactLogs, contacts]);

  const handleRetry = async (id: number) => {
    setRetryingId(id);
    const success = await retryFailedLog(id);
    setRetryingId(null);
    if (!success) {
      Alert.alert(
        "Retry Failed",
        "Could not dispatch SMS. Check SIM signal or carrier balance."
      );
    }
  };

  const handleClear = () => {
    Alert.alert(
      "Clear All Logs",
      "Are you sure you want to delete all transmission logs?",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Clear", style: "destructive", onPress: clearLogs },
      ]
    );
  };

  const handleDeleteContactLogs = (phoneNumber: string) => {
    Alert.alert(
      "Delete Contact Logs",
      `Delete all recorded message logs for ${phoneNumber}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            await deleteContactLogs(phoneNumber);
            setActiveContactNumber(null);
          },
        },
      ]
    );
  };

  const handleToggleBlockContact = async (phoneNumber: string, contactName?: string | null) => {
    const isBlocked = isNumberBlocked(phoneNumber);
    if (isBlocked) {
      await unblockContact(phoneNumber);
      Alert.alert("Contact Unblocked", `${contactName || phoneNumber} is now unblocked.`);
    } else {
      Alert.alert(
        "Block Contact",
        `Block ${contactName || phoneNumber}? They will no longer receive automated messages.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Block",
            style: "destructive",
            onPress: async () => {
              await blockContact(phoneNumber, contactName || undefined);
            },
          },
        ]
      );
    }
  };

  const getTriggerIcon = (trigger?: string) => {
    switch (trigger) {
      case "missed_call":
        return <PhoneMissed color="#DC2626" size={14} />;
      case "call_ended":
        return <PhoneCall color="#16A34A" size={14} />;
      case "campaign":
        return <Sparkles color="#2563EB" size={14} />;
      default:
        return <Send color="#64748B" size={14} />;
    }
  };

  const getDateFilterTitle = () => {
    if (dateMode === "today") return "Today";
    if (dateMode === "yesterday") return "Yesterday";
    if (dateMode === "custom") return selectedCustomDate;
    return "All Time (Grouped by Contact)";
  };

  const adjustCustomDate = (offsetDays: number) => {
    try {
      const parts = selectedCustomDate.split("-").map(Number);
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      d.setDate(d.getDate() + offsetDays);
      const nextKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      setSelectedCustomDate(nextKey);
      setDateMode("custom");
    } catch (e) {}
  };

  const formatFullDateTime = (timestampOrId?: string | number) => {
    if (!timestampOrId) return "";
    const d = new Date(timestampOrId);
    if (isNaN(d.getTime())) return "";
    return `${d.toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" })}, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  };

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.header}>
        {navigation?.canGoBack() && (
          <Appbar.BackAction onPress={() => navigation.goBack()} />
        )}
        <Appbar.Content
          title="Delivery Audit Logs"
          subtitle={
            dateMode === "all"
              ? `${groupedContacts.length} contacts (${logs.length} total messages)`
              : `${dateTotalCount} messages (${getDateFilterTitle()})`
          }
          titleStyle={styles.headerTitle}
        />
        <Appbar.Action
          icon={() => <Trash2 color="#EF4444" size={20} />}
          onPress={handleClear}
        />
        <Appbar.Action
          icon={() => <RefreshCcw color="#2563EB" size={20} />}
          onPress={refreshLogs}
        />
      </Appbar.Header>

      <View style={styles.content}>
        {/* 1. Date Filtration Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.dateFilterScroll}
          contentContainerStyle={styles.dateFilterContent}
        >
          <Chip
            selected={dateMode === "today"}
            onPress={() => setDateMode("today")}
            style={[styles.dateChip, dateMode === "today" && styles.dateChipActive]}
            textStyle={[styles.dateChipText, dateMode === "today" && styles.dateChipTextActive]}
            icon={() => <Calendar size={14} color={dateMode === "today" ? "#2563EB" : "#64748B"} />}
          >
            Today ({todayCount})
          </Chip>

          <Chip
            selected={dateMode === "yesterday"}
            onPress={() => setDateMode("yesterday")}
            style={[styles.dateChip, dateMode === "yesterday" && styles.dateChipActive]}
            textStyle={[styles.dateChipText, dateMode === "yesterday" && styles.dateChipTextActive]}
            icon={() => <Calendar size={14} color={dateMode === "yesterday" ? "#2563EB" : "#64748B"} />}
          >
            Yesterday ({yesterdayCount})
          </Chip>

          <Chip
            selected={dateMode === "custom"}
            onPress={() => setDateModalVisible(true)}
            style={[styles.dateChip, dateMode === "custom" && styles.dateChipActive]}
            textStyle={[styles.dateChipText, dateMode === "custom" && styles.dateChipTextActive]}
            icon={() => (
              <Calendar
                size={14}
                color={dateMode === "custom" ? "#2563EB" : "#64748B"}
              />
            )}
          >
            {dateMode === "custom" ? selectedCustomDate : "Select Date"}
          </Chip>

          <Chip
            selected={dateMode === "all"}
            onPress={() => setDateMode("all")}
            style={[styles.dateChip, dateMode === "all" && styles.dateChipActive]}
            textStyle={[styles.dateChipText, dateMode === "all" && styles.dateChipTextActive]}
          >
            All Dates ({logs.length})
          </Chip>
        </ScrollView>

        {/* Custom Date Navigator bar if in custom date mode */}
        {dateMode === "custom" && (
          <View style={styles.customDateBar}>
            <TouchableOpacity
              onPress={() => adjustCustomDate(-1)}
              style={styles.dateNavBtn}
            >
              <ChevronLeft size={18} color="#2563EB" />
              <Text style={styles.dateNavBtnText}>Prev Day</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setDateModalVisible(true)}
              style={styles.dateNavCenter}
            >
              <Calendar size={16} color="#2563EB" />
              <Text style={styles.dateNavCenterText}>{selectedCustomDate}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => adjustCustomDate(1)}
              style={styles.dateNavBtn}
            >
              <Text style={styles.dateNavBtnText}>Next Day</Text>
              <ChevronRight size={18} color="#2563EB" />
            </TouchableOpacity>
          </View>
        )}

        {/* 2. Message Count Summary Card for Selected Date */}
        <Card style={styles.kpiCard}>
          <Card.Content style={styles.kpiContent}>
            <View style={styles.kpiItem}>
              <Text style={styles.kpiNumber}>
                {dateMode === "all" ? logs.length : dateTotalCount}
              </Text>
              <Text style={styles.kpiLabel}>Messages</Text>
            </View>
            <View style={styles.kpiDivider} />
            <View style={styles.kpiItem}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <CheckCircle2 color="#10B981" size={14} />
                <Text style={[styles.kpiNumber, { color: "#16A34A" }]}>
                  {dateMode === "all"
                    ? logs.filter((l) => l.status === "sent").length
                    : dateSentCount}
                </Text>
              </View>
              <Text style={styles.kpiLabel}>Delivered</Text>
            </View>
            <View style={styles.kpiDivider} />
            <View style={styles.kpiItem}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <XCircle color="#EF4444" size={14} />
                <Text style={[styles.kpiNumber, { color: "#DC2626" }]}>
                  {dateMode === "all"
                    ? logs.filter((l) => l.status === "failed").length
                    : dateFailedCount}
                </Text>
              </View>
              <Text style={styles.kpiLabel}>Failed</Text>
            </View>
          </Card.Content>
        </Card>

        {/* 3. Status Filter Pills */}
        <View style={styles.filterRow}>
          <Chip
            selected={statusFilter === "all"}
            onPress={() => setStatusFilter("all")}
            style={[
              styles.filterChip,
              statusFilter === "all" && styles.filterChipActive,
            ]}
          >
            All ({dateMode === "all" ? logs.length : dateTotalCount})
          </Chip>
          <Chip
            selected={statusFilter === "sent"}
            onPress={() => setStatusFilter("sent")}
            style={[
              styles.filterChip,
              statusFilter === "sent" && { backgroundColor: "#DCFCE7" },
            ]}
            textStyle={{
              color: statusFilter === "sent" ? "#166534" : "#64748B",
              fontWeight: "700",
            }}
          >
            Delivered ({dateMode === "all" ? logs.filter((l) => l.status === "sent").length : dateSentCount})
          </Chip>
          <Chip
            selected={statusFilter === "failed"}
            onPress={() => setStatusFilter("failed")}
            style={[
              styles.filterChip,
              statusFilter === "failed" && { backgroundColor: "#FEE2E2" },
            ]}
            textStyle={{
              color: statusFilter === "failed" ? "#991B1B" : "#64748B",
              fontWeight: "700",
            }}
          >
            Failed ({dateMode === "all" ? logs.filter((l) => l.status === "failed").length : dateFailedCount})
          </Chip>
        </View>

        {/* 4. Display Logs (Grouped in 'All Dates' mode; individual cards in day-filter modes) */}
        {dateMode === "all" ? (
          <FlatList
            data={groupedContacts}
            keyExtractor={(item) => item.key}
            initialNumToRender={15}
            renderItem={({ item }) => {
              const timeStr = formatFullDateTime(item.lastTimestamp);

              return (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => setActiveContactNumber(item.phoneNumber)}
                  style={styles.logCard}
                >
                  <View style={styles.cardHeader}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                      <View style={[styles.avatarBox, item.isBlocked && { backgroundColor: "#FEE2E2" }]}>
                        {item.isBlocked ? (
                          <Ban size={18} color="#DC2626" />
                        ) : (
                          <User size={18} color="#2563EB" />
                        )}
                      </View>

                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <Text style={styles.logContactName} numberOfLines={1}>
                            {item.contactName || item.phoneNumber}
                          </Text>
                          {item.isBlocked && (
                            <View style={styles.blockedBadge}>
                              <Text style={styles.blockedBadgeText}>Blocked</Text>
                            </View>
                          )}
                        </View>
                        {item.contactName && (
                          <Text style={styles.logNumberSub}>{item.phoneNumber}</Text>
                        )}
                      </View>
                    </View>

                    <View style={{ alignItems: "flex-end", gap: 4 }}>
                      <View style={styles.countBadge}>
                        <MessageSquare size={11} color="#2563EB" />
                        <Text style={styles.countBadgeText}>
                          {item.totalCount} {item.totalCount === 1 ? "SMS" : "SMS"}
                        </Text>
                      </View>
                      <Text style={styles.timeText}>{timeStr.split(",")[0]}</Text>
                    </View>
                  </View>

                  <Text style={styles.logMessageSnippet} numberOfLines={2}>
                    {item.lastMessage}
                  </Text>

                  <View style={styles.groupFooter}>
                    <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                      <Text style={styles.groupStatDelivered}>
                        ✓ {item.sentCount} sent
                      </Text>
                      {item.failedCount > 0 && (
                        <Text style={styles.groupStatFailed}>
                          ✕ {item.failedCount} failed
                        </Text>
                      )}
                    </View>

                    <Text style={styles.tapViewHistoryText}>
                      View History ({item.totalCount}) →
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyView}>
                <Calendar size={36} color="#CBD5E1" style={{ marginBottom: 8 }} />
                <Text style={styles.emptyText}>No contact logs recorded yet</Text>
              </View>
            }
          />
        ) : (
          <FlatList
            data={finalFilteredLogs}
            keyExtractor={(item) => item.id.toString()}
            initialNumToRender={15}
            renderItem={({ item }) => {
              const isSent = item.status === "sent";
              const contactName = resolveContactName(item.number, item.contactName);
              const isBlocked = isNumberBlocked(item.number);
              const timeStr = item.timestamp
                ? new Date(item.timestamp).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : new Date(item.id).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  });

              return (
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setActiveContactNumber(item.number)}
                  style={styles.logCard}
                >
                  <View style={styles.cardHeader}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                      {isSent ? (
                        <CheckCircle2 color="#10B981" size={20} />
                      ) : (
                        <XCircle color="#EF4444" size={20} />
                      )}

                      <View style={{ flex: 1 }}>
                        {contactName ? (
                          <View>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                              <User size={13} color="#2563EB" />
                              <Text style={styles.logContactName} numberOfLines={1}>
                                {contactName}
                              </Text>
                              {isBlocked && (
                                <View style={styles.blockedBadge}>
                                  <Text style={styles.blockedBadgeText}>Blocked</Text>
                                </View>
                              )}
                            </View>
                            <Text style={styles.logNumberSub}>{item.number}</Text>
                          </View>
                        ) : (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                            <Text style={styles.logNumber}>{item.number}</Text>
                            {isBlocked && (
                              <View style={styles.blockedBadge}>
                                <Text style={styles.blockedBadgeText}>Blocked</Text>
                              </View>
                            )}
                          </View>
                        )}
                      </View>
                    </View>

                    <View style={{ alignItems: "flex-end", gap: 4 }}>
                      <View style={styles.triggerBadge}>
                        {getTriggerIcon(item.trigger)}
                        <Text style={styles.triggerText}>
                          {(item.trigger || "manual").replace("_", " ")}
                        </Text>
                      </View>
                      <Text style={styles.timeText}>{timeStr}</Text>
                    </View>
                  </View>

                  <Text style={styles.logMessage}>{item.message}</Text>

                  <View style={styles.cardFooterActions}>
                    <Text style={styles.tapToViewHistoryHint}>
                      Tap to view contact log & options →
                    </Text>

                    {!isSent && (
                      <Button
                        mode="outlined"
                        icon={() => <RotateCw color={colors.danger} size={13} />}
                        onPress={() => handleRetry(item.id)}
                        loading={retryingId === item.id}
                        compact
                        style={[
                          styles.retryBtn,
                          {
                            borderColor: colors.dangerBorder,
                            backgroundColor: colors.dangerBg,
                          },
                        ]}
                        textColor={colors.danger}
                      >
                        Retry
                      </Button>
                    )}
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyView}>
                <Calendar size={36} color="#CBD5E1" style={{ marginBottom: 8 }} />
                <Text style={styles.emptyText}>
                  No messages recorded for {getDateFilterTitle()}
                </Text>
              </View>
            }
          />
        )}
      </View>

      {/* 5. Contact History & Action Dialog / Modal */}
      <Modal
        visible={activeContactNumber !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveContactNumber(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.contactModalBox}>
            {activeContactDetails && (
              <>
                {/* Modal Header */}
                <View style={styles.contactModalHeader}>
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <Text style={styles.contactModalTitle} numberOfLines={1}>
                        {activeContactDetails.name || activeContactDetails.number}
                      </Text>
                      {activeContactDetails.blocked && (
                        <View style={styles.blockedBadge}>
                          <Text style={styles.blockedBadgeText}>Blocked</Text>
                        </View>
                      )}
                    </View>
                    {activeContactDetails.name && (
                      <Text style={styles.contactModalSubtitle}>
                        {activeContactDetails.number}
                      </Text>
                    )}
                  </View>

                  <TouchableOpacity
                    onPress={() => setActiveContactNumber(null)}
                    style={styles.modalCloseBtn}
                  >
                    <X size={20} color="#64748B" />
                  </TouchableOpacity>
                </View>

                {/* Quick Action Buttons: Block / Unblock & Delete Logs */}
                <View style={styles.contactActionRow}>
                  <Button
                    mode={activeContactDetails.blocked ? "outlined" : "contained"}
                    icon={() =>
                      activeContactDetails.blocked ? (
                        <ShieldCheck color="#16A34A" size={16} />
                      ) : (
                        <Ban color="#FFFFFF" size={16} />
                      )
                    }
                    onPress={() =>
                      handleToggleBlockContact(
                        activeContactDetails.number,
                        activeContactDetails.name
                      )
                    }
                    buttonColor={activeContactDetails.blocked ? undefined : "#DC2626"}
                    textColor={activeContactDetails.blocked ? "#16A34A" : "#FFFFFF"}
                    style={[
                      styles.contactActionBtn,
                      activeContactDetails.blocked && { borderColor: "#16A34A" },
                    ]}
                    compact
                  >
                    {activeContactDetails.blocked ? "Unblock Contact" : "Block Contact"}
                  </Button>

                  <Button
                    mode="outlined"
                    icon={() => <Trash2 color="#DC2626" size={16} />}
                    onPress={() => handleDeleteContactLogs(activeContactDetails.number)}
                    textColor="#DC2626"
                    style={[styles.contactActionBtn, { borderColor: "#FCA5A5", backgroundColor: "#FEF2F2" }]}
                    compact
                  >
                    Delete All Logs
                  </Button>
                </View>

                {/* Summary Strip */}
                <View style={styles.contactStatsBar}>
                  <Text style={styles.contactStatItem}>
                    Total: <Text style={{ fontWeight: "700" }}>{activeContactDetails.total}</Text>
                  </Text>
                  <Text style={styles.contactStatDivider}>•</Text>
                  <Text style={[styles.contactStatItem, { color: "#16A34A" }]}>
                    Delivered: <Text style={{ fontWeight: "700" }}>{activeContactDetails.sent}</Text>
                  </Text>
                  {activeContactDetails.failed > 0 && (
                    <>
                      <Text style={styles.contactStatDivider}>•</Text>
                      <Text style={[styles.contactStatItem, { color: "#DC2626" }]}>
                        Failed: <Text style={{ fontWeight: "700" }}>{activeContactDetails.failed}</Text>
                      </Text>
                    </>
                  )}
                </View>

                <Divider style={{ marginVertical: 8 }} />

                {/* Message Log List for Contact */}
                <Text style={styles.historySectionTitle}>
                  Transmission History ({activeContactLogs.length})
                </Text>

                <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={true}>
                  {activeContactLogs.map((logItem) => {
                    const isSent = logItem.status === "sent";
                    const formattedTime = formatFullDateTime(
                      logItem.timestamp || logItem.id
                    );

                    return (
                      <View key={logItem.id} style={styles.historyLogCard}>
                        <View style={styles.historyLogHeader}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            {isSent ? (
                              <CheckCircle2 color="#10B981" size={16} />
                            ) : (
                              <XCircle color="#EF4444" size={16} />
                            )}
                            <View style={styles.triggerBadge}>
                              {getTriggerIcon(logItem.trigger)}
                              <Text style={styles.triggerText}>
                                {(logItem.trigger || "manual").replace("_", " ")}
                              </Text>
                            </View>
                          </View>

                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                              <Clock size={11} color="#94A3B8" />
                              <Text style={styles.timeText}>{formattedTime}</Text>
                            </View>

                            <TouchableOpacity
                              onPress={() => deleteSingleLog(logItem.id)}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                              <Trash2 size={13} color="#94A3B8" />
                            </TouchableOpacity>
                          </View>
                        </View>

                        <Text style={styles.historyLogMessage}>{logItem.message}</Text>

                        {!isSent && (
                          <View style={{ flexDirection: "row", justifyContent: "flex-end", marginTop: 4 }}>
                            <Button
                              mode="text"
                              compact
                              icon={() => <RotateCw color={colors.danger} size={12} />}
                              onPress={() => handleRetry(logItem.id)}
                              textColor={colors.danger}
                            >
                              Retry
                            </Button>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Date Picker & History Modal */}
      <Modal
        visible={dateModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDateModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Calendar size={18} color="#2563EB" />
                <Text style={styles.modalTitle}>Select Date</Text>
              </View>
              <TouchableOpacity onPress={() => setDateModalVisible(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              Enter or pick a date to view message counts & logs:
            </Text>

            <TextInput
              mode="outlined"
              label="Date (YYYY-MM-DD)"
              value={selectedCustomDate}
              onChangeText={setSelectedCustomDate}
              placeholder="e.g. 2026-11-20"
              style={{ marginBottom: 14, backgroundColor: "#FFFFFF" }}
              right={
                <TextInput.Icon
                  icon={() => <Calendar size={18} color="#2563EB" />}
                  onPress={() => {}}
                />
              }
            />

            <Button
              mode="contained"
              onPress={() => {
                setDateMode("custom");
                setDateModalVisible(false);
              }}
              style={{ marginBottom: 16 }}
              buttonColor="#2563EB"
            >
              Apply Selected Date
            </Button>

            {availableDatesWithCounts.length > 0 && (
              <View>
                <Text style={styles.activeDatesTitle}>Recent Activity Dates:</Text>
                <ScrollView style={{ maxHeight: 180 }}>
                  {availableDatesWithCounts.map(({ date, count }) => (
                    <TouchableOpacity
                      key={date}
                      style={[
                        styles.dateListItem,
                        selectedCustomDate === date && styles.dateListItemActive,
                      ]}
                      onPress={() => {
                        setSelectedCustomDate(date);
                        setDateMode("custom");
                        setDateModalVisible(false);
                      }}
                    >
                      <Text
                        style={[
                          styles.dateListItemText,
                          selectedCustomDate === date && styles.dateListItemTextActive,
                        ]}
                      >
                        {date} {date === todayKey ? "(Today)" : date === yesterdayKey ? "(Yesterday)" : ""}
                      </Text>
                      <View style={styles.dateListBadge}>
                        <Text style={styles.dateListBadgeText}>{count} msgs</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  header: {
    backgroundColor: "#FFFFFF",
    elevation: 2,
    paddingHorizontal: 12,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
  },
  content: {
    flex: 1,
    padding: 16,
  },
  dateFilterScroll: {
    maxHeight: 44,
    marginBottom: 8,
  },
  dateFilterContent: {
    flexDirection: "row",
    gap: 8,
    paddingRight: 16,
  },
  dateChip: {
    backgroundColor: "#FFFFFF",
    borderColor: "#E2E8F0",
    borderWidth: 1,
  },
  dateChipActive: {
    backgroundColor: "#EFF6FF",
    borderColor: "#2563EB",
  },
  dateChipText: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "600",
  },
  dateChipTextActive: {
    color: "#2563EB",
    fontWeight: "700",
  },
  customDateBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginBottom: 10,
  },
  dateNavBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    padding: 4,
  },
  dateNavBtnText: {
    fontSize: 12,
    color: "#2563EB",
    fontWeight: "600",
  },
  dateNavCenter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  dateNavCenterText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
  },
  kpiCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    marginBottom: 10,
    elevation: 1,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  kpiContent: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingVertical: 10,
  },
  kpiItem: {
    alignItems: "center",
  },
  kpiNumber: {
    fontSize: 18,
    fontWeight: "800",
    color: "#0F172A",
  },
  kpiLabel: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "600",
    marginTop: 2,
  },
  kpiDivider: {
    width: 1,
    height: 24,
    backgroundColor: "#E2E8F0",
  },
  filterRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 12,
  },
  filterChip: {
    backgroundColor: "#FFFFFF",
  },
  filterChipActive: {
    backgroundColor: "#DBEAFE",
  },
  logCard: {
    backgroundColor: "#FFFFFF",
    padding: 14,
    marginBottom: 10,
    borderRadius: 14,
    elevation: 1,
    borderWidth: 1,
    borderColor: "#F1F5F9",
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 8,
  },
  avatarBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  logContactName: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
  },
  logNumberSub: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "500",
    marginTop: 1,
  },
  logNumber: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  countBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  blockedBadge: {
    backgroundColor: "#FEE2E2",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  blockedBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#B91C1C",
  },
  triggerBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  triggerText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#475569",
    textTransform: "capitalize",
  },
  timeText: {
    fontSize: 11,
    color: "#94A3B8",
  },
  logMessage: {
    fontSize: 13,
    color: "#334155",
    lineHeight: 18,
  },
  logMessageSnippet: {
    fontSize: 13,
    color: "#64748B",
    lineHeight: 18,
    marginTop: 2,
    marginBottom: 6,
  },
  groupFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  groupStatDelivered: {
    fontSize: 11,
    fontWeight: "600",
    color: "#16A34A",
  },
  groupStatFailed: {
    fontSize: 11,
    fontWeight: "600",
    color: "#DC2626",
  },
  tapViewHistoryText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#2563EB",
  },
  cardFooterActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 8,
  },
  tapToViewHistoryHint: {
    fontSize: 11,
    fontWeight: "600",
    color: "#94A3B8",
  },
  retryBtn: {
    backgroundColor: "#FEE2E2",
    borderRadius: 8,
  },
  emptyView: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
  },
  emptyText: {
    color: "#94A3B8",
    fontSize: 14,
    textAlign: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  contactModalBox: {
    backgroundColor: "#FFFFFF",
    width: "100%",
    maxWidth: 440,
    borderRadius: 18,
    padding: 18,
    elevation: 8,
    maxHeight: "85%",
  },
  contactModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  contactModalTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#0F172A",
  },
  contactModalSubtitle: {
    fontSize: 13,
    color: "#64748B",
    marginTop: 2,
    fontWeight: "500",
  },
  modalCloseBtn: {
    padding: 4,
  },
  contactActionRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  contactActionBtn: {
    flex: 1,
    borderRadius: 8,
  },
  contactStatsBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  contactStatItem: {
    fontSize: 12,
    color: "#475569",
  },
  contactStatDivider: {
    color: "#CBD5E1",
    marginHorizontal: 8,
  },
  historySectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
    marginBottom: 8,
  },
  historyLogCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  historyLogHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  historyLogMessage: {
    fontSize: 12,
    color: "#1E293B",
    lineHeight: 17,
  },
  modalBox: {
    backgroundColor: "#FFFFFF",
    width: "100%",
    maxWidth: 400,
    borderRadius: 16,
    padding: 20,
    elevation: 5,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },
  modalSub: {
    fontSize: 12,
    color: "#64748B",
    marginBottom: 12,
  },
  activeDatesTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
    marginBottom: 8,
  },
  dateListItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: "#F8FAFC",
    marginBottom: 6,
  },
  dateListItemActive: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  dateListItemText: {
    fontSize: 13,
    color: "#1E293B",
    fontWeight: "600",
  },
  dateListItemTextActive: {
    color: "#2563EB",
    fontWeight: "700",
  },
  dateListBadge: {
    backgroundColor: "#E2E8F0",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 12,
  },
  dateListBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#475569",
  },
});
