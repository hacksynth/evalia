import type { TutorMessage, TutorMode } from "@evalia/sdk";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../../src/auth/AuthContext.tsx";
import { OfflineMarkdownView } from "../../src/components/OfflineMarkdownView.tsx";
import { Banner, EmptyState } from "../../src/components/UiPrimitives.tsx";
import { useI18n } from "../../src/i18n/I18nProvider.tsx";
import { useTheme } from "../../src/theme/ThemeProvider.tsx";
import { RADIUS, SPACING } from "../../src/theme/tokens.ts";

export default function TutorScreen() {
  const { nodeId } = useLocalSearchParams<{ nodeId: string }>();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { client, isOnline } = useAuth();

  const [mode, setMode] = useState<TutorMode>("socratic");
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [convertedNotice, setConvertedNotice] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<FlatList<TutorMessage>>(null);

  const loadThread = useCallback(async () => {
    if (!client || !nodeId || !isOnline) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await client.getTutorThread(nodeId);
      setMessages(res.messages);
      if (res.thread?.mode) {
        setMode(res.thread.mode);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [client, nodeId, isOnline]);

  useEffect(() => {
    void loadThread();
  }, [loadThread]);

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!client || !nodeId || !trimmed || sending) return;
    setInput("");
    setSending(true);
    setError(null);
    setConvertedNotice(null);

    try {
      const reply = await client.sendTutorMessage(nodeId, {
        message: trimmed,
        mode,
      });
      setMessages((prev) => [...prev, reply.userMessage, reply.assistantMessage]);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
    } catch (err) {
      setInput(trimmed);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const handleConvertToCard = async (message: TutorMessage) => {
    if (!client || !nodeId || convertingId) return;
    setConvertingId(message.id);
    setError(null);
    setConvertedNotice(null);
    try {
      await client.convertTutorExcerptToCard(nodeId, {
        excerpt: message.content.slice(0, 1200),
      });
      setConvertedNotice(t.tutor.convertedSuccess);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConvertingId(null);
    }
  };

  const modeOptions: Array<{ id: TutorMode; label: string }> = [
    { id: "socratic", label: t.tutor.modeSocratic },
    { id: "feynman", label: t.tutor.modeFeynman },
    { id: "qa", label: t.tutor.modeQa },
  ];

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.canvas }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
    >
      {/* Tutor Mode Bar */}
      <View
        style={[
          styles.modeBar,
          { backgroundColor: colors.canvasElevated, borderBottomColor: colors.hairline },
        ]}
      >
        {modeOptions.map((item) => {
          const active = mode === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setMode(item.id)}
              style={[
                styles.modeChip,
                {
                  backgroundColor: active ? colors.primary : colors.hairlineSoft,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.onPrimary : colors.body,
                  fontSize: 13,
                  fontWeight: "600",
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.bannerWrap}>
        {!isOnline ? <Banner text={t.tutor.offlineDisabled} tone="warning" /> : null}
        {convertedNotice ? <Banner text={convertedNotice} tone="success" /> : null}
        {error ? <Banner text={error} tone="error" /> : null}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.ink} />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.messageList}
          ListEmptyComponent={
            <EmptyState
              icon={<Ionicons name="chatbubble-ellipses-outline" size={38} color={colors.mute} />}
              title={t.tutor.title}
              body={t.tutor.emptyHint}
            />
          }
          renderItem={({ item }) => {
            const isUser = item.role === "user";
            return (
              <View
                style={[
                  styles.bubbleWrap,
                  isUser ? styles.bubbleRight : styles.bubbleLeft,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    {
                      backgroundColor: isUser ? colors.primary : colors.canvasElevated,
                      borderColor: isUser ? colors.primary : colors.hairline,
                    },
                  ]}
                >
                  {isUser ? (
                    <Text style={[styles.userText, { color: colors.onPrimary }]}>
                      {item.content}
                    </Text>
                  ) : (
                    <>
                      <OfflineMarkdownView
                        markdown={item.content}
                        preferNativeForPlainText
                        compact
                        fontSize={15}
                        minHeight={28}
                      />
                      <View style={[styles.assistantFooter, { borderTopColor: colors.hairline }]}>
                        <Pressable
                          onPress={() => void handleConvertToCard(item)}
                          disabled={!isOnline || convertingId === item.id}
                          style={styles.convertBtn}
                        >
                          {convertingId === item.id ? (
                            <ActivityIndicator size="small" color={colors.link} />
                          ) : (
                            <Ionicons name="albums-outline" size={14} color={colors.link} />
                          )}
                          <Text style={[styles.convertText, { color: colors.link }]}>
                            {convertingId === item.id
                              ? t.tutor.converting
                              : t.tutor.convertToCard}
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}

      {/* Composer */}
      <View
        style={[
          styles.composer,
          { backgroundColor: colors.canvasElevated, borderTopColor: colors.hairline },
        ]}
      >
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={t.tutor.inputPlaceholder}
          placeholderTextColor={colors.faint}
          editable={isOnline && !sending}
          multiline
          style={[
            styles.input,
            {
              color: colors.ink,
              backgroundColor: colors.canvas,
              borderColor: colors.hairlineStrong,
            },
          ]}
        />
        <Pressable
          onPress={() => void handleSend()}
          disabled={!isOnline || sending || !input.trim()}
          style={({ pressed }) => [
            styles.sendBtn,
            {
              backgroundColor: colors.primary,
              opacity: !isOnline || sending || !input.trim() ? 0.45 : pressed ? 0.8 : 1,
            },
          ]}
        >
          {sending ? (
            <ActivityIndicator size="small" color={colors.onPrimary} />
          ) : (
            <Ionicons name="arrow-up" size={20} color={colors.onPrimary} />
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  modeBar: {
    flexDirection: "row",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  bannerWrap: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    gap: SPACING.xs,
  },
  messageList: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  bubbleWrap: {
    width: "100%",
  },
  bubbleRight: {
    alignItems: "flex-end",
  },
  bubbleLeft: {
    alignItems: "flex-start",
  },
  bubble: {
    maxWidth: "88%",
    minWidth: 140,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  userText: {
    fontSize: 15,
    lineHeight: 22,
  },
  assistantFooter: {
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  convertBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  convertText: {
    fontSize: 12,
    fontWeight: "600",
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 110,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
    fontSize: 15,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
