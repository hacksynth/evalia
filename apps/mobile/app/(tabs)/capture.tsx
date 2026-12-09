import type { BackgroundJob, ImportSourceResponse, SubjectSummary } from "@evalia/sdk";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../../src/auth/AuthContext.tsx";
import { Banner, Button, Card } from "../../src/components/UiPrimitives.tsx";
import { useI18n } from "../../src/i18n/I18nProvider.tsx";
import { useTheme } from "../../src/theme/ThemeProvider.tsx";
import { RADIUS, SPACING } from "../../src/theme/tokens.ts";

type CaptureMode = "url" | "text" | "file" | "photo";

interface SelectedUploadFile {
  uri: string;
  name: string;
  mimeType: string;
}

export default function CaptureTabScreen() {
  const params = useLocalSearchParams<{ subjectId?: string }>();
  const { colors } = useTheme();
  const { t, fmt } = useI18n();
  const {
    client,
    repo,
    activeInstance,
    isOnline,
    incomingShare,
    clearIncomingShare,
  } = useAuth();

  const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(params.subjectId ?? "");
  const [mode, setMode] = useState<CaptureMode>("url");
  const [title, setTitle] = useState("");
  const [urlValue, setUrlValue] = useState("");
  const [textValue, setTextValue] = useState("");
  const [selectedFile, setSelectedFile] = useState<SelectedUploadFile | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadSubjects = useCallback(async () => {
    if (!activeInstance) return;
    try {
      let list: SubjectSummary[] = [];
      if (client && isOnline) {
        list = await client.listSubjects();
        if (repo) await repo.saveSubjects(activeInstance.id, list);
      } else if (repo) {
        list = await repo.getCachedSubjects(activeInstance.id);
      }
      setSubjects(list);
      if (params.subjectId) {
        setSelectedSubjectId(params.subjectId);
      } else if (list.length > 0 && !selectedSubjectId) {
        setSelectedSubjectId(list[0]!.id);
      }
    } catch {
      if (repo) {
        const cached = await repo.getCachedSubjects(activeInstance.id);
        setSubjects(cached);
        if (cached.length > 0 && !selectedSubjectId) {
          setSelectedSubjectId(cached[0]!.id);
        }
      }
    }
  }, [activeInstance, client, repo, isOnline, params.subjectId, selectedSubjectId]);

  useFocusEffect(
    useCallback(() => {
      void loadSubjects();
    }, [loadSubjects]),
  );

  // Pre-fill form when arriving from iOS Share Extension / Android Share Intent
  useEffect(() => {
    if (!incomingShare) return;
    setError(null);
    setSuccessMsg(null);
    if (incomingShare.kind === "url") {
      setMode("url");
      setUrlValue(incomingShare.url);
      if (incomingShare.title) setTitle(incomingShare.title);
    } else if (incomingShare.kind === "text") {
      setMode("text");
      setTextValue(incomingShare.text);
      if (incomingShare.title) setTitle(incomingShare.title);
    } else if (incomingShare.kind === "file") {
      setMode(incomingShare.isImage ? "photo" : "file");
      setSelectedFile({
        uri: incomingShare.uri,
        name: incomingShare.name,
        mimeType: incomingShare.mimeType,
      });
    }
  }, [incomingShare]);

  const handlePickDocument = async () => {
    setError(null);
    const result = await DocumentPicker.getDocumentAsync({
      type: ["application/pdf", "text/markdown", "text/plain", "image/*"],
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setSelectedFile({
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? "application/octet-stream",
    });
  };

  const handlePickPhoto = async (fromCamera: boolean) => {
    setError(null);
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setError(t.scanner.permissionBody);
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        quality: 0.85,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setSelectedFile({
        uri: asset.uri,
        name: asset.fileName ?? `scan-${Date.now()}.jpg`,
        mimeType: asset.mimeType ?? "image/jpeg",
      });
    } else {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setSelectedFile({
        uri: asset.uri,
        name: asset.fileName ?? `photo-${Date.now()}.jpg`,
        mimeType: asset.mimeType ?? "image/jpeg",
      });
    }
  };

  const handleImport = async () => {
    if (!client || !selectedSubjectId || !isOnline) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const wait = {
        onProgress: (job: BackgroundJob) =>
          setProgress(job.status === "running" ? Math.round(job.progress) : null),
      };
      let res: ImportSourceResponse;
      if (mode === "url") {
        res = await client.importSource(
          selectedSubjectId,
          { url: urlValue.trim(), title: title.trim() || undefined },
          wait,
        );
      } else if (mode === "text") {
        res = await client.importSource(
          selectedSubjectId,
          { text: textValue.trim(), title: title.trim() || undefined },
          wait,
        );
      } else {
        if (!selectedFile) return;
        res = await client.importSource(
          selectedSubjectId,
          {
            file: {
              uri: selectedFile.uri,
              name: selectedFile.name,
              type: selectedFile.mimeType,
            },
            filename: selectedFile.name,
            title: title.trim() || undefined,
          },
          wait,
        );
      }

      setSuccessMsg(
        fmt(t.capture.importSuccess, {
          title: res.source.title,
          chunks: res.chunkCount,
          embedded: res.embeddedCount,
        }),
      );
      setTitle("");
      setUrlValue("");
      setTextValue("");
      setSelectedFile(null);
      if (incomingShare) clearIncomingShare();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  };

  const canSubmit =
    isOnline &&
    Boolean(selectedSubjectId) &&
    ((mode === "url" && urlValue.trim().length > 0) ||
      (mode === "text" && textValue.trim().length > 0) ||
      ((mode === "file" || mode === "photo") && selectedFile !== null));

  const modeButtons: Array<{ id: CaptureMode; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
    { id: "url", label: t.capture.modeUrl, icon: "link-outline" },
    { id: "text", label: t.capture.modeText, icon: "document-text-outline" },
    { id: "file", label: t.capture.modeFile, icon: "folder-open-outline" },
    { id: "photo", label: t.capture.modePhoto, icon: "camera-outline" },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.canvas }]}
      contentContainerStyle={styles.scroll}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.subtitle, { color: colors.mute }]}>{t.capture.subtitle}</Text>

      {!isOnline ? <Banner text={t.capture.offlineDisabled} tone="warning" /> : null}
      {incomingShare ? (
        <Banner
          text={t.capture.sharedBanner}
          tone="info"
          actionLabel={t.capture.clearShare}
          onAction={clearIncomingShare}
        />
      ) : null}
      {successMsg ? <Banner text={successMsg} tone="success" /> : null}
      {error ? <Banner text={error} tone="error" /> : null}

      {/* Target Subject Selector */}
      <Card style={styles.sectionCard}>
        <Text style={[styles.label, { color: colors.body }]}>{t.capture.targetSubject}</Text>
        {subjects.length === 0 ? (
          <Text style={[styles.emptyHint, { color: colors.mute }]}>
            {t.capture.noSubjectsWarning}
          </Text>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.subjectChips}
          >
            {subjects.map((sub) => {
              const active = sub.id === selectedSubjectId;
              return (
                <Pressable
                  key={sub.id}
                  onPress={() => setSelectedSubjectId(sub.id)}
                  style={[
                    styles.subjectChip,
                    {
                      backgroundColor: active ? colors.primary : colors.canvas,
                      borderColor: active ? colors.primary : colors.hairlineStrong,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? colors.onPrimary : colors.ink,
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    {sub.title}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </Card>

      {/* Capture Mode Tabs */}
      <View style={styles.modeGrid}>
        {modeButtons.map((m) => {
          const active = mode === m.id;
          return (
            <Pressable
              key={m.id}
              onPress={() => setMode(m.id)}
              style={[
                styles.modeCard,
                {
                  backgroundColor: active ? colors.primary : colors.canvasElevated,
                  borderColor: active ? colors.primary : colors.hairline,
                },
              ]}
            >
              <Ionicons
                name={m.icon}
                size={18}
                color={active ? colors.onPrimary : colors.ink}
              />
              <Text
                style={[
                  styles.modeLabel,
                  { color: active ? colors.onPrimary : colors.ink },
                ]}
              >
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Capture Input Card */}
      <Card style={styles.sectionCard}>
        <Text style={[styles.label, { color: colors.body }]}>{t.capture.titleOptional}</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder={t.capture.titlePlaceholder}
          placeholderTextColor={colors.faint}
          style={[
            styles.input,
            { color: colors.ink, backgroundColor: colors.canvas, borderColor: colors.hairlineStrong },
          ]}
        />

        {mode === "url" ? (
          <>
            <Text style={[styles.label, { color: colors.body, marginTop: SPACING.sm }]}>
              {t.capture.urlLabel}
            </Text>
            <TextInput
              value={urlValue}
              onChangeText={setUrlValue}
              placeholder={t.capture.urlPlaceholder}
              placeholderTextColor={colors.faint}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={[
                styles.input,
                {
                  color: colors.ink,
                  backgroundColor: colors.canvas,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />
          </>
        ) : null}

        {mode === "text" ? (
          <>
            <Text style={[styles.label, { color: colors.body, marginTop: SPACING.sm }]}>
              {t.capture.textLabel}
            </Text>
            <TextInput
              value={textValue}
              onChangeText={setTextValue}
              placeholder={t.capture.textPlaceholder}
              placeholderTextColor={colors.faint}
              multiline
              style={[
                styles.input,
                styles.textArea,
                {
                  color: colors.ink,
                  backgroundColor: colors.canvas,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />
          </>
        ) : null}

        {mode === "file" ? (
          <View style={{ marginTop: SPACING.sm, gap: SPACING.sm }}>
            <Button
              label={t.capture.pickFile}
              variant="secondary"
              onPress={() => void handlePickDocument()}
              icon={<Ionicons name="document-attach-outline" size={18} color={colors.ink} />}
            />
            {selectedFile ? (
              <Text style={[styles.fileCaption, { color: colors.success }]}>
                {fmt(t.capture.selectedFile, { name: selectedFile.name })}
              </Text>
            ) : null}
          </View>
        ) : null}

        {mode === "photo" ? (
          <View style={{ marginTop: SPACING.sm, gap: SPACING.sm }}>
            <View style={styles.photoBtnRow}>
              <Button
                label={t.capture.takePhoto}
                variant="secondary"
                onPress={() => void handlePickPhoto(true)}
                icon={<Ionicons name="camera-outline" size={18} color={colors.ink} />}
                style={styles.flex}
              />
              <Button
                label={t.capture.pickPhoto}
                variant="secondary"
                onPress={() => void handlePickPhoto(false)}
                icon={<Ionicons name="images-outline" size={18} color={colors.ink} />}
                style={styles.flex}
              />
            </View>
            {selectedFile ? (
              <Text style={[styles.fileCaption, { color: colors.success }]}>
                {fmt(t.capture.selectedFile, { name: selectedFile.name })}
              </Text>
            ) : null}
          </View>
        ) : null}

        <Button
          label={
            submitting
              ? progress !== null
                ? `${t.capture.importing} ${progress}%`
                : t.capture.importing
              : t.capture.importButton
          }
          onPress={() => void handleImport()}
          loading={submitting}
          disabled={!canSubmit}
          style={{ marginTop: SPACING.lg }}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    padding: SPACING.lg,
    gap: SPACING.md,
    paddingBottom: 40,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  sectionCard: {
    gap: SPACING.xs,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 4,
  },
  emptyHint: {
    fontSize: 13,
    lineHeight: 19,
  },
  subjectChips: {
    gap: SPACING.sm,
    paddingVertical: 4,
  },
  subjectChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  modeGrid: {
    flexDirection: "row",
    gap: SPACING.sm,
  },
  modeCard: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    gap: 4,
  },
  modeLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    fontSize: 15,
  },
  textArea: {
    minHeight: 140,
    textAlignVertical: "top",
  },
  photoBtnRow: {
    flexDirection: "row",
    gap: SPACING.sm,
  },
  fileCaption: {
    fontSize: 13,
    fontWeight: "600",
  },
});
