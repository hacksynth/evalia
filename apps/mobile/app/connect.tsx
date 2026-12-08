import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type ServerProbeResult, useAuth } from "../src/auth/AuthContext.tsx";
import { Badge, Banner, Button, Card } from "../src/components/UiPrimitives.tsx";
import { useI18n } from "../src/i18n/I18nProvider.tsx";
import { useTheme } from "../src/theme/ThemeProvider.tsx";
import { RADIUS, SPACING } from "../src/theme/tokens.ts";

type AuthTab = "email" | "pairing" | "oauth";

export default function ConnectScreen() {
  const { colors } = useTheme();
  const { t, fmt } = useI18n();
  const router = useRouter();
  const {
    instances,
    probeServer,
    connectLocalSingleUser,
    signInWithEmail,
    signUpWithEmail,
    signInWithOAuth,
    redeemPairingCode,
    switchInstance,
  } = useAuth();

  const [serverUrl, setServerUrl] = useState("");
  const [instanceName, setInstanceName] = useState("");
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<ServerProbeResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [authTab, setAuthTab] = useState<AuthTab>("email");
  const [isSignUp, setIsSignUp] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleProbe = async () => {
    setError(null);
    setProbing(true);
    try {
      const result = await probeServer(serverUrl);
      setProbe(result);
      if (!instanceName.trim()) {
        setInstanceName(result.hostname);
      }
      if (result.bootstrap.pairingEnabled && result.bootstrap.authMode !== "local_single_user") {
        setAuthTab("email");
      }
    } catch (err) {
      setProbe(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  };

  const handleLocalConnect = async () => {
    if (!probe) return;
    setError(null);
    setSubmitting(true);
    try {
      await connectLocalSingleUser(probe, instanceName);
      router.replace("/(tabs)");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailAuth = async () => {
    if (!probe) return;
    setError(null);
    setSubmitting(true);
    try {
      if (isSignUp) {
        await signUpWithEmail(probe, {
          name: name.trim(),
          email: email.trim(),
          password,
          customName: instanceName,
        });
      } else {
        await signInWithEmail(probe, {
          email: email.trim(),
          password,
          customName: instanceName,
        });
      }
      router.replace("/(tabs)");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePairingSubmit = async () => {
    if (!probe) return;
    setError(null);
    setSubmitting(true);
    try {
      await redeemPairingCode(probe, pairingCode, instanceName);
      router.replace("/(tabs)");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOAuth = async (providerId: string) => {
    if (!probe) return;
    setError(null);
    setSubmitting(true);
    try {
      await signInWithOAuth(probe, providerId, instanceName);
      router.replace("/(tabs)");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickSwitch = async (id: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const ok = await switchInstance(id);
      if (ok) {
        router.replace("/(tabs)");
      } else {
        const target = instances.find((i) => i.id === id);
        if (target) {
          setServerUrl(target.serverUrl);
          setInstanceName(target.name);
          const result = await probeServer(target.serverUrl);
          setProbe(result);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const oauthButtons = probe
    ? [
        ...probe.bootstrap.oauthProviders.map((p) => ({
          id: p,
          label: p === "github" ? "GitHub" : p === "google" ? "Google" : p,
        })),
        ...probe.bootstrap.ssoProviders.map((s) => ({
          id: s.providerId,
          label: s.name,
        })),
      ]
    : [];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          {/* Brand Header */}
          <View style={styles.hero}>
            <View style={[styles.logoMark, { backgroundColor: colors.primary }]}>
              <Ionicons name="sparkles" size={24} color={colors.onPrimary} />
            </View>
            <Text style={[styles.title, { color: colors.ink }]}>{t.connect.title}</Text>
            <Text style={[styles.subtitle, { color: colors.mute }]}>{t.connect.subtitle}</Text>
          </View>

          {/* One-Tap QR Pairing CTA */}
          <Button
            label={t.connect.scanQrButton}
            onPress={() => router.push("/scan-pair")}
            icon={<Ionicons name="qr-code-outline" size={18} color={colors.onPrimary} />}
            style={styles.qrButton}
          />

          {/* Saved Instances Quick Reconnect */}
          {instances.length > 0 && !probe ? (
            <Card style={styles.sectionCard}>
              <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                {t.connect.savedInstances}
              </Text>
              <View style={styles.instanceList}>
                {instances.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => void handleQuickSwitch(item.id)}
                    style={({ pressed }) => [
                      styles.instanceRow,
                      {
                        borderColor: colors.hairline,
                        backgroundColor: pressed ? colors.hairlineSoft : colors.canvas,
                      },
                    ]}
                  >
                    <View style={styles.flex}>
                      <Text style={[styles.instanceName, { color: colors.ink }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={[styles.instanceUrl, { color: colors.mute }]} numberOfLines={1}>
                        {item.serverUrl}
                      </Text>
                    </View>
                    <Badge
                      label={item.insecureLan ? t.connect.lanHttpBadge : t.connect.httpsBadge}
                      color={item.insecureLan ? colors.warningDeep : colors.success}
                      backgroundColor={item.insecureLan ? colors.warningSoft : colors.successSoft}
                    />
                  </Pressable>
                ))}
              </View>
            </Card>
          ) : null}

          {/* Manual Server URL Connection */}
          <Card style={styles.sectionCard}>
            <Text style={[styles.label, { color: colors.body }]}>{t.connect.serverUrlLabel}</Text>
            <TextInput
              value={serverUrl}
              onChangeText={(val) => {
                setServerUrl(val);
                if (probe) setProbe(null);
              }}
              placeholder={t.connect.serverUrlPlaceholder}
              placeholderTextColor={colors.faint}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              onSubmitEditing={() => void handleProbe()}
              style={[
                styles.input,
                {
                  color: colors.ink,
                  backgroundColor: colors.canvas,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />

            <Text style={[styles.label, { color: colors.body, marginTop: SPACING.md }]}>
              {t.connect.instanceNameLabel}
            </Text>
            <TextInput
              value={instanceName}
              onChangeText={setInstanceName}
              placeholder={t.connect.instanceNamePlaceholder}
              placeholderTextColor={colors.faint}
              style={[
                styles.input,
                {
                  color: colors.ink,
                  backgroundColor: colors.canvas,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />

            <Button
              label={probing ? t.connect.probing : t.connect.probeButton}
              variant={probe ? "secondary" : "primary"}
              onPress={() => void handleProbe()}
              loading={probing}
              disabled={!serverUrl.trim()}
              style={{ marginTop: SPACING.md }}
            />
          </Card>

          {error ? <Banner text={error} tone="error" /> : null}

          {/* Auth Panel once server is probed */}
          {probe ? (
            <Card style={styles.sectionCard}>
              <View style={styles.probeHeader}>
                <View style={styles.flex}>
                  <Text style={[styles.probeTitle, { color: colors.ink }]}>
                    {fmt(t.connect.serverDetected, { version: probe.bootstrap.version })}
                  </Text>
                  <Text style={[styles.instanceUrl, { color: colors.mute }]} numberOfLines={1}>
                    {probe.normalizedUrl}
                  </Text>
                </View>
                <Badge
                  label={probe.insecureLan ? t.connect.lanHttpBadge : t.connect.httpsBadge}
                  color={probe.insecureLan ? colors.warningDeep : colors.success}
                  backgroundColor={probe.insecureLan ? colors.warningSoft : colors.successSoft}
                />
              </View>

              {probe.insecureLan ? (
                <View style={{ marginTop: SPACING.md }}>
                  <Banner text={t.common.insecureLanWarning} tone="warning" />
                </View>
              ) : null}

              {probe.bootstrap.authMode === "local_single_user" ? (
                <View style={{ marginTop: SPACING.lg, gap: SPACING.md }}>
                  <Text style={[styles.hintText, { color: colors.body }]}>
                    {t.connect.localSingleUserHint}
                  </Text>
                  <Button
                    label={t.connect.continueLocal}
                    onPress={() => void handleLocalConnect()}
                    loading={submitting}
                  />
                </View>
              ) : (
                <View style={{ marginTop: SPACING.lg }}>
                  {/* Auth Method Segmented Bar */}
                  <View
                    style={[
                      styles.segmentBar,
                      { backgroundColor: colors.hairlineSoft, borderColor: colors.hairline },
                    ]}
                  >
                    {(
                      [
                        { id: "email", label: t.connect.tabEmail },
                        { id: "pairing", label: t.connect.tabPairing },
                        { id: "oauth", label: t.connect.tabOAuth },
                      ] as const
                    ).map((tab) => {
                      const active = authTab === tab.id;
                      return (
                        <Pressable
                          key={tab.id}
                          onPress={() => {
                            setAuthTab(tab.id);
                            setError(null);
                          }}
                          style={[
                            styles.segmentItem,
                            active && { backgroundColor: colors.canvasElevated },
                          ]}
                        >
                          <Text
                            style={[
                              styles.segmentText,
                              { color: active ? colors.ink : colors.mute },
                            ]}
                          >
                            {tab.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {authTab === "email" ? (
                    <View style={styles.formStack}>
                      {isSignUp ? (
                        <>
                          <Text style={[styles.label, { color: colors.body }]}>
                            {t.connect.nameLabel}
                          </Text>
                          <TextInput
                            value={name}
                            onChangeText={setName}
                            placeholder={t.connect.nameLabel}
                            placeholderTextColor={colors.faint}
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

                      <Text style={[styles.label, { color: colors.body }]}>
                        {t.connect.emailLabel}
                      </Text>
                      <TextInput
                        value={email}
                        onChangeText={setEmail}
                        placeholder="you@example.com"
                        placeholderTextColor={colors.faint}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        style={[
                          styles.input,
                          {
                            color: colors.ink,
                            backgroundColor: colors.canvas,
                            borderColor: colors.hairlineStrong,
                          },
                        ]}
                      />

                      <Text style={[styles.label, { color: colors.body }]}>
                        {t.connect.passwordLabel}
                      </Text>
                      <TextInput
                        value={password}
                        onChangeText={setPassword}
                        placeholder="••••••••"
                        placeholderTextColor={colors.faint}
                        secureTextEntry
                        style={[
                          styles.input,
                          {
                            color: colors.ink,
                            backgroundColor: colors.canvas,
                            borderColor: colors.hairlineStrong,
                          },
                        ]}
                      />

                      <Button
                        label={isSignUp ? t.connect.signUp : t.connect.signIn}
                        onPress={() => void handleEmailAuth()}
                        loading={submitting}
                        disabled={!email.trim() || !password || (isSignUp && !name.trim())}
                        style={{ marginTop: SPACING.sm }}
                      />

                      {probe.bootstrap.signupAllowed ? (
                        <Pressable
                          onPress={() => setIsSignUp((prev) => !prev)}
                          style={styles.switchLink}
                        >
                          <Text style={{ color: colors.link, fontSize: 13, fontWeight: "500" }}>
                            {isSignUp ? t.connect.switchToSignIn : t.connect.switchToSignUp}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}

                  {authTab === "pairing" ? (
                    <View style={styles.formStack}>
                      <Text style={[styles.hintText, { color: colors.mute }]}>
                        {t.connect.pairingHint}
                      </Text>
                      <Text style={[styles.label, { color: colors.body }]}>
                        {t.connect.pairingCodeLabel}
                      </Text>
                      <TextInput
                        value={pairingCode}
                        onChangeText={setPairingCode}
                        placeholder={t.connect.pairingCodePlaceholder}
                        placeholderTextColor={colors.faint}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        style={[
                          styles.input,
                          styles.codeInput,
                          {
                            color: colors.ink,
                            backgroundColor: colors.canvas,
                            borderColor: colors.hairlineStrong,
                          },
                        ]}
                      />
                      <Button
                        label={t.connect.redeemPairing}
                        onPress={() => void handlePairingSubmit()}
                        loading={submitting}
                        disabled={pairingCode.replace(/[\s-]+/g, "").length < 4}
                      />
                    </View>
                  ) : null}

                  {authTab === "oauth" ? (
                    <View style={styles.formStack}>
                      {oauthButtons.length === 0 ? (
                        <Text style={[styles.hintText, { color: colors.mute }]}>
                          {t.connect.noOAuthProviders}
                        </Text>
                      ) : (
                        oauthButtons.map((provider) => (
                          <Button
                            key={provider.id}
                            label={fmt(t.connect.continueWith, { provider: provider.label })}
                            variant="secondary"
                            onPress={() => void handleOAuth(provider.id)}
                            loading={submitting}
                            icon={
                              <Ionicons name="shield-checkmark-outline" size={18} color={colors.ink} />
                            }
                          />
                        ))
                      )}
                    </View>
                  ) : null}
                </View>
              )}
            </Card>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    padding: SPACING.xl,
    paddingBottom: 48,
    gap: SPACING.lg,
  },
  hero: {
    alignItems: "center",
    paddingTop: SPACING.md,
    gap: SPACING.sm,
  },
  logoMark: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    maxWidth: 320,
  },
  qrButton: {
    height: 48,
  },
  sectionCard: {
    gap: SPACING.xs,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "600",
    marginBottom: SPACING.sm,
  },
  instanceList: {
    gap: SPACING.sm,
  },
  instanceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  instanceName: {
    fontSize: 15,
    fontWeight: "600",
  },
  instanceUrl: {
    fontSize: 12,
    marginTop: 2,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 4,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.md,
    fontSize: 15,
  },
  codeInput: {
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: 3,
    textAlign: "center",
  },
  probeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  probeTitle: {
    fontSize: 16,
    fontWeight: "700",
  },
  hintText: {
    fontSize: 13,
    lineHeight: 19,
  },
  segmentBar: {
    flexDirection: "row",
    padding: 3,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADIUS.sm - 2,
    alignItems: "center",
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "600",
  },
  formStack: {
    marginTop: SPACING.lg,
    gap: SPACING.sm,
  },
  switchLink: {
    alignItems: "center",
    paddingVertical: SPACING.sm,
  },
});
