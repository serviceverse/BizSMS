import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Platform,
} from "react-native";
import {
  Bold,
  Italic,
  Code,
  Type,
  Smile,
  Sparkles,
  RotateCcw,
  Minus,
  Check,
} from "lucide-react-native";
import {
  applyRichFormat,
  insertAtCursor,
  PROMO_HEADLINES,
  AESTHETIC_DIVIDERS,
  POPULAR_EMOJIS,
  RichFormatStyle,
} from "../utils/richTextFormatter";
import { calculateSmsParts } from "../services/smsService";
import { AppColorPalette, useAppTheme } from "../theme/theme";

interface RichTextEditorProps {
  value: string;
  onChangeText: (text: string) => void;
  tags?: string[];
  placeholder?: string;
  minHeight?: number;
  previewSample?: string;
  onTagInsert?: (tag: string) => void;
}

export default function RichTextEditor({
  value,
  onChangeText,
  tags = [
    "{name}",
    "{business_name}",
    "{whatsapp}",
    "{maps_link}",
    "{catalog_link}",
  ],
  placeholder = "Write your broadcast message here... Use Bold & Italic tools above to customize text!",
  minHeight = 120,
}: RichTextEditorProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [selection, setSelection] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const [showEmojis, setShowEmojis] = useState(false);
  const [showHeadlines, setShowHeadlines] = useState(false);
  const [showDividers, setShowDividers] = useState(false);

  const handleFormat = (style: RichFormatStyle) => {
    const res = applyRichFormat(value, selection, style);
    onChangeText(res.newText);
    setSelection(res.newSelection);
  };

  const handleInsert = (textToInsert: string) => {
    const res = insertAtCursor(value, selection, textToInsert);
    onChangeText(res.newText);
    setSelection(res.newSelection);
  };

  const smsMetrics = calculateSmsParts(value);

  return (
    <View style={styles.container}>
      {/* Primary Formatting Toolbar */}
      <View style={styles.toolbar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolbarScroll}
        >
          <TouchableOpacity
            style={[styles.toolBtn, styles.toolBtnActive]}
            onPress={() => handleFormat("bold")}
            activeOpacity={0.7}
          >
            <Bold color={colors.primaryDark} size={16} />
            <Text style={styles.toolBtnTextBold}>Bold</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolBtn}
            onPress={() => handleFormat("italic")}
            activeOpacity={0.7}
          >
            <Italic color={colors.textSecondary} size={15} />
            <Text style={styles.toolBtnTextItalic}>Italic</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolBtn}
            onPress={() => handleFormat("mono")}
            activeOpacity={0.7}
          >
            <Code color={colors.textSecondary} size={15} />
            <Text style={styles.toolBtnTextMono}>Code</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolBtn}
            onPress={() => handleFormat("upper")}
            activeOpacity={0.7}
          >
            <Type color={colors.textSecondary} size={15} />
            <Text style={styles.toolBtnText}>CAPS</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolBtn}
            onPress={() => handleFormat("normal")}
            activeOpacity={0.7}
          >
            <RotateCcw color={colors.textMuted} size={14} />
            <Text style={styles.toolBtnText}>Plain</Text>
          </TouchableOpacity>

          <View style={styles.toolbarDivider} />

          <TouchableOpacity
            style={styles.toolIconBtn}
            onPress={() => handleInsert("\n• ")}
            activeOpacity={0.7}
          >
            <Text style={styles.bulletText}>• List</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolIconBtn}
            onPress={() => handleInsert("\n✓ ")}
            activeOpacity={0.7}
          >
            <Check color={colors.successText} size={14} />
            <Text style={[styles.toolBtnText, { color: colors.successText }]}>Check</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolBtn, showDividers && styles.toolBtnSelected]}
            onPress={() => {
              setShowDividers(!showDividers);
              if (showHeadlines) setShowHeadlines(false);
              if (showEmojis) setShowEmojis(false);
            }}
            activeOpacity={0.7}
          >
            <Minus color={colors.textSecondary} size={14} />
            <Text style={styles.toolBtnText}>Line</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolBtn, showHeadlines && styles.toolBtnSelected]}
            onPress={() => {
              setShowHeadlines(!showHeadlines);
              if (showDividers) setShowDividers(false);
              if (showEmojis) setShowEmojis(false);
            }}
            activeOpacity={0.7}
          >
            <Sparkles color={colors.warning} size={14} />
            <Text style={[styles.toolBtnText, { color: colors.warningText }]}>Headlines</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolBtn, showEmojis && styles.toolBtnSelected]}
            onPress={() => {
              setShowEmojis(!showEmojis);
              if (showHeadlines) setShowHeadlines(false);
              if (showDividers) setShowDividers(false);
            }}
            activeOpacity={0.7}
          >
            <Smile color={colors.primary} size={15} />
            <Text style={[styles.toolBtnText, { color: colors.primary }]}>Emoji</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {showHeadlines && (
        <View style={styles.drawerContainer}>
          <Text style={styles.drawerTitle}>⚡ 1-Tap Bold Headlines:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 4 }}>
            {PROMO_HEADLINES.map((h, idx) => (
              <TouchableOpacity
                key={idx}
                style={styles.drawerChip}
                onPress={() => {
                  handleInsert(h.text);
                  setShowHeadlines(false);
                }}
              >
                <Text style={styles.drawerChipText}>{h.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {showDividers && (
        <View style={styles.drawerContainer}>
          <Text style={styles.drawerTitle}>📐 Format Dividers:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 4 }}>
            {AESTHETIC_DIVIDERS.map((div, idx) => (
              <TouchableOpacity
                key={idx}
                style={styles.dividerChip}
                onPress={() => {
                  handleInsert(`\n${div}\n`);
                  setShowDividers(false);
                }}
              >
                <Text style={styles.dividerChipText}>{div}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {showEmojis && (
        <View style={styles.drawerContainer}>
          <Text style={styles.drawerTitle}>😃 Business Emojis:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 4 }}>
            {POPULAR_EMOJIS.map((emoji, idx) => (
              <TouchableOpacity
                key={idx}
                style={styles.emojiBtn}
                onPress={() => handleInsert(emoji)}
              >
                <Text style={styles.emojiText}>{emoji}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <View style={[styles.inputWrapper, { minHeight }]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textPlaceholder}
          multiline
          textAlignVertical="top"
          onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
          style={[styles.textInput, { minHeight, color: colors.textPrimary }]}
        />
      </View>

      <View style={styles.metricsBar}>
        <Text style={[styles.metricsText, smsMetrics.parts > 1 && { color: colors.warning }]}>
          📏 {smsMetrics.charCount} chars • {smsMetrics.parts} {smsMetrics.parts === 1 ? "part" : "parts"}{" "}
          {smsMetrics.isUnicode ? "(Unicode/Styled/Emoji)" : "(Standard GSM)"}
        </Text>
        <Text style={[styles.metricsStatus, smsMetrics.parts > 1 ? { color: colors.warning } : { color: colors.successText }]}>
          {smsMetrics.parts > 1 ? `⚠️ Multi-part (${smsMetrics.parts} segments)` : "✓ Single Segment"}
        </Text>
      </View>

      <View style={styles.tagsSection}>
        <Text style={styles.tagsLabel}>Insert Dynamic Tags:</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 4 }}>
          {tags.map((t) => (
            <TouchableOpacity
              key={t}
              style={styles.tagBadge}
              onPress={() => handleInsert(" " + t + " ")}
              activeOpacity={0.7}
            >
              <Text style={styles.tagText}>{t}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const createStyles = (c: AppColorPalette) =>
  StyleSheet.create({
    container: {
      marginVertical: 4,
      borderRadius: 14,
      backgroundColor: c.bgCanvas,
      borderWidth: 1,
      borderColor: c.borderInput,
      overflow: "hidden",
    },
    toolbar: {
      backgroundColor: c.bgCardSubtle,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      paddingVertical: 6,
      paddingHorizontal: 8,
    },
    toolbarScroll: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    toolBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: c.bgCard,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border,
    },
    toolBtnActive: {
      backgroundColor: c.primaryLight,
      borderColor: c.primaryBorder,
    },
    toolBtnSelected: {
      backgroundColor: c.warningBg,
      borderColor: c.warningBorder,
    },
    toolBtnText: {
      fontSize: 12,
      fontWeight: "600",
      color: c.textSecondary,
    },
    toolBtnTextBold: {
      fontSize: 12,
      fontWeight: "800",
      color: c.primaryDark,
    },
    toolBtnTextItalic: {
      fontSize: 12,
      fontWeight: "600",
      fontStyle: "italic",
      color: c.textSecondary,
    },
    toolBtnTextMono: {
      fontSize: 12,
      fontWeight: "600",
      fontFamily: Platform.OS === "android" ? "monospace" : "Menlo",
      color: c.textSecondary,
    },
    toolIconBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      backgroundColor: c.bgCard,
      paddingHorizontal: 8,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border,
    },
    bulletText: {
      fontSize: 12,
      fontWeight: "700",
      color: c.textSecondary,
    },
    toolbarDivider: {
      width: 1,
      height: 20,
      backgroundColor: c.borderInput,
      marginHorizontal: 4,
    },
    drawerContainer: {
      backgroundColor: c.bgCard,
      padding: 8,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    drawerTitle: {
      fontSize: 11,
      fontWeight: "700",
      color: c.textMuted,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    drawerChip: {
      backgroundColor: c.warningBg,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
      marginRight: 6,
      borderWidth: 1,
      borderColor: c.warningBorder,
    },
    drawerChipText: {
      fontSize: 12,
      fontWeight: "700",
      color: c.warningText,
    },
    dividerChip: {
      backgroundColor: c.bgCardSubtle,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: 6,
      marginRight: 6,
      borderWidth: 1,
      borderColor: c.border,
    },
    dividerChipText: {
      fontSize: 11,
      color: c.textSecondary,
      fontFamily: Platform.OS === "android" ? "monospace" : "Menlo",
    },
    emojiBtn: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      backgroundColor: c.primaryLight,
      borderRadius: 6,
      marginRight: 4,
    },
    emojiText: {
      fontSize: 18,
    },
    inputWrapper: {
      backgroundColor: c.bgInput,
      padding: 10,
    },
    textInput: {
      fontSize: 14,
      color: c.textPrimary,
      lineHeight: 22,
      padding: 0,
    },
    metricsBar: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      backgroundColor: c.bgCanvas,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    metricsText: {
      fontSize: 11,
      fontWeight: "600",
      color: c.textMuted,
    },
    metricsStatus: {
      fontSize: 11,
      fontWeight: "700",
    },
    tagsSection: {
      backgroundColor: c.bgCardSubtle,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    tagsLabel: {
      fontSize: 11,
      fontWeight: "700",
      color: c.textSecondary,
      textTransform: "uppercase",
    },
    tagBadge: {
      backgroundColor: c.primaryLight,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
      marginRight: 6,
      borderWidth: 1,
      borderColor: c.primaryBorder,
    },
    tagText: {
      fontSize: 12,
      fontWeight: "700",
      color: c.primaryDark,
    },
  });
