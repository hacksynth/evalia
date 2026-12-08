import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../auth/AuthContext.tsx";
import { useTheme } from "../theme/ThemeProvider.tsx";
import { RADIUS } from "../theme/tokens.ts";

/**
 * Compact header pill displaying the active Evalia server, connection status
 * (online / offline / LAN HTTP), and tapping opens the multi-instance switcher.
 */
export function InstanceHeaderPill() {
  const { activeInstance, isOnline, pendingReviewCount } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();

  if (!activeInstance) return null;

  const dotColor = !isOnline
    ? colors.warning
    : activeInstance.insecureLan
      ? colors.warning
      : colors.success;

  return (
    <Pressable
      onPress={() => router.push("/instances")}
      style={({ pressed }) => [
        styles.pill,
        {
          backgroundColor: colors.canvasElevated,
          borderColor: colors.hairline,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: dotColor }]} />
      <Text style={[styles.label, { color: colors.ink }]} numberOfLines={1}>
        {activeInstance.name}
      </Text>
      {pendingReviewCount > 0 ? (
        <View style={[styles.syncBadge, { backgroundColor: colors.warningSoft }]}>
          <Text style={[styles.syncBadgeText, { color: colors.warningDeep }]}>
            {pendingReviewCount}
          </Text>
        </View>
      ) : null}
      <Ionicons name="chevron-down" size={14} color={colors.mute} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    maxWidth: 190,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
  },
  syncBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: RADIUS.full,
  },
  syncBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
});
