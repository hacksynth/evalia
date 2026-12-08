import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { StyleSheet } from "react-native";
import { useAuth } from "../../src/auth/AuthContext.tsx";
import { InstanceHeaderPill } from "../../src/components/InstanceHeaderPill.tsx";
import { useI18n } from "../../src/i18n/I18nProvider.tsx";
import { useTheme } from "../../src/theme/ThemeProvider.tsx";

export default function TabsLayout() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { pendingReviewCount, incomingShare } = useAuth();

  return (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.canvasElevated,
        },
        headerTintColor: colors.ink,
        headerShadowVisible: false,
        headerRight: () => <InstanceHeaderPill />,
        headerRightContainerStyle: { paddingRight: 14 },
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.hairline,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.mute,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t.tabs.subjects,
          headerTitle: t.subjects.title,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "book" : "book-outline"} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="practice"
        options={{
          title: t.tabs.practice,
          headerTitle: t.practice.title,
          tabBarBadge: pendingReviewCount > 0 ? pendingReviewCount : undefined,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "flash" : "flash-outline"} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="capture"
        options={{
          title: t.tabs.capture,
          headerTitle: t.capture.title,
          tabBarBadge: incomingShare ? "1" : undefined,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? "add-circle" : "add-circle-outline"}
              size={size}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t.tabs.settings,
          headerTitle: t.settings.title,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? "stats-chart" : "stats-chart-outline"}
              size={size}
              color={color}
            />
          ),
        }}
      />
    </Tabs>
  );
}
