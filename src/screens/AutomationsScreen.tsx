import React, { useContext, useState, useEffect, useMemo } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import {
  Text,
  Card,
  Switch,
  TextInput,
  Button,
  Appbar,
  Chip,
  Divider,
  RadioButton,
  HelperText,
} from "react-native-paper";
import {
  PhoneMissed,
  PhoneCall,
  Clock,
  Shield,
  Layers,
  Save,
  MessageSquare,
  MessageCircle,
  Sparkles,
} from "lucide-react-native";
import { AppContext } from "../context/AppContext";
import { PRESET_TEMPLATES } from "../services/templatePresets";
import { calculateSmsParts } from "../services/smsService";
import RichTextEditor from "../components/RichTextEditor";
import { useAppTheme, AppColorPalette } from "../theme/theme";

export default function AutomationsScreen() {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const {
    automations,
    updateAutomations,
    simCards,
    replaceTags,
    getSimDisplayLabel,
    getSimOperator,
    getSimPhoneNumber,
  } = useContext(AppContext);

  const [missedEnabled, setMissedEnabled] = useState(automations.missedCallEnabled);
  const [missedTemplate, setMissedTemplate] = useState(automations.missedCallTemplate);

  const [callEndedEnabled, setCallEndedEnabled] = useState(automations.callEndedEnabled);
  const [callEndedTemplate, setCallEndedTemplate] = useState(automations.callEndedTemplate);

  const [antiSpamHours, setAntiSpamHours] = useState(
    (automations.antiSpamHours || 24).toString()
  );
  const [workingHoursOnly, setWorkingHoursOnly] = useState(automations.workingHoursOnly);
  const [workStart, setWorkStart] = useState(automations.workingHoursStart || "09:00");
  const [workEnd, setWorkEnd] = useState(automations.workingHoursEnd || "20:00");
  const [selectedSim, setSelectedSim] = useState(automations.selectedSimId.toString());

  // WhatsApp Missed Call & Post-Call Automations
  const [waMissedEnabled, setWaMissedEnabled] = useState(Boolean(automations.whatsappMissedCallEnabled));
  const [waMissedTemplate, setWaMissedTemplate] = useState(
    automations.whatsappMissedCallTemplate ||
      "Hi {name}, sorry we missed your call at {business_name}! Let us know how we can help you today. Catalogue: {catalog_link}"
  );
  const [waEndedEnabled, setWaEndedEnabled] = useState(Boolean(automations.whatsappCallEndedEnabled));
  const [waEndedTemplate, setWaEndedTemplate] = useState(
    automations.whatsappCallEndedTemplate ||
      "Thank you for speaking with {business_name}! Save our location: {maps_link} | Catalogue: {catalog_link}"
  );
  const [waAutoOpen, setWaAutoOpen] = useState(Boolean(automations.whatsappAutoOpen));
  const [waCountryCode, setWaCountryCode] = useState(automations.whatsappCountryCode || "91");
  const [waAppPref, setWaAppPref] = useState<"auto" | "whatsapp" | "whatsapp_business">(
    automations.whatsappAppPreference || "auto"
  );
  const [waCloudEnabled, setWaCloudEnabled] = useState(Boolean(automations.whatsappCloudApiEnabled));
  const [waPhoneNumberId, setWaPhoneNumberId] = useState(automations.whatsappPhoneNumberId || "");
  const [waAccessToken, setWaAccessToken] = useState(automations.whatsappAccessToken || "");

  const [savedSuccess, setSavedSuccess] = useState(false);

  // Synchronize local states whenever automations in AppContext updates
  useEffect(() => {
    setMissedEnabled(automations.missedCallEnabled);
    setMissedTemplate(automations.missedCallTemplate);
    setCallEndedEnabled(automations.callEndedEnabled);
    setCallEndedTemplate(automations.callEndedTemplate);
    setAntiSpamHours((automations.antiSpamHours || 24).toString());
    setWorkingHoursOnly(automations.workingHoursOnly);
    setWorkStart(automations.workingHoursStart || "09:00");
    setWorkEnd(automations.workingHoursEnd || "20:00");
    setSelectedSim(automations.selectedSimId.toString());
    setWaMissedEnabled(Boolean(automations.whatsappMissedCallEnabled));
    if (automations.whatsappMissedCallTemplate !== undefined) {
      setWaMissedTemplate(automations.whatsappMissedCallTemplate);
    }
    setWaEndedEnabled(Boolean(automations.whatsappCallEndedEnabled));
    if (automations.whatsappCallEndedTemplate !== undefined) {
      setWaEndedTemplate(automations.whatsappCallEndedTemplate);
    }
    setWaAutoOpen(Boolean(automations.whatsappAutoOpen));
    setWaCountryCode(automations.whatsappCountryCode || "91");
    setWaAppPref(automations.whatsappAppPreference || "auto");
    setWaCloudEnabled(Boolean(automations.whatsappCloudApiEnabled));
    setWaPhoneNumberId(automations.whatsappPhoneNumberId || "");
    setWaAccessToken(automations.whatsappAccessToken || "");
  }, [automations]);

  const handleToggleMissed = async (val: boolean) => {
    setMissedEnabled(val);
    await updateAutomations({
      ...automations,
      missedCallEnabled: val,
    });
  };

  const handleToggleCallEnded = async (val: boolean) => {
    setCallEndedEnabled(val);
    await updateAutomations({
      ...automations,
      callEndedEnabled: val,
    });
  };

  const handleToggleWaMissed = async (val: boolean) => {
    setWaMissedEnabled(val);
    await updateAutomations({
      ...automations,
      whatsappMissedCallEnabled: val,
      whatsappMissedCallTemplate: waMissedTemplate,
    });
  };

  const handleToggleWaEnded = async (val: boolean) => {
    setWaEndedEnabled(val);
    await updateAutomations({
      ...automations,
      whatsappCallEndedEnabled: val,
      whatsappCallEndedTemplate: waEndedTemplate,
    });
  };

  const insertTag = (tag: string, target: "missed" | "ended") => {
    if (target === "missed") {
      setMissedTemplate((prev) => prev + " " + tag);
    } else {
      setCallEndedTemplate((prev) => prev + " " + tag);
    }
  };

  const applyPreset = (msg: string, target: "missed" | "ended") => {
    if (target === "missed") {
      setMissedTemplate(msg);
    } else {
      setCallEndedTemplate(msg);
    }
  };

  const handleSave = async () => {
    const simParsed = parseInt(selectedSim, 10);
    await updateAutomations({
      missedCallEnabled: missedEnabled,
      missedCallTemplate: missedTemplate,
      callEndedEnabled: callEndedEnabled,
      callEndedTemplate: callEndedTemplate,
      antiSpamHours: parseInt(antiSpamHours, 10) || 24,
      workingHoursOnly,
      workingHoursStart: workStart,
      workingHoursEnd: workEnd,
      selectedSimId: isNaN(simParsed) ? -1 : simParsed,
      whatsappMissedCallEnabled: waMissedEnabled,
      whatsappMissedCallTemplate: waMissedTemplate,
      whatsappCallEndedEnabled: waEndedEnabled,
      whatsappCallEndedTemplate: waEndedTemplate,
      whatsappAutoOpen: waAutoOpen,
      whatsappCountryCode: waCountryCode.replace(/[^0-9]/g, "") || "91",
      whatsappAppPreference: waAppPref,
      whatsappCloudApiEnabled: waCloudEnabled,
      whatsappPhoneNumberId: waPhoneNumberId.trim(),
      whatsappAccessToken: waAccessToken.trim(),
    });
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2500);
  };

  const TAGS = [
    "{name}",
    "{business_name}",
    "{whatsapp}",
    "{maps_link}",
    "{catalog_link}",
    "{phone}",
  ];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1 }}
    >
      <View style={styles.container}>
        <Appbar.Header style={styles.header}>
          <Appbar.Content
            title="Call Automations"
            subtitle="Configure automatic smart responses"
            titleStyle={styles.headerTitle}
            subtitleStyle={{ color: colors.textMuted }}
          />
          <Button
            mode="contained"
            icon={() => <Save color="white" size={16} />}
            onPress={handleSave}
            buttonColor={colors.primary}
            textColor="#FFFFFF"
            style={styles.saveHeaderBtn}
          >
            Save
          </Button>
        </Appbar.Header>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          {savedSuccess && (
            <Card style={styles.successBanner}>
              <Text style={styles.successText}>
                ✅ Automation rules saved successfully!
              </Text>
            </Card>
          )}

          {/* 1. Missed Call Auto-Responder */}
          <Card style={styles.ruleCard}>
            <Card.Content>
              <View style={styles.ruleHeader}>
                <View style={[styles.iconBox, { backgroundColor: colors.dangerBg }]}>
                  <PhoneMissed color={colors.danger} size={24} />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.ruleTitle}>Missed Call Responder</Text>
                  <Text style={styles.ruleSubtitle}>
                    Texts when a call is missed or unanswered
                  </Text>
                </View>
                <Switch
                  value={missedEnabled}
                  onValueChange={handleToggleMissed}
                  color={colors.primary}
                />
              </View>

              {missedEnabled && (
                <View style={{ marginTop: 14 }}>
                  <Text style={styles.label}>Pre-Built Industry Templates:</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.presetScroll}
                  >
                    {PRESET_TEMPLATES.filter((p) => p.category === "missed_call").map(
                      (p) => (
                        <Chip
                          key={p.id}
                          style={styles.presetChip}
                          textStyle={styles.presetChipText}
                          onPress={() => applyPreset(p.message, "missed")}
                        >
                          {p.title}
                        </Chip>
                      )
                    )}
                  </ScrollView>

                  <Text style={styles.label}>✍️ Custom Styled Message Template:</Text>
                  <RichTextEditor
                    value={missedTemplate}
                    onChangeText={setMissedTemplate}
                    placeholder="Enter missed call auto-reply... Select text & tap Bold/Italic to customize!"
                    tags={TAGS}
                    minHeight={120}
                  />

                  {/* SMS Live Preview */}
                  <View style={styles.previewBox}>
                    <View style={styles.previewHeader}>
                      <MessageSquare color={colors.textMuted} size={14} />
                      <Text style={styles.previewHeaderText}>Customer Phone Preview</Text>
                    </View>
                    <View style={styles.smsBubble}>
                      <Text style={styles.smsBubbleText}>
                        {replaceTags(missedTemplate, "Rahul Sharma")}
                      </Text>
                    </View>
                  </View>
                </View>
              )}
            </Card.Content>
          </Card>

          {/* 2. Post-Call Brand Card & Thank You */}
          <Card style={styles.ruleCard}>
            <Card.Content>
              <View style={styles.ruleHeader}>
                <View style={[styles.iconBox, { backgroundColor: colors.successBg }]}>
                  <PhoneCall color={colors.success} size={24} />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.ruleTitle}>Post-Call Brand Card</Text>
                  <Text style={styles.ruleSubtitle}>
                    Sends visiting card & review link after call ends
                  </Text>
                </View>
                <Switch
                  value={callEndedEnabled}
                  onValueChange={handleToggleCallEnded}
                  color={colors.primary}
                />
              </View>

              {callEndedEnabled && (
                <View style={{ marginTop: 14 }}>
                  <Text style={styles.label}>Pre-Built Industry Templates:</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.presetScroll}
                  >
                    {PRESET_TEMPLATES.filter((p) => p.category === "call_ended").map(
                      (p) => (
                        <Chip
                          key={p.id}
                          style={styles.presetChip}
                          textStyle={styles.presetChipText}
                          onPress={() => applyPreset(p.message, "ended")}
                        >
                          {p.title}
                        </Chip>
                      )
                    )}
                  </ScrollView>

                  <Text style={styles.label}>✍️ Custom Styled Message Template:</Text>
                  <RichTextEditor
                    value={callEndedTemplate}
                    onChangeText={setCallEndedTemplate}
                    placeholder="Enter post-call visiting card message... Select text & tap Bold/Italic to customize!"
                    tags={TAGS}
                    minHeight={120}
                  />

                  {/* SMS Live Preview */}
                  <View style={styles.previewBox}>
                    <View style={styles.previewHeader}>
                      <MessageSquare color={colors.textMuted} size={14} />
                      <Text style={styles.previewHeaderText}>Customer Phone Preview</Text>
                    </View>
                    <View style={styles.smsBubble}>
                      <Text style={styles.smsBubbleText}>
                        {replaceTags(callEndedTemplate, "Dr. Priya Patel")}
                      </Text>
                    </View>
                  </View>
                </View>
              )}
            </Card.Content>
          </Card>

          {/* 2B. WhatsApp Follow-Up After Calls */}
          <Text style={styles.sectionHeader}>💬 WhatsApp Auto-Messaging</Text>

          {/* WhatsApp on Missed Call */}
          <Card style={styles.ruleCard}>
            <Card.Content>
              <View style={styles.ruleHeader}>
                <View style={[styles.iconBox, { backgroundColor: colors.successBg }]}>
                  <MessageCircle color={colors.success} size={24} />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.ruleTitle}>WhatsApp on Missed Call</Text>
                  <Text style={styles.ruleSubtitle}>
                    Follow up on WhatsApp when you miss a call
                  </Text>
                </View>
                <Switch
                  value={waMissedEnabled}
                  onValueChange={handleToggleWaMissed}
                  color={colors.success}
                />
              </View>

              {waMissedEnabled && (
                <View style={{ marginTop: 14 }}>
                  <Text style={styles.label}>✍️ Missed Call WhatsApp Message:</Text>
                  <RichTextEditor
                    value={waMissedTemplate}
                    onChangeText={setWaMissedTemplate}
                    placeholder="Enter WhatsApp reply for missed calls..."
                    tags={TAGS}
                    minHeight={105}
                  />
                  <View style={styles.previewBox}>
                    <View style={styles.previewHeader}>
                      <MessageCircle color={colors.success} size={14} />
                      <Text style={styles.previewHeaderText}>WhatsApp Preview</Text>
                    </View>
                    <View style={styles.smsBubble}>
                      <Text style={styles.smsBubbleText}>
                        {replaceTags(waMissedTemplate, "Rahul Sharma")}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              <Divider style={styles.divider} />

              {/* WhatsApp on Call Ended */}
              <View style={styles.ruleHeader}>
                <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
                  <MessageCircle color={colors.primary} size={24} />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.ruleTitle}>WhatsApp When Call Ends</Text>
                  <Text style={styles.ruleSubtitle}>
                    Send digital card & info on WhatsApp after an answered call
                  </Text>
                </View>
                <Switch
                  value={waEndedEnabled}
                  onValueChange={handleToggleWaEnded}
                  color={colors.primary}
                />
              </View>

              {waEndedEnabled && (
                <View style={{ marginTop: 14 }}>
                  <Text style={styles.label}>✍️ Post-Call WhatsApp Message:</Text>
                  <RichTextEditor
                    value={waEndedTemplate}
                    onChangeText={setWaEndedTemplate}
                    placeholder="Enter post-call WhatsApp message..."
                    tags={TAGS}
                    minHeight={105}
                  />
                  <View style={styles.previewBox}>
                    <View style={styles.previewHeader}>
                      <MessageCircle color={colors.primary} size={14} />
                      <Text style={styles.previewHeaderText}>WhatsApp Preview</Text>
                    </View>
                    <View style={styles.smsBubble}>
                      <Text style={styles.smsBubbleText}>
                        {replaceTags(waEndedTemplate, "Dr. Priya Patel")}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {(waMissedEnabled || waEndedEnabled) && (
                <View style={{ marginTop: 14 }}>
                  <Divider style={styles.divider} />

                  <View style={styles.settingRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.settingTitle}>Default Country Code</Text>
                      <Text style={styles.settingDesc}>
                        Prepended to 10-digit numbers for WhatsApp (e.g. 91)
                      </Text>
                    </View>
                    <TextInput
                      mode="outlined"
                      value={waCountryCode}
                      onChangeText={setWaCountryCode}
                      keyboardType="number-pad"
                      textColor={colors.textPrimary}
                      outlineColor={colors.borderInput}
                      activeOutlineColor={colors.primary}
                      style={[styles.numberInput, { width: 82 }]}
                      left={<TextInput.Affix text="+" textStyle={{ color: colors.textMuted }} />}
                    />
                  </View>

                  <Text style={[styles.label, { marginTop: 12 }]}>Preferred WhatsApp App:</Text>
                  <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
                    {[
                      { key: "auto", label: "Auto Detect" },
                      { key: "whatsapp", label: "WhatsApp" },
                      { key: "whatsapp_business", label: "WA Business" },
                    ].map((opt) => {
                      const active = waAppPref === opt.key;
                      return (
                        <Chip
                          key={opt.key}
                          selected={active}
                          onPress={() => setWaAppPref(opt.key as any)}
                          style={[
                            styles.presetChip,
                            active && { backgroundColor: colors.primaryAccent },
                          ]}
                          textStyle={{
                            fontSize: 11,
                            fontWeight: active ? "700" : "500",
                            color: active ? colors.primary : colors.textSecondary,
                          }}
                        >
                          {opt.label}
                        </Chip>
                      );
                    })}
                  </View>

                  <View style={styles.settingRow}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.settingTitle}>Auto-Open WhatsApp Composer</Text>
                      <Text style={styles.settingDesc}>
                        When app is open, jump straight into WhatsApp chat; otherwise show a 1-tap notification
                      </Text>
                    </View>
                    <Switch
                      value={waAutoOpen}
                      onValueChange={setWaAutoOpen}
                      color={colors.primary}
                    />
                  </View>

                  <Divider style={styles.divider} />

                  <View style={styles.settingRow}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.settingTitle}>Silent Cloud API Dispatch (Optional)</Text>
                      <Text style={styles.settingDesc}>
                        Send completely in background via Meta WhatsApp Cloud API (requires Phone ID & Token)
                      </Text>
                    </View>
                    <Switch
                      value={waCloudEnabled}
                      onValueChange={setWaCloudEnabled}
                      color={colors.primary}
                    />
                  </View>

                  {waCloudEnabled && (
                    <View style={{ marginTop: 10 }}>
                      <TextInput
                        mode="outlined"
                        label="WhatsApp Phone Number ID"
                        value={waPhoneNumberId}
                        onChangeText={setWaPhoneNumberId}
                        textColor={colors.textPrimary}
                        outlineColor={colors.borderInput}
                        activeOutlineColor={colors.primary}
                        style={styles.textInput}
                      />
                      <TextInput
                        mode="outlined"
                        label="Meta Permanent / Graph API Token"
                        value={waAccessToken}
                        onChangeText={setWaAccessToken}
                        secureTextEntry
                        textColor={colors.textPrimary}
                        outlineColor={colors.borderInput}
                        activeOutlineColor={colors.primary}
                        style={styles.textInput}
                      />
                    </View>
                  )}
                </View>
              )}
            </Card.Content>
          </Card>

          {/* 3. Smart Operating Rules */}
          <Text style={styles.sectionHeader}>🛡️ Smart Safeguards & Routing</Text>

          <Card style={styles.ruleCard}>
            <Card.Content>
              {/* Anti-Spam frequency */}
              <View style={styles.settingRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.settingTitle}>Anti-Spam Cooldown</Text>
                  <Text style={styles.settingDesc}>
                    Don't text the same customer twice within this window
                  </Text>
                </View>
                <TextInput
                  mode="outlined"
                  value={antiSpamHours}
                  onChangeText={setAntiSpamHours}
                  keyboardType="number-pad"
                  textColor={colors.textPrimary}
                  placeholderTextColor={colors.textPlaceholder}
                  outlineColor={colors.borderInput}
                  activeOutlineColor={colors.primary}
                  style={styles.numberInput}
                  right={<TextInput.Affix text="hrs" textStyle={{ color: colors.textMuted }} />}
                />
              </View>

              <Divider style={styles.divider} />

              {/* Working hours */}
              <View style={styles.settingRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.settingTitle}>Business Hours Filter</Text>
                  <Text style={styles.settingDesc}>
                    Only send auto-replies during work hours
                  </Text>
                </View>
                <Switch
                  value={workingHoursOnly}
                  onValueChange={setWorkingHoursOnly}
                  color={colors.primary}
                />
              </View>

              {workingHoursOnly && (
                <View style={styles.hoursRow}>
                  <TextInput
                    mode="outlined"
                    label="Start (HH:MM)"
                    value={workStart}
                    onChangeText={setWorkStart}
                    textColor={colors.textPrimary}
                    placeholderTextColor={colors.textPlaceholder}
                    outlineColor={colors.borderInput}
                    activeOutlineColor={colors.primary}
                    style={{ flex: 1, marginRight: 8, backgroundColor: colors.bgInput }}
                  />
                  <TextInput
                    mode="outlined"
                    label="End (HH:MM)"
                    value={workEnd}
                    onChangeText={setWorkEnd}
                    textColor={colors.textPrimary}
                    placeholderTextColor={colors.textPlaceholder}
                    outlineColor={colors.borderInput}
                    activeOutlineColor={colors.primary}
                    style={{ flex: 1, marginLeft: 8, backgroundColor: colors.bgInput }}
                  />
                </View>
              )}

              <Divider style={styles.divider} />

              {/* SIM Routing */}
              <Text style={styles.settingTitle}>Preferred SIM Card & Number</Text>
              <Text style={styles.settingDesc}>
                Select which phone number / SIM sends automated call replies
              </Text>

              <RadioButton.Group
                onValueChange={(val) => setSelectedSim(val)}
                value={selectedSim}
              >
                {simCards.map((s) => {
                  const isCur =
                    selectedSim === s.subscriptionId.toString() ||
                    selectedSim === s.simSlotIndex.toString() ||
                    (selectedSim === "-1" && s.simSlotIndex === 0);
                  const op = getSimOperator(s);
                  const phone = getSimPhoneNumber(s);

                  return (
                    <View
                      key={s.subscriptionId}
                      style={[styles.radioRow, isCur && styles.radioRowActive]}
                    >
                      <RadioButton
                        value={s.subscriptionId.toString()}
                        color={colors.primary}
                      />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Text
                            style={[
                              styles.radioText,
                              isCur && { fontWeight: "800", color: colors.primary },
                            ]}
                          >
                            SIM {s.simSlotIndex + 1}
                          </Text>
                          <View
                            style={{
                              backgroundColor: isCur ? colors.primaryAccent : colors.border,
                              paddingHorizontal: 8,
                              paddingVertical: 2,
                              borderRadius: 6,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: "800",
                                color: isCur ? colors.primary : colors.textSecondary,
                              }}
                            >
                              OPERATOR: {op.toUpperCase()}
                            </Text>
                          </View>
                        </View>

                        <Text style={{ fontSize: 12, color: colors.primary, fontWeight: "600", marginTop: 2 }}>
                          {phone ? `📞 ${phone}` : "No number saved (Set on Dashboard)"}
                        </Text>

                        <Text style={{ fontSize: 11, color: isCur ? colors.success : colors.textMuted, marginTop: 2 }}>
                          {isCur ? "● Active sender for all call responses" : "Tap radio to select this operator"}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </RadioButton.Group>
            </Card.Content>
          </Card>

          <Button
            mode="contained"
            icon={() => <Save color="white" size={18} />}
            onPress={handleSave}
            buttonColor={colors.primary}
            textColor="#FFFFFF"
            style={styles.saveBottomBtn}
            contentStyle={{ paddingVertical: 6 }}
          >
            Save All Automation Rules
          </Button>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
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
    saveHeaderBtn: {
      backgroundColor: c.primary,
      borderRadius: 8,
    },
    scrollContent: {
      padding: 16,
      paddingBottom: 40,
    },
    successBanner: {
      backgroundColor: c.successBg,
      padding: 12,
      borderRadius: 10,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: c.successBorder,
    },
    successText: {
      color: c.successText,
      fontWeight: "700",
      textAlign: "center",
    },
    sectionHeader: {
      fontSize: 14,
      fontWeight: "700",
      color: c.textSecondary,
      marginBottom: 10,
      marginTop: 10,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    ruleCard: {
      backgroundColor: c.bgCard,
      borderRadius: 16,
      elevation: 1,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: c.border,
    },
    ruleHeader: {
      flexDirection: "row",
      alignItems: "center",
    },
    iconBox: {
      width: 44,
      height: 44,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    ruleTitle: {
      fontSize: 15,
      fontWeight: "700",
      color: c.textPrimary,
    },
    ruleSubtitle: {
      fontSize: 11,
      color: c.textMuted,
      marginTop: 2,
    },
    label: {
      fontSize: 12,
      fontWeight: "600",
      color: c.textSecondary,
      marginBottom: 6,
      marginTop: 8,
    },
    presetScroll: {
      marginBottom: 8,
    },
    presetChip: {
      marginRight: 8,
      backgroundColor: c.bgCardSubtle,
      borderWidth: 1,
      borderColor: c.border,
    },
    presetChipText: {
      fontSize: 11,
      color: c.textSecondary,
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
    textInput: {
      marginBottom: 12,
      backgroundColor: c.bgInput,
    },
    previewBox: {
      backgroundColor: c.bgCardSubtle,
      borderRadius: 12,
      padding: 12,
      borderWidth: 1,
      borderColor: c.border,
    },
    previewHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginBottom: 8,
    },
    previewHeaderText: {
      fontSize: 11,
      fontWeight: "600",
      color: c.textMuted,
      textTransform: "uppercase",
    },
    smsBubble: {
      backgroundColor: c.bgCard,
      padding: 12,
      borderRadius: 12,
      borderBottomLeftRadius: 2,
      borderWidth: 1,
      borderColor: c.border,
    },
    smsBubbleText: {
      fontSize: 13,
      color: c.textPrimary,
      lineHeight: 18,
    },
    settingRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 4,
    },
    settingTitle: {
      fontSize: 14,
      fontWeight: "700",
      color: c.textPrimary,
    },
    settingDesc: {
      fontSize: 11,
      color: c.textMuted,
      marginTop: 2,
    },
    numberInput: {
      width: 90,
      backgroundColor: c.bgInput,
    },
    hoursRow: {
      flexDirection: "row",
      marginTop: 8,
    },
    radioRow: {
      flexDirection: "row",
      alignItems: "center",
      marginVertical: 4,
      padding: 8,
      borderRadius: 10,
      backgroundColor: c.bgCardSubtle,
      borderWidth: 1,
      borderColor: c.border,
    },
    radioRowActive: {
      backgroundColor: c.primaryLight,
      borderWidth: 1,
      borderColor: c.primaryBorder,
    },
    radioText: {
      fontSize: 13,
      color: c.textPrimary,
      marginLeft: 4,
    },
    divider: {
      marginVertical: 12,
    },
    saveBottomBtn: {
      backgroundColor: c.primary,
      borderRadius: 12,
      marginTop: 8,
    },
  });

