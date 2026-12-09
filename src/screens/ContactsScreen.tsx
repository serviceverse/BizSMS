import React, { useContext, useState, useEffect, useMemo } from "react";
import { View, ScrollView, FlatList, TouchableOpacity, StyleSheet } from "react-native";
import { AppContext } from "../context/AppContext";
import { Text, Appbar, Chip, Searchbar, Button } from "react-native-paper";
import {
  Ban,
  Check,
  Phone,
  RefreshCw,
  Users,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Star,
  Search,
  X,
} from "lucide-react-native";
import { useAppTheme, AppColorPalette } from "../theme/theme";

export default function ContactsScreen() {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const {
    contacts,
    blockContact,
    unblockContact,
    blockSpamContact,
    unblockSpamContact,
    isCallScreeningEnabled,
    promptCallScreening,
    refreshContacts,
    toggleFavoriteContact,
    placeCall,
  } = useContext(AppContext);

  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<
    "all" | "favorites" | "active" | "blocked" | "spam"
  >("all");
  const [filteredContacts, setFilteredContacts] = useState(contacts);

  useEffect(() => {
    if (contacts.length === 0) {
      refreshContacts();
    }
  }, []);

  useEffect(() => {
    let list = contacts;

    if (activeTab === "favorites") {
      list = list.filter((c) => c.favorite && !c.blocked);
    } else if (activeTab === "active") {
      list = list.filter((c) => !c.blocked && !c.callBlocked);
    } else if (activeTab === "blocked") {
      list = list.filter((c) => c.blocked);
    } else if (activeTab === "spam") {
      list = list.filter((c) => c.callBlocked);
    }

    if (searchQuery.trim()) {
      const lower = searchQuery.toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(lower) ||
          c.number.toLowerCase().includes(lower)
      );
    }

    setFilteredContacts(list);
  }, [searchQuery, activeTab, contacts]);

  const blockedCount = contacts.filter((c) => c.blocked).length;
  const spamCount = contacts.filter((c) => c.callBlocked).length;
  const favoriteCount = contacts.filter((c) => c.favorite && !c.blocked).length;

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.header}>
        <Appbar.Content
          title="Contacts & Screening"
          subtitle={`${contacts.length} contacts • ${spamCount} spam blocked • ${favoriteCount} favs`}
          titleStyle={styles.headerTitle}
          subtitleStyle={{ color: colors.textMuted }}
        />
        <TouchableOpacity style={styles.headerBtn} onPress={refreshContacts}>
          <RefreshCw color={colors.primary} size={20} />
        </TouchableOpacity>
      </Appbar.Header>

      <View style={styles.content}>
        {/* Search */}
        <Searchbar
          placeholder="Search name or phone number..."
          value={searchQuery}
          onChangeText={setSearchQuery}
          style={styles.searchbar}
          inputStyle={{ fontSize: 13, color: colors.textPrimary }}
          icon={() => <Search size={18} color={colors.primary} />}
          clearIcon={() => <X size={16} color={colors.textPlaceholder} />}
          placeholderTextColor={colors.textPlaceholder}
        />

        {/* Filter Pills */}
        <View style={{ marginBottom: 10 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            <Chip
              selected={activeTab === "all"}
              onPress={() => setActiveTab("all")}
              style={[styles.filterChip, activeTab === "all" && styles.filterChipActive]}
              textStyle={activeTab === "all" ? styles.filterTextActive : styles.filterText}
            >
              All ({contacts.length})
            </Chip>

            <Chip
              selected={activeTab === "favorites"}
              onPress={() => setActiveTab("favorites")}
              style={[
                styles.filterChip,
                activeTab === "favorites" && {
                  backgroundColor: colors.warningBg,
                  borderColor: colors.warningBorder,
                  borderWidth: 1,
                },
              ]}
              textStyle={{
                color: activeTab === "favorites" ? colors.warningText : colors.textMuted,
                fontWeight: activeTab === "favorites" ? "700" : "500",
              }}
            >
              ⭐ Favorites ({favoriteCount})
            </Chip>

            <Chip
              selected={activeTab === "active"}
              onPress={() => setActiveTab("active")}
              style={[
                styles.filterChip,
                activeTab === "active" && styles.filterChipActive,
              ]}
              textStyle={
                activeTab === "active" ? styles.filterTextActive : styles.filterText
              }
            >
              Active ({Math.max(0, contacts.length - blockedCount)})
            </Chip>

            <Chip
              selected={activeTab === "blocked"}
              onPress={() => setActiveTab("blocked")}
              style={[
                styles.filterChip,
                activeTab === "blocked" && { backgroundColor: colors.warningBg, borderColor: colors.warningBorder },
              ]}
              textStyle={{
                color: activeTab === "blocked" ? colors.warningText : colors.textMuted,
                fontWeight: "700",
              }}
            >
              VIP / No-SMS ({blockedCount})
            </Chip>

            <Chip
              selected={activeTab === "spam"}
              onPress={() => setActiveTab("spam")}
              style={[
                styles.filterChip,
                activeTab === "spam" && { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
              ]}
              textStyle={{
                color: activeTab === "spam" ? colors.dangerText : colors.textMuted,
                fontWeight: "700",
              }}
            >
              Spam / Blocked Calls ({spamCount})
            </Chip>
          </ScrollView>
        </View>

        {/* Call Screening Role Prompt */}
        {!isCallScreeningEnabled && (
          <View
            style={[
              styles.tipBanner,
              {
                backgroundColor: colors.primaryLight,
                borderColor: colors.primaryBorder,
                borderWidth: 1,
                justifyContent: "space-between",
              },
            ]}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
              <ShieldOff color={colors.primary} size={16} />
              <Text style={[styles.tipText, { color: colors.textPrimary }]}>
                Enable Android Call Screening to automatically reject Spam calls.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => promptCallScreening()}
              style={{
                backgroundColor: colors.primary,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 6,
              }}
            >
              <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
                Enable
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Tip Banner */}
        <View style={styles.tipBanner}>
          <ShieldAlert color={colors.textMuted} size={16} />
          <Text style={styles.tipText}>
            Ban icon excludes from auto-SMS (VIP). Shield icon auto-rejects incoming spam calls.
          </Text>
        </View>

        {/* Contacts FlatList */}
        <FlatList
          data={filteredContacts}
          keyExtractor={(item) => item.id}
          initialNumToRender={15}
          maxToRenderPerBatch={20}
          windowSize={10}
          renderItem={({ item }) => (
            <View style={styles.contactCard}>
              <View style={styles.avatarWrap}>
                <Text style={styles.avatarText}>
                  {item.name ? item.name[0].toUpperCase() : "#"}
                </Text>
              </View>

              <View style={{ flex: 1, marginLeft: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <Text style={styles.contactName} numberOfLines={1}>{item.name}</Text>
                  {item.favorite && (
                    <Star
                      color={colors.warning}
                      fill={colors.warning}
                      size={14}
                      style={{ marginLeft: 6 }}
                    />
                  )}
                </View>
                <Text style={styles.contactNumber}>{item.number}</Text>

                <View style={[styles.statusBadgeWrap, { flexWrap: "wrap", gap: 4 }]}>
                  <View
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor: item.callBlocked
                          ? colors.dangerBg
                          : item.blocked
                          ? colors.warningBg
                          : item.favorite
                          ? colors.warningBg
                          : colors.successBg,
                        borderColor: item.callBlocked
                          ? colors.dangerBorder
                          : item.blocked
                          ? colors.warningBorder
                          : item.favorite
                          ? colors.warningBorder
                          : colors.successBorder,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        {
                          backgroundColor: item.callBlocked
                            ? colors.danger
                            : item.blocked
                            ? colors.warning
                            : item.favorite
                            ? colors.warning
                            : colors.success,
                        },
                      ]}
                    />
                    <Text
                      style={[
                        styles.statusBadgeText,
                        {
                          color: item.callBlocked
                            ? colors.dangerText
                            : item.blocked
                            ? colors.warningText
                            : item.favorite
                            ? colors.warningText
                            : colors.successText,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {item.callBlocked
                        ? "Spam (Calls Blocked)"
                        : item.blocked
                        ? "Excluded / VIP"
                        : item.favorite
                        ? "⭐ Favorite"
                        : "Auto-Reply Active"}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Action Buttons: Call + Star + Exclude SMS + Spam Call-Block */}
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <TouchableOpacity
                  style={[styles.toggleBtn, { backgroundColor: colors.primaryLight, marginLeft: 4 }]}
                  onPress={() => placeCall(item.number)}
                  hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                >
                  <Phone color={colors.primary} size={16} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toggleBtn,
                    { backgroundColor: item.favorite ? colors.warningBg : colors.bgCardSubtle, marginLeft: 5 },
                  ]}
                  onPress={() => toggleFavoriteContact(item.id)}
                  hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                >
                  <Star
                    color={item.favorite ? colors.warning : colors.textPlaceholder}
                    fill={item.favorite ? colors.warning : "transparent"}
                    size={16}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toggleBtn,
                    { backgroundColor: item.blocked ? colors.successBg : colors.warningBg, marginLeft: 5 },
                  ]}
                  onPress={() =>
                    item.blocked ? unblockContact(item.id) : blockContact(item.id)
                  }
                  hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                >
                  {item.blocked ? (
                    <Check color={colors.success} size={16} />
                  ) : (
                    <Ban color={colors.warningText} size={16} />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toggleBtn,
                    { backgroundColor: item.callBlocked ? colors.danger : colors.dangerBg, marginLeft: 5 },
                  ]}
                  onPress={() =>
                    item.callBlocked
                      ? unblockSpamContact(item.id)
                      : blockSpamContact(item.id)
                  }
                  hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                >
                  {item.callBlocked ? (
                    <ShieldCheck color="#FFFFFF" size={16} />
                  ) : (
                    <ShieldOff color={colors.danger} size={16} />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.emptyView}>
              <Users color={colors.textPlaceholder} size={40} />
              <Text style={styles.emptyText}>No contacts found</Text>
              <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: "center", marginTop: 4, marginHorizontal: 20 }}>
                Tap below to sync contacts from your phonebook or check contact permissions.
              </Text>
              <Button
                mode="contained"
                icon={() => <RefreshCw color="white" size={14} />}
                onPress={refreshContacts}
                buttonColor={colors.primary}
                textColor="#FFFFFF"
                style={{ marginTop: 12, borderRadius: 8 }}
              >
                Sync Contacts
              </Button>
            </View>
          }
        />
      </View>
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
    headerBtn: {
      padding: 8,
      borderRadius: 10,
      backgroundColor: c.bgCardSubtle,
      borderWidth: 1,
      borderColor: c.border,
    },
    content: {
      flex: 1,
      padding: 16,
    },
    searchbar: {
      backgroundColor: c.bgCard,
      borderRadius: 10,
      marginBottom: 12,
      height: 46,
      elevation: 0,
      borderWidth: 1,
      borderColor: c.border,
    },
    filterRow: {
      flexDirection: "row",
      gap: 8,
      marginBottom: 10,
    },
    filterChip: {
      backgroundColor: c.bgCard,
      borderWidth: 1,
      borderColor: c.border,
    },
    filterChipActive: {
      backgroundColor: c.textPrimary,
      borderColor: c.textPrimary,
    },
    filterText: {
      color: c.textMuted,
      fontSize: 12,
    },
    filterTextActive: {
      color: c.textInverse,
      fontWeight: "700",
      fontSize: 12,
    },
    tipBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: c.bgCardSubtle,
      padding: 10,
      borderRadius: 10,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: c.border,
    },
    tipText: {
      fontSize: 11,
      color: c.textSecondary,
      flex: 1,
    },
    contactCard: {
      backgroundColor: c.bgCard,
      padding: 14,
      marginBottom: 10,
      borderRadius: 14,
      elevation: 1,
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: c.border,
    },
    avatarWrap: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: c.primaryLight,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: {
      fontSize: 16,
      fontWeight: "800",
      color: c.primary,
    },
    contactName: {
      fontSize: 15,
      fontWeight: "700",
      color: c.textPrimary,
    },
    contactNumber: {
      fontSize: 12,
      color: c.textMuted,
      marginTop: 2,
    },
    statusBadgeWrap: {
      flexDirection: "row",
      marginTop: 5,
    },
    statusBadge: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      borderWidth: 1,
      maxWidth: "100%",
    },
    statusDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      marginRight: 5,
    },
    statusBadgeText: {
      fontSize: 11,
      fontWeight: "700",
      lineHeight: 15,
    },
    toggleBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
      marginLeft: 8,
    },
    emptyView: {
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 40,
    },
    emptyText: {
      color: c.textPlaceholder,
      fontSize: 14,
      marginTop: 8,
    },
  });
