import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../src/auth/AuthContext.tsx";
import { Badge, Button, Card } from "../src/components/UiPrimitives.tsx";
import { useI18n } from "../src/i18n/I18nProvider.tsx";
import { useTheme } from "../src/theme/ThemeProvider.tsx";
import { RADIUS, SPACING } from "../src/theme/tokens.ts";

export default function InstancesModalScreen() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { instances, activeInstance, switchInstance, removeInstance } = useAuth();

  const handleSelect = async (id: string) => {
    const ok = await switchInstance(id);
    if (ok) {
      router.replace("/(tabs)");
    } else {
      router.replace("/connect");
    }
  };

  const handleRemove = (id: string, name: string) => {
    Alert.alert(name, t.connect.removeInstanceConfirm, [
      { text: t.common.cancel, style: "cancel" },
      {
        text: t.common.delete,
        style: "destructive",
        onPress: () => {
          void removeInstance(id);
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.canvas }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.actionsRow}>
        <Button
          label={t.connect.addInstance}
          onPress={() => router.push("/connect")}
          icon={<Ionicons name="add" size={18} color={colors.onPrimary} />}
          style={styles.flex}
        />
        <Button
          label={t.connect.scanQrButton}
          variant="secondary"
          onPress={() => router.push("/scan-pair")}
          icon={<Ionicons name="qr-code-outline" size={18} color={colors.ink} />}
          style={styles.flex}
        />
      </View>

      {instances.map((item) => {
        const isActive = activeInstance?.id === item.id;
        return (
          <Card key={item.id} style={styles.instanceCard}>
            <Pressable onPress={() => void handleSelect(item.id)} style={styles.rowTop}>
              <View style={styles.flex}>
                <View style={styles.titleLine}>
                  <Text style={[styles.name, { color: colors.ink }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {isActive ? (
                    <Badge
                      label={t.connect.activeBadge}
                      color={colors.linkDeep}
                      backgroundColor={colors.linkSoft}
                    />
                  ) : null}
                </View>
                <Text style={[styles.url, { color: colors.mute }]} numberOfLines={1}>
                  {item.serverUrl}
                </Text>
                <View style={styles.metaRow}>
                  <Badge
                    label={item.insecureLan ? t.connect.lanHttpBadge : t.connect.httpsBadge}
                    color={item.insecureLan ? colors.warningDeep : colors.success}
                    backgroundColor={item.insecureLan ? colors.warningSoft : colors.successSoft}
                  />
                  {item.version ? (
                    <Badge label={`v${item.version}`} />
                  ) : null}
                </View>
              </View>
              <Pressable
                onPress={() => handleRemove(item.id, item.name)}
                hitSlop={10}
                style={styles.deleteBtn}
              >
                <Ionicons name="trash-outline" size={18} color={colors.error} />
              </Pressable>
            </Pressable>
          </Card>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  actionsRow: {
    flexDirection: "row",
    gap: SPACING.sm,
  },
  flex: { flex: 1 },
  instanceCard: {
    padding: SPACING.md,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  name: {
    fontSize: 16,
    fontWeight: "600",
    flexShrink: 1,
  },
  url: {
    fontSize: 13,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: "row",
    gap: 6,
    marginTop: SPACING.sm,
  },
  deleteBtn: {
    padding: 8,
    borderRadius: RADIUS.sm,
  },
});
