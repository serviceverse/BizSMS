import React, { useContext, useState, useEffect, useMemo } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Alert,
} from "react-native";
import {
  Text,
  Card,
  Button,
  Appbar,
  TextInput,
  Chip,
  ProgressBar,
  Divider,
  Searchbar,
  Badge,
} from "react-native-paper";
import {
  Sparkles,
  Send,
  Calendar,
  Users,
  CheckCircle,
  Clock,
  Trash2,
  Play,
  X,
  MessageSquare,
  Plus,
  RefreshCw,
  Phone,
  PhoneCall,
  UserPlus,
  CheckCircle2,
  Check,
  Star,
  RotateCcw,
  Search,
} from "lucide-react-native";
import { AppContext, Campaign } from "../context/AppContext";
import { PRESET_TEMPLATES } from "../services/templatePresets";
import { calculateSmsParts } from "../services/smsService";
import RichTextEditor from "../components/RichTextEditor";
import { useAppTheme, AppColorPalette } from "../theme/theme";

export default function CampaignsScreen() {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const {
    campaigns,
    createCampaign,
    cancelCampaign,
    executeCampaignNow,
    contacts,
    refreshContacts,
    toggleFavoriteContact,
    updateFavoritesBulk,
    logs,
    automations,
    replaceTags,
    simCards,
    getSelectedSim,
    getSimDisplayLabel,
    getSimOperator,
    getSimPhoneNumber,
    setSelectedSimId,
  } = useContext(AppContext);

  const [modalVisible, setModalVisible] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<
    "festival" | "offer" | "reminder" | "general"
  >("festival");
  const [message, setMessage] = useState("");
  const [selectedContacts, setSelectedContacts] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSending, setIsSending] = useState(false);

  // Audience Selection Modes: "contacts" | "favorites" | "manual" | "recent"
  const [audienceTab, setAudienceTab] = useState<"contacts" | "favorites" | "manual" | "recent">("contacts");
  const [manualInput, setManualInput] = useState("");
  const [isSyncingContacts, setIsSyncingContacts] = useState(false);
  const [displayLimit, setDisplayLimit] = useState(40);

  useEffect(() => {
    if (contacts.length === 0) {
      refreshContacts();
    }
  }, []);

  // Reset pagination limit on search or tab change
  useEffect(() => {
    setDisplayLimit(40);
  }, [searchQuery, audienceTab]);

  const selectedSim = getSelectedSim();

  // Fast O(1) set lookup for selected contact numbers
  const selectedContactsSet = useMemo(
    () => new Set(selectedContacts),
    [selectedContacts]
  );

  // Fast O(1) contact details lookup by cleaned phone number
  const contactsMap = useMemo(() => {
    const map = new Map<string, (typeof contacts)[0]>();
    for (const c of contacts) {
      const clean = c.number.replace(/[^0-9+]/g, "").trim();
      if (clean) map.set(clean, c);
    }
    return map;
  }, [contacts]);

  // Favorite contacts memoized
  const favoriteContacts = useMemo(
    () => contacts.filter((c) => c.favorite && !c.blocked && c.number),
    [contacts]
  );

  // Filter contacts in modal based on search and tab
  const filteredContacts = useMemo(() => {
    const activeContactsList = audienceTab === "favorites" ? favoriteContacts : contacts;
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return activeContactsList.filter((c) => !c.blocked && c.number);
    }
    return activeContactsList.filter(
      (c) =>
        !c.blocked &&
        c.number &&
        (c.name.toLowerCase().includes(q) || c.number.includes(q))
    );
  }, [audienceTab, favoriteContacts, contacts, searchQuery]);

  // Sliced contacts for ultra-smooth 60fps rendering without ANR freeze
  const visibleContacts = useMemo(() => {
    return filteredContacts.slice(0, displayLimit);
  }, [filteredContacts, displayLimit]);

  const toggleContact = (number: string) => {
    const clean = number.replace(/[^0-9+]/g, "").trim();
    if (!clean) return;
    setSelectedContacts((prev) =>
      prev.includes(clean)
        ? prev.filter((n) => n !== clean)
        : [...prev, clean]
    );
  };

  const removeContact = (number: string) => {
    setSelectedContacts((prev) => prev.filter((n) => n !== number));
  };

  const handleResetForm = () => {
    Alert.alert(
      "Reset Broadcast Form?",
      "This will clear the message body, title, and selected contacts.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset All",
          style: "destructive",
          onPress: () => {
            setMessage("");
            setSelectedContacts([]);
            setTitle("");
            setManualInput("");
            setSearchQuery("");
          },
        },
      ]
    );
  };

  const handleResetMessageOnly = () => {
    setMessage("");
  };

  const selectAllFavorites = () => {
    const favNums = favoriteContacts
      .map((c) => c.number.replace(/[^0-9+]/g, "").trim())
      .filter((n) => n.length >= 7);
    if (favNums.length === 0) {
      Alert.alert(
        "No Favorites Found",
        "You haven't marked any contacts as favorites yet. Select contacts and tap 'Favorite All' or tap the ⭐ star icon next to any contact."
      );
      return;
    }
    setSelectedContacts(Array.from(new Set([...selectedContacts, ...favNums])));
    Alert.alert("Favorites Selected", `Added ${favNums.length} favorite contact(s) to audience.`);
  };

  const handleBulkUpdateFavorites = async (isFavorite: boolean) => {
    if (selectedContacts.length === 0) {
      Alert.alert("No Contacts Selected", "Please select at least 1 contact first.");
      return;
    }
    await updateFavoritesBulk(selectedContacts, isFavorite);
    Alert.alert(
      isFavorite ? "⭐ Favorites Updated" : "Removed from Favorites",
      isFavorite
        ? `Successfully saved all ${selectedContacts.length} selected numbers as Favorites!`
        : `Removed ${selectedContacts.length} numbers from Favorites.`
    );
  };

  const selectAllFiltered = () => {
    const numbers = filteredContacts
      .map((c) => c.number.replace(/[^0-9+]/g, "").trim())
      .filter((n) => n.length >= 7);
    if (numbers.length === 0) {
      Alert.alert("No Contacts Found", "No contacts match your current search query.");
      return;
    }
    setSelectedContacts(Array.from(new Set([...selectedContacts, ...numbers])));
  };

  const selectTopN = (count: number) => {
    const numbers = filteredContacts
      .slice(0, count)
      .map((c) => c.number.replace(/[^0-9+]/g, "").trim())
      .filter((n) => n.length >= 7);
    if (numbers.length === 0) {
      Alert.alert("No Contacts Available", "No phonebook contacts found to select.");
      return;
    }
    setSelectedContacts(Array.from(new Set([...selectedContacts, ...numbers])));
  };

  const clearSelection = () => {
    setSelectedContacts([]);
  };

  const handleSyncPhonebook = async () => {
    setIsSyncingContacts(true);
    await refreshContacts();
    setIsSyncingContacts(false);
  };

  const handleAddManualNumbers = () => {
    if (!manualInput.trim()) {
      Alert.alert("Input Required", "Please enter or paste phone numbers.");
      return;
    }
    const rawItems = manualInput.split(/[\n,; ]+/);
    const validNumbers: string[] = [];
    for (const item of rawItems) {
      const clean = item.replace(/[^0-9+]/g, "").trim();
      if (clean.length >= 7) {
        validNumbers.push(clean);
      }
    }
    if (validNumbers.length === 0) {
      Alert.alert(
        "Invalid Numbers",
        "Please enter valid phone numbers with at least 7-10 digits."
      );
      return;
    }
    const merged = Array.from(new Set([...selectedContacts, ...validNumbers]));
    setSelectedContacts(merged);
    setManualInput("");
    Alert.alert("Numbers Added", `Added ${validNumbers.length} recipient(s) to your audience.`);
  };

  const handleAddSelfNumber = () => {
    const simPhone = getSimPhoneNumber(selectedSim);
    if (!simPhone) {
      Alert.alert("No SIM Number", "Please set your phone number on Dashboard first.");
      return;
    }
    const clean = simPhone.replace(/[^0-9+]/g, "").trim();
    if (!selectedContacts.includes(clean)) {
      setSelectedContacts((prev) => [...prev, clean]);
      Alert.alert("Test Number Added", `Added active SIM (${simPhone}) to audience.`);
    }
  };

  // Recent callers from message/call logs
  const recentCallerNumbers = Array.from(
    new Set(
      logs
        .filter((l) => l.number && l.number.replace(/[^0-9]/g, "").length >= 7)
        .map((l) => l.number.replace(/[^0-9+]/g, "").trim())
    )
  );

  const handleAddRecentCallers = () => {
    if (recentCallerNumbers.length === 0) {
      Alert.alert("No Recent Callers", "No call history available yet to import.");
      return;
    }
    const merged = Array.from(new Set([...selectedContacts, ...recentCallerNumbers]));
    setSelectedContacts(merged);
    Alert.alert("Recent Callers Added", `Added ${recentCallerNumbers.length} caller(s) to your broadcast.`);
  };

  const handleApplyPreset = (text: string, titleStr: string) => {
    setMessage(text);
    if (!title) setTitle(titleStr);
  };

  const handleCreateAndSend = async (instantSend: boolean) => {
    if (!title.trim()) {
      Alert.alert("Missing Title", "Please give your broadcast a name.");
      return;
    }
    if (!message.trim()) {
      Alert.alert("Missing Message", "Please write or select a message template.");
      return;
    }
    if (selectedContacts.length === 0) {
      Alert.alert("No Contacts Selected", "Please select at least 1 contact.");
      return;
    }

    const newCamp = {
      title: title.trim(),
      category,
      message: message.trim(),
      targetNumbers: selectedContacts,
      scheduledAt: new Date().toISOString(),
      totalCount: selectedContacts.length,
    };

    setModalVisible(false);

    if (instantSend) {
      setIsSending(true);
      try {
        const created = await createCampaign(newCamp);
        await executeCampaignNow(created.id, created);
      } catch (err: any) {
        console.error("Instant broadcast error:", err);
      } finally {
        setIsSending(false);
      }
    } else {
      await createCampaign(newCamp);
    }

    // Reset form
    setTitle("");
    setMessage("");
    setSelectedContacts([]);
    setSearchQuery("");
  };

  const TAGS = [
    "{name}",
    "{business_name}",
    "{whatsapp}",
    "{maps_link}",
    "{catalog_link}",
  ];

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.header}>
        <Appbar.Content
          title="Campaigns & Offers"
          subtitle="Festival greetings & customer broadcasts"
          titleStyle={styles.headerTitle}
          subtitleStyle={{ color: colors.textMuted }}
        />
        <Button
          mode="contained"
          icon={() => <Sparkles color="white" size={16} />}
          onPress={() => setModalVisible(true)}
          buttonColor={colors.primary}
          textColor="#FFFFFF"
          style={styles.newCampaignBtn}
        >
          New Broadcast
        </Button>
      </Appbar.Header>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Sending Route Banner */}
        <Card style={styles.quotaBanner}>
          <Card.Content style={styles.quotaContent}>
            <View style={{ flex: 1 }}>
              <Text style={styles.quotaTitle}>SENDING FROM ACTIVE SIM:</Text>
              <Text style={{ fontSize: 14, fontWeight: "800", color: colors.textPrimary, marginTop: 2 }}>
                {selectedSim ? getSimDisplayLabel(selectedSim) : "Default SIM"}
              </Text>
              <Text style={{ fontSize: 12, color: colors.primary, fontWeight: "600", marginTop: 2 }}>
                Route Active & Ready for Broadcasts
              </Text>
            </View>
            <Chip style={styles.quotaChip} textStyle={{ color: colors.textInverse, fontWeight: "700" }}>
              SIM Connected
            </Chip>
          </Card.Content>
        </Card>

        {/* Campaigns List */}
        <Text style={styles.sectionHeader}>📋 Broadcast Campaigns</Text>

        {campaigns.length > 0 ? (
          campaigns.map((camp) => {
            const isCompleted = camp.status === "completed";
            const isRunning = camp.status === "running";
            const progress =
              camp.totalCount > 0 ? camp.sentCount / camp.totalCount : 0;

            return (
              <Card key={camp.id} style={styles.campaignCard}>
                <Card.Content>
                  <View style={styles.campaignHeader}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: "row", alignItems: "center" }}>
                        <Text style={styles.campTitle}>{camp.title}</Text>
                        <Badge
                          style={[
                            styles.statusBadge,
                            {
                              backgroundColor: isCompleted
                                ? colors.success
                                : isRunning
                                ? colors.warning
                                : colors.textMuted,
                              color: "#FFFFFF",
                            },
                          ]}
                        >
                          {camp.status.toUpperCase()}
                        </Badge>
                      </View>
                      <Text style={styles.campDate}>
                        Created: {new Date(camp.createdAt).toLocaleDateString()}
                      </Text>
                    </View>

                    {camp.status === "scheduled" && (
                      <TouchableOpacity
                        style={styles.playBtn}
                        onPress={() => executeCampaignNow(camp.id)}
                      >
                        <Play color="white" size={16} />
                      </TouchableOpacity>
                    )}
                  </View>

                  <Text style={styles.campMsgPreview} numberOfLines={2}>
                    {camp.message}
                  </Text>

                  <View style={{ marginVertical: 8 }}>
                    <View style={styles.campProgressRow}>
                      <Text style={styles.campProgressText}>
                        Delivered: {camp.sentCount} / {camp.totalCount} recipients
                      </Text>
                      <Text style={styles.campPercentText}>
                        {Math.round(progress * 100)}%
                      </Text>
                    </View>
                    <ProgressBar
                      progress={progress}
                      color={colors.primary}
                      style={styles.progressBar}
                    />
                  </View>

                  <View style={styles.campFooter}>
                    <Text style={styles.campCategoryText}>
                      🏷️ {camp.category.toUpperCase()}
                    </Text>
                    {camp.status === "scheduled" && (
                      <TouchableOpacity onPress={() => cancelCampaign(camp.id)}>
                        <Text style={{ color: colors.danger, fontSize: 12 }}>
                          Cancel
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </Card.Content>
              </Card>
            );
          })
        ) : (
          <Card style={styles.emptyCard}>
            <Card.Content style={styles.emptyContent}>
              <Sparkles color={colors.textPlaceholder} size={40} />
              <Text style={styles.emptyTitle}>No Campaigns Yet</Text>
              <Text style={styles.emptyDesc}>
                Create festival greetings, sweet shop offers, or clinic follow-up
                broadcasts using your SIM messaging route.
              </Text>
              <Button
                mode="contained"
                onPress={() => setModalVisible(true)}
                buttonColor={colors.primary}
                textColor="#FFFFFF"
                style={{ marginTop: 14 }}
              >
                Create First Broadcast
              </Button>
            </Card.Content>
          </Card>
        )}
      </ScrollView>

      {/* New Campaign Creation Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalContainer}>
          <Appbar.Header style={styles.header}>
            <Appbar.Action
              icon={() => <X color={colors.textPrimary} size={24} />}
              onPress={() => setModalVisible(false)}
            />
            <Appbar.Content title="Create New Broadcast" titleStyle={styles.headerTitle} />
            <Button
              mode="text"
              textColor={colors.danger}
              icon={() => <RotateCcw color={colors.danger} size={15} />}
              onPress={handleResetForm}
              compact
            >
              Reset
            </Button>
          </Appbar.Header>

          <ScrollView contentContainerStyle={styles.modalScroll}>
            {/* Title */}
            <TextInput
              mode="outlined"
              label="Broadcast Title (e.g. Diwali Mega Offer)"
              value={title}
              onChangeText={setTitle}
              textColor={colors.textPrimary}
              placeholderTextColor={colors.textPlaceholder}
              outlineColor={colors.borderInput}
              activeOutlineColor={colors.primary}
              style={styles.modalInput}
            />

            {/* Sender SIM Selection */}
            <Text style={styles.modalLabel}>📶 Sender SIM & Number:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 12 }}
            >
              {simCards.map((sim) => {
                const isSelected =
                  automations.selectedSimId === sim.subscriptionId ||
                  (automations.selectedSimId < 0 && sim === selectedSim);
                return (
                  <Chip
                    key={sim.subscriptionId}
                    selected={isSelected}
                    onPress={() => setSelectedSimId(sim.subscriptionId)}
                    style={[
                      styles.modalChip,
                      isSelected && {
                        backgroundColor: colors.textPrimary,
                        borderColor: colors.textPrimary,
                        borderWidth: 1,
                      },
                    ]}
                    textStyle={{ fontWeight: isSelected ? "700" : "500", color: isSelected ? colors.textInverse : colors.textSecondary }}
                  >
                    {getSimDisplayLabel(sim)}
                  </Chip>
                );
              })}
            </ScrollView>

            {/* Quick Industry Presets */}
            <Text style={styles.modalLabel}>✨ Pick Curated Template:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 12 }}
            >
              {PRESET_TEMPLATES.filter(
                (p) =>
                  p.category === "festival" ||
                  p.category === "sweets" ||
                  p.category === "clinic" ||
                  p.category === "offer"
              ).map((p) => (
                <Chip
                  key={p.id}
                  style={styles.modalChip}
                  textStyle={{ color: colors.textSecondary }}
                  onPress={() => handleApplyPreset(p.message, p.title)}
                >
                  {p.title}
                </Chip>
              ))}
            </ScrollView>

            {/* Rich Text Message Body with Bold / Italic / Styling Tools */}
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <Text style={styles.modalLabel}>✍️ Custom Styled Message Body:</Text>
              {message.length > 0 && (
                <TouchableOpacity onPress={handleResetMessageOnly} style={styles.clearBtn}>
                  <RotateCcw color={colors.danger} size={12} />
                  <Text style={styles.clearBtnText}>Clear Text</Text>
                </TouchableOpacity>
              )}
            </View>
            <RichTextEditor
              value={message}
              onChangeText={setMessage}
              placeholder="Type your message... Select text & tap Bold or Italic to style!"
              tags={TAGS}
              minHeight={140}
            />

            {/* Recipient Phone Live Preview */}
            {message ? (
              <View style={styles.previewBox}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
                  <MessageSquare color={colors.primary} size={14} />
                  <Text style={styles.previewLabel}>Recipient Phone Live Preview:</Text>
                </View>
                <View style={styles.previewBubble}>
                  <Text style={styles.previewText}>
                    {replaceTags(message, "Rahul Sharma")}
                  </Text>
                </View>
              </View>
            ) : null}

            <Divider style={{ marginVertical: 14 }} />

            {/* Target Contacts Selection Section */}
            <View style={styles.audienceSectionHeader}>
              <View>
                <Text style={styles.modalLabel}>👥 Target Audience Selection:</Text>
                <Text style={styles.audienceSubtitle}>
                  {selectedContacts.length} recipient{selectedContacts.length === 1 ? "" : "s"} selected
                </Text>
              </View>
              {selectedContacts.length > 0 && (
                <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                  <TouchableOpacity
                    onPress={() => handleBulkUpdateFavorites(true)}
                    style={styles.favBulkBtn}
                  >
                    <Star color={colors.warningText} fill={colors.warning} size={13} />
                    <Text style={styles.favBulkBtnText}>Favorite All ({selectedContacts.length})</Text>
                  </TouchableOpacity>

                  <TouchableOpacity onPress={clearSelection} style={styles.clearBtn}>
                    <Trash2 color={colors.danger} size={13} />
                    <Text style={styles.clearBtnText}>Clear</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* Selected Audience Chips Carousel */}
            {selectedContacts.length > 0 && (
              <View style={styles.selectedPillsContainer}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {selectedContacts.slice(0, 30).map((num) => {
                    const match = contactsMap.get(num);
                    const isFav = match?.favorite;
                    const label = match ? `${isFav ? "⭐ " : ""}${match.name} (${num.slice(-4)})` : num;
                    return (
                      <View key={num} style={[styles.selectedPill, isFav && { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }]}>
                        <Text style={[styles.selectedPillText, isFav && { color: colors.warningText }]}>{label}</Text>
                        <TouchableOpacity
                          onPress={() => removeContact(num)}
                          style={styles.removePillBtn}
                        >
                          <X color={isFav ? colors.warningText : colors.primary} size={13} />
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                  {selectedContacts.length > 30 && (
                    <View style={[styles.selectedPill, { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder }]}>
                      <Text style={[styles.selectedPillText, { color: colors.primary, fontWeight: "700" }]}>
                        +{selectedContacts.length - 30} more selected
                      </Text>
                    </View>
                  )}
                </ScrollView>
              </View>
            )}

            {/* Audience Mode Switcher Tabs */}
            <View style={styles.audienceTabsRow}>
              <TouchableOpacity
                style={[styles.audTabBtn, audienceTab === "contacts" && styles.audTabBtnActive]}
                onPress={() => setAudienceTab("contacts")}
              >
                <Users color={audienceTab === "contacts" ? colors.primary : colors.textMuted} size={14} />
                <Text style={[styles.audTabBtnText, audienceTab === "contacts" && styles.audTabBtnTextActive]}>
                  Contacts ({contacts.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.audTabBtn, audienceTab === "favorites" && styles.audTabBtnActive]}
                onPress={() => setAudienceTab("favorites")}
              >
                <Star
                  color={audienceTab === "favorites" ? colors.warning : colors.textMuted}
                  fill={audienceTab === "favorites" ? colors.warning : "transparent"}
                  size={14}
                />
                <Text
                  style={[
                    styles.audTabBtnText,
                    audienceTab === "favorites" && { color: colors.warningText, fontWeight: "700" },
                  ]}
                >
                  Favorites ({favoriteContacts.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.audTabBtn, audienceTab === "manual" && styles.audTabBtnActive]}
                onPress={() => setAudienceTab("manual")}
              >
                <UserPlus color={audienceTab === "manual" ? colors.primary : colors.textMuted} size={14} />
                <Text style={[styles.audTabBtnText, audienceTab === "manual" && styles.audTabBtnTextActive]}>
                  Type / Paste
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.audTabBtn, audienceTab === "recent" && styles.audTabBtnActive]}
                onPress={() => setAudienceTab("recent")}
              >
                <PhoneCall color={audienceTab === "recent" ? colors.primary : colors.textMuted} size={14} />
                <Text style={[styles.audTabBtnText, audienceTab === "recent" && styles.audTabBtnTextActive]}>
                  Recent ({recentCallerNumbers.length})
                </Text>
              </TouchableOpacity>
            </View>

            {/* TAB 1: PHONEBOOK CONTACTS & FAVORITES */}
            {(audienceTab === "contacts" || audienceTab === "favorites") && (
              <View style={styles.tabContentCard}>
                <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
                  <Searchbar
                    placeholder={
                      audienceTab === "favorites"
                        ? "Search favorites..."
                        : "Search contact name or number..."
                    }
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    style={[styles.searchbar, { flex: 1, marginBottom: 0 }]}
                    inputStyle={{ fontSize: 13, color: colors.textPrimary }}
                    icon={() => <Search size={18} color={colors.primary} />}
                    clearIcon={() => <X size={16} color={colors.textPlaceholder} />}
                    placeholderTextColor={colors.textPlaceholder}
                  />
                  <TouchableOpacity
                    style={styles.syncContactsBtn}
                    onPress={handleSyncPhonebook}
                  >
                    <RefreshCw color={colors.primary} size={16} />
                    <Text style={styles.syncContactsBtnText}>
                      {isSyncingContacts ? "Syncing..." : "Sync"}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Quick Selection Shortcuts */}
                <View style={styles.quickSelectActionsRow}>
                  <TouchableOpacity style={styles.quickActionChip} onPress={selectAllFiltered}>
                    <CheckCircle2 color={colors.primary} size={13} />
                    <Text style={styles.quickActionChipText}>
                      Select All ({filteredContacts.length})
                    </Text>
                  </TouchableOpacity>

                  {favoriteContacts.length > 0 && audienceTab !== "favorites" && (
                    <TouchableOpacity
                      style={[
                        styles.quickActionChip,
                        { backgroundColor: colors.warningBg, borderColor: colors.warningBorder },
                      ]}
                      onPress={selectAllFavorites}
                    >
                      <Star color={colors.warning} fill={colors.warning} size={13} />
                      <Text
                        style={[
                          styles.quickActionChipText,
                          { color: colors.warningText, fontWeight: "700" },
                        ]}
                      >
                        All Favorites ({favoriteContacts.length})
                      </Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity style={styles.quickActionChip} onPress={() => selectTopN(20)}>
                    <Text style={styles.quickActionChipText}>Top 20</Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.quickActionChip} onPress={() => selectTopN(50)}>
                    <Text style={styles.quickActionChipText}>Top 50</Text>
                  </TouchableOpacity>
                </View>

                {/* Empty State when no contacts */}
                {audienceTab === "favorites" && favoriteContacts.length === 0 ? (
                  <View style={styles.emptyContactsNotice}>
                    <Star color={colors.warning} size={32} />
                    <Text style={styles.emptyNoticeTitle}>No Favorite Contacts Yet</Text>
                    <Text style={styles.emptyNoticeSub}>
                      Switch to "Contacts" tab and tap the ⭐ star icon next to contacts, or select contacts and tap "Favorite All".
                    </Text>
                    <Button
                      mode="outlined"
                      onPress={() => setAudienceTab("contacts")}
                      textColor={colors.primary}
                      style={{ marginTop: 8, borderColor: colors.primary }}
                      compact
                    >
                      Browse All Contacts
                    </Button>
                  </View>
                ) : contacts.length === 0 ? (
                  <View style={styles.emptyContactsNotice}>
                    <Users color={colors.textPlaceholder} size={32} />
                    <Text style={styles.emptyNoticeTitle}>No Phonebook Contacts Found</Text>
                    <Text style={styles.emptyNoticeSub}>
                      Tap below to sync contacts from your device, or use the "Type / Paste" tab above to add numbers directly.
                    </Text>
                    <Button
                      mode="contained"
                      icon={() => <RefreshCw color="white" size={14} />}
                      onPress={handleSyncPhonebook}
                      buttonColor={colors.primary}
                      textColor="#FFFFFF"
                      style={{ marginTop: 8 }}
                      loading={isSyncingContacts}
                    >
                      Sync Contacts Now
                    </Button>
                  </View>
                ) : filteredContacts.length === 0 ? (
                  <View style={styles.noMatchNotice}>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                      No contacts matching "{searchQuery}".
                    </Text>
                  </View>
                ) : (
                  <ScrollView style={styles.contactsScrollList} nestedScrollEnabled>
                    {visibleContacts.map((c) => {
                      const clean = c.number.replace(/[^0-9+]/g, "").trim();
                      const isSelected = selectedContactsSet.has(clean);
                      return (
                        <View
                          key={c.id}
                          style={[
                            styles.contactListItem,
                            isSelected && styles.contactListItemSelected,
                          ]}
                        >
                          {/* Main tap area to select contact */}
                          <TouchableOpacity
                            style={{ flex: 1, flexDirection: "row", alignItems: "center" }}
                            onPress={() => toggleContact(clean)}
                          >
                            <View
                              style={[
                                styles.contactAvatar,
                                isSelected && { backgroundColor: colors.primary },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.contactAvatarText,
                                  isSelected && { color: "#FFFFFF" },
                                ]}
                              >
                                {c.name.charAt(0).toUpperCase()}
                              </Text>
                            </View>
                            <View style={{ flex: 1, marginHorizontal: 10 }}>
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                                <Text
                                  style={[
                                    styles.contactListName,
                                    isSelected && { color: colors.primary, fontWeight: "700" },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {c.name}
                                </Text>
                                {c.favorite && (
                                  <Star color={colors.warning} fill={colors.warning} size={12} />
                                )}
                              </View>
                              <Text style={styles.contactListNumber}>{c.number}</Text>
                            </View>
                          </TouchableOpacity>

                          {/* Star toggle button */}
                          <TouchableOpacity
                            style={styles.starToggleBtn}
                            onPress={() => toggleFavoriteContact(c.id)}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Star
                              color={c.favorite ? colors.warning : colors.borderInput}
                              fill={c.favorite ? colors.warning : "transparent"}
                              size={18}
                            />
                          </TouchableOpacity>

                          {/* Checkbox indicator */}
                          <TouchableOpacity
                            style={[
                              styles.checkboxPill,
                              isSelected && styles.checkboxPillActive,
                            ]}
                            onPress={() => toggleContact(clean)}
                          >
                            {isSelected ? (
                              <Check color="#FFFFFF" size={14} />
                            ) : (
                              <Plus color={colors.textPlaceholder} size={14} />
                            )}
                          </TouchableOpacity>
                        </View>
                      );
                    })}

                    {filteredContacts.length > displayLimit && (
                      <TouchableOpacity
                        style={styles.loadMoreBtn}
                        onPress={() => setDisplayLimit((prev) => prev + 50)}
                      >
                        <Text style={styles.loadMoreBtnText}>
                          Showing {visibleContacts.length} of {filteredContacts.length} • Tap for more (+50)
                        </Text>
                      </TouchableOpacity>
                    )}
                  </ScrollView>
                )}
              </View>
            )}

            {/* TAB 2: MANUAL NUMBER ENTRY & PASTE */}
            {audienceTab === "manual" && (
              <View style={styles.tabContentCard}>
                <Text style={styles.manualInputNotice}>
                  Type or paste phone numbers (separated by comma, space, or new lines):
                </Text>
                <TextInput
                  mode="outlined"
                  placeholder="e.g. 9876543210, 9811223344&#10;9988776655"
                  value={manualInput}
                  onChangeText={setManualInput}
                  multiline
                  numberOfLines={3}
                  textColor={colors.textPrimary}
                  placeholderTextColor={colors.textPlaceholder}
                  outlineColor={colors.borderInput}
                  activeOutlineColor={colors.primary}
                  style={styles.manualTextInput}
                />
                <View style={styles.manualActionsRow}>
                  <Button
                    mode="contained"
                    icon={() => <Plus color="white" size={14} />}
                    onPress={handleAddManualNumbers}
                    buttonColor={colors.primary}
                    textColor="#FFFFFF"
                    compact
                  >
                    Add Numbers
                  </Button>
                  <Button
                    mode="outlined"
                    icon={() => <Phone color={colors.primary} size={14} />}
                    onPress={handleAddSelfNumber}
                    textColor={colors.primary}
                    style={{ borderColor: colors.primaryBorder }}
                    compact
                  >
                    + Add My SIM (Test)
                  </Button>
                </View>
              </View>
            )}

            {/* TAB 3: RECENT CALLERS */}
            {audienceTab === "recent" && (
              <View style={styles.tabContentCard}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: colors.textSecondary }}>
                    Recent Call Leads ({recentCallerNumbers.length}):
                  </Text>
                  {recentCallerNumbers.length > 0 && (
                    <TouchableOpacity onPress={handleAddRecentCallers}>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: colors.primary }}>
                        + Add All Recent
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {recentCallerNumbers.length === 0 ? (
                  <View style={styles.noMatchNotice}>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                      No incoming or missed calls recorded in logs yet.
                    </Text>
                  </View>
                ) : (
                  <ScrollView style={styles.contactsScrollList} nestedScrollEnabled>
                    {recentCallerNumbers.slice(0, 30).map((num) => {
                      const isSelected = selectedContactsSet.has(num);
                      const match = contactsMap.get(num);
                      return (
                        <TouchableOpacity
                          key={num}
                          style={[
                            styles.contactListItem,
                            isSelected && styles.contactListItemSelected,
                          ]}
                          onPress={() => toggleContact(num)}
                        >
                          <View style={styles.contactAvatar}>
                            <PhoneCall color={colors.primary} size={14} />
                          </View>
                          <View style={{ flex: 1, marginHorizontal: 10 }}>
                            <Text style={styles.contactListName}>
                              {match ? match.name : "Recent Caller"}
                            </Text>
                            <Text style={styles.contactListNumber}>{num}</Text>
                          </View>
                          <View
                            style={[
                              styles.checkboxPill,
                              isSelected && styles.checkboxPillActive,
                            ]}
                          >
                            {isSelected ? (
                              <Check color="#FFFFFF" size={14} />
                            ) : (
                              <Plus color={colors.textPlaceholder} size={14} />
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            )}

            {/* Audience & Message Estimation */}
            {(() => {
              const sample = replaceTags(message, "Customer Name");
              const info = calculateSmsParts(sample);
              return (
                <Card style={styles.impactCard}>
                  <Card.Content>
                    <Text style={styles.impactTitle}>
                      Target Audience: {selectedContacts.length} recipients ({info.parts || 1} {info.parts === 1 ? "SMS segment" : "SMS segments"} per contact)
                    </Text>
                    <Text style={styles.impactDesc}>
                      {info.isUnicode ? "Unicode format (Hindi/regional/emojis)." : "Standard GSM format."} Safe throttled delivery with 1-sec intervals to protect your SIM. Verify your daily balance directly in your operator app (MyJio/Airtel).
                    </Text>
                  </Card.Content>
                </Card>
              );
            })()}

            <View style={styles.actionBtnRow}>
              <Button
                mode="contained"
                icon={() => <Send color="white" size={16} />}
                onPress={() => handleCreateAndSend(true)}
                buttonColor={colors.primary}
                textColor="#FFFFFF"
                style={[styles.modalBtn, { flex: 2 }]}
              >
                Send Now ({selectedContacts.length})
              </Button>
              <Button
                mode="outlined"
                icon={() => <RotateCcw color={colors.danger} size={16} />}
                onPress={handleResetForm}
                textColor={colors.danger}
                style={[styles.modalBtn, { borderColor: colors.dangerBorder, flex: 1, marginLeft: 8 }]}
              >
                Reset All
              </Button>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (c: AppColorPalette, isDark: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.bgCanvas,
    },
    header: {
      backgroundColor: c.bgCanvas,
      elevation: 0,
      paddingHorizontal: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: "700",
      color: c.textPrimary,
    },
    newCampaignBtn: {
      backgroundColor: c.primary,
      borderRadius: 8,
    },
    scrollContent: {
      padding: 16,
      paddingBottom: 40,
    },
    quotaBanner: {
      backgroundColor: c.primaryLight,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      marginBottom: 16,
    },
    quotaContent: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    quotaTitle: {
      fontSize: 12,
      color: c.primary,
      fontWeight: "600",
    },
    quotaNumber: {
      fontSize: 18,
      fontWeight: "800",
      color: c.textPrimary,
      marginTop: 2,
    },
    quotaChip: {
      backgroundColor: c.textPrimary,
    },
    sectionHeader: {
      fontSize: 14,
      fontWeight: "700",
      color: c.textSecondary,
      marginBottom: 10,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    campaignCard: {
      backgroundColor: c.bgCard,
      borderRadius: 16,
      elevation: 1,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: c.border,
    },
    campaignHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    campTitle: {
      fontSize: 16,
      fontWeight: "700",
      color: c.textPrimary,
      marginRight: 8,
    },
    statusBadge: {
      fontSize: 10,
      fontWeight: "700",
    },
    campDate: {
      fontSize: 11,
      color: c.textPlaceholder,
      marginTop: 2,
    },
    playBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: c.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    campMsgPreview: {
      fontSize: 13,
      color: c.textSecondary,
      marginTop: 8,
      lineHeight: 18,
    },
    campProgressRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      marginBottom: 4,
    },
    campProgressText: {
      fontSize: 11,
      color: c.textMuted,
    },
    campPercentText: {
      fontSize: 11,
      fontWeight: "700",
      color: c.primary,
    },
    progressBar: {
      height: 6,
      borderRadius: 3,
      backgroundColor: c.bgCardSubtle,
    },
    campFooter: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginTop: 8,
    },
    campCategoryText: {
      fontSize: 11,
      fontWeight: "600",
      color: c.textMuted,
    },
    emptyCard: {
      backgroundColor: c.bgCard,
      borderRadius: 16,
      marginTop: 20,
      borderWidth: 1,
      borderColor: c.border,
    },
    emptyContent: {
      alignItems: "center",
      paddingVertical: 30,
      paddingHorizontal: 20,
    },
    emptyTitle: {
      fontSize: 18,
      fontWeight: "700",
      color: c.textPrimary,
      marginTop: 12,
    },
    emptyDesc: {
      fontSize: 13,
      color: c.textMuted,
      textAlign: "center",
      marginTop: 6,
      lineHeight: 18,
    },
    modalContainer: {
      flex: 1,
      backgroundColor: c.bgCanvas,
    },
    modalScroll: {
      padding: 16,
      paddingBottom: 40,
    },
    modalInput: {
      marginBottom: 12,
      backgroundColor: c.bgInput,
    },
    modalLabel: {
      fontSize: 13,
      fontWeight: "700",
      color: c.textSecondary,
      marginBottom: 6,
    },
    modalChip: {
      marginRight: 8,
      backgroundColor: c.bgCardSubtle,
      borderWidth: 1,
      borderColor: c.border,
    },
    tagsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      marginBottom: 10,
    },
    tagBadge: {
      backgroundColor: c.primaryLight,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
    },
    tagText: {
      fontSize: 11,
      fontWeight: "600",
      color: c.primary,
    },
    previewBox: {
      backgroundColor: c.bgCardSubtle,
      borderRadius: 10,
      padding: 10,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: c.border,
    },
    previewLabel: {
      fontSize: 10,
      fontWeight: "700",
      color: c.textMuted,
      textTransform: "uppercase",
    },
    previewBubble: {
      backgroundColor: c.bgCard,
      borderRadius: 8,
      padding: 10,
      borderWidth: 1,
      borderColor: c.border,
    },
    previewText: {
      fontSize: 13,
      color: c.textPrimary,
      lineHeight: 19,
    },
    searchbar: {
      backgroundColor: c.bgCard,
      borderRadius: 8,
      marginBottom: 10,
      height: 44,
      borderWidth: 1,
      borderColor: c.border,
    },
    contactChipsWrap: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      marginBottom: 14,
    },
    contactChip: {
      backgroundColor: c.bgCard,
      borderWidth: 1,
      borderColor: c.border,
    },
    impactCard: {
      backgroundColor: c.successBg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.successBorder,
      marginBottom: 16,
    },
    impactTitle: {
      fontSize: 14,
      fontWeight: "700",
      color: c.successText,
    },
    impactDesc: {
      fontSize: 11,
      color: c.successText,
      marginTop: 2,
    },
    actionBtnRow: {
      marginTop: 10,
      flexDirection: "row",
      alignItems: "center",
    },
    modalBtn: {
      borderRadius: 10,
      paddingVertical: 4,
    },
    audienceSectionHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 6,
    },
    audienceSubtitle: {
      fontSize: 11,
      color: c.textMuted,
      marginTop: 1,
    },
    clearBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: c.dangerBg,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
    },
    clearBtnText: {
      fontSize: 11,
      color: c.dangerText,
      fontWeight: "700",
    },
    favBulkBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: c.warningBg,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: c.warningBorder,
    },
    favBulkBtnText: {
      fontSize: 11,
      color: c.warningText,
      fontWeight: "700",
    },
    starToggleBtn: {
      padding: 6,
      marginRight: 4,
    },
    selectedPillsContainer: {
      backgroundColor: c.primaryLight,
      borderRadius: 10,
      padding: 8,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: c.primaryBorder,
    },
    selectedPill: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: c.textPrimary,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 14,
      marginRight: 6,
      borderWidth: 1,
      borderColor: c.textPrimary,
    },
    selectedPillText: {
      fontSize: 11,
      fontWeight: "700",
      color: c.textInverse,
    },
    removePillBtn: {
      marginLeft: 4,
      padding: 2,
    },
    audienceTabsRow: {
      flexDirection: "row",
      backgroundColor: c.bgCardSubtle,
      borderRadius: 10,
      padding: 3,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: c.border,
    },
    audTabBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      paddingVertical: 7,
      borderRadius: 8,
    },
    audTabBtnActive: {
      backgroundColor: c.bgCard,
      elevation: 1,
    },
    audTabBtnText: {
      fontSize: 11,
      fontWeight: "600",
      color: c.textMuted,
    },
    audTabBtnTextActive: {
      color: c.primary,
      fontWeight: "700",
    },
    tabContentCard: {
      backgroundColor: c.bgCardSubtle,
      borderRadius: 12,
      padding: 10,
      borderWidth: 1,
      borderColor: c.border,
      marginBottom: 12,
    },
    syncContactsBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: c.primaryLight,
      paddingHorizontal: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      justifyContent: "center",
    },
    syncContactsBtnText: {
      fontSize: 12,
      fontWeight: "700",
      color: c.primary,
    },
    quickSelectActionsRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginBottom: 8,
      flexWrap: "wrap",
    },
    quickActionChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: c.bgCard,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: c.borderInput,
    },
    quickActionChipText: {
      fontSize: 11,
      fontWeight: "600",
      color: c.textSecondary,
    },
    emptyContactsNotice: {
      alignItems: "center",
      paddingVertical: 16,
      paddingHorizontal: 12,
    },
    emptyNoticeTitle: {
      fontSize: 13,
      fontWeight: "700",
      color: c.textPrimary,
      marginTop: 6,
    },
    emptyNoticeSub: {
      fontSize: 11,
      color: c.textMuted,
      textAlign: "center",
      marginTop: 4,
      lineHeight: 16,
    },
    noMatchNotice: {
      paddingVertical: 12,
      alignItems: "center",
    },
    contactsScrollList: {
      maxHeight: 220,
    },
    loadMoreBtn: {
      paddingVertical: 10,
      backgroundColor: c.primaryLight,
      borderRadius: 8,
      alignItems: "center",
      justifyContent: "center",
      marginVertical: 6,
      borderWidth: 1,
      borderColor: c.primaryBorder,
    },
    loadMoreBtnText: {
      color: c.primary,
      fontSize: 12,
      fontWeight: "700",
    },
    contactListItem: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: c.bgCard,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 8,
      marginBottom: 5,
      borderWidth: 1,
      borderColor: c.border,
    },
    contactListItemSelected: {
      backgroundColor: c.primaryLight,
      borderColor: c.primaryBorder,
    },
    contactAvatar: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: c.bgCardSubtle,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: "center",
      justifyContent: "center",
    },
    contactAvatarText: {
      fontSize: 12,
      fontWeight: "700",
      color: c.textSecondary,
    },
    contactListName: {
      fontSize: 13,
      fontWeight: "600",
      color: c.textPrimary,
    },
    contactListNumber: {
      fontSize: 11,
      color: c.textMuted,
      marginTop: 1,
    },
    checkboxPill: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: c.bgCardSubtle,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: c.border,
    },
    checkboxPillActive: {
      backgroundColor: c.primary,
    },
    manualInputNotice: {
      fontSize: 11,
      color: c.textSecondary,
      marginBottom: 6,
    },
    manualTextInput: {
      backgroundColor: c.bgInput,
      fontSize: 13,
      marginBottom: 8,
    },
    manualActionsRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
  });

