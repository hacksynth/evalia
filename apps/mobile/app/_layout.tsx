import * as Notifications from "expo-notifications";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "../src/auth/AuthContext.tsx";
import type { StoredAppPreferences } from "../src/auth/instance-store.ts";
import { I18nProvider, useI18n } from "../src/i18n/I18nProvider.tsx";
import type { LocalePreference } from "../src/i18n/translations.ts";
import { ThemeProvider, useTheme } from "../src/theme/ThemeProvider.tsx";
import type { ThemeMode } from "../src/theme/tokens.ts";

void SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { ready, isAuthenticated, incomingShare } = useAuth();
  const { colors, isDark } = useTheme();
  const { t } = useI18n();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync();
    }
  }, [ready]);

  // Auth navigation guard
  useEffect(() => {
    if (!ready) return;
    const topSegment = segments[0];
    const isAuthRoute =
      topSegment === "connect" || topSegment === "scan-pair" || topSegment === "instances";

    if (!isAuthenticated && !isAuthRoute) {
      router.replace("/connect");
    } else if (isAuthenticated && topSegment === "connect") {
      router.replace("/(tabs)");
    }
  }, [ready, isAuthenticated, segments, router]);

  // Automatically jump to Capture tab when receiving a Share Sheet payload
  useEffect(() => {
    if (!ready || !isAuthenticated || !incomingShare) return;
    router.push("/(tabs)/capture");
  }, [ready, isAuthenticated, incomingShare, router]);

  // Navigate to Practice tab when user taps a local FSRS reminder notification
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const route = response.notification.request.content.data?.route;
      if (isAuthenticated && typeof route === "string" && route.startsWith("/")) {
        router.push("/(tabs)/practice");
      }
    });
    return () => sub.remove();
  }, [isAuthenticated, router]);

  if (!ready) {
    return (
      <View style={[styles.splash, { backgroundColor: colors.canvas }]}>
        <StatusBar style={isDark ? "light" : "dark"} />
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.canvasElevated },
          headerTintColor: colors.ink,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.canvas },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="connect"
          options={{
            title: t.connect.title,
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="scan-pair"
          options={{
            title: t.scanner.title,
            presentation: "modal",
          }}
        />
        <Stack.Screen
          name="instances"
          options={{
            title: t.connect.savedInstances,
            presentation: "modal",
          }}
        />
        <Stack.Screen
          name="subject/[id]"
          options={{
            title: t.subjectDetail.knowledgeTree,
          }}
        />
        <Stack.Screen
          name="node/[id]"
          options={{
            title: t.lesson.title,
          }}
        />
        <Stack.Screen
          name="tutor/[nodeId]"
          options={{
            title: t.tutor.title,
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  const [localePref, setLocalePref] = useState<LocalePreference>("auto");

  const handlePrefsLoaded = useCallback((prefs: StoredAppPreferences) => {
    setThemeMode(prefs.themeMode);
    setLocalePref(prefs.localePreference);
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider
          key={`theme-${themeMode}`}
          initialMode={themeMode}
          onModeChange={setThemeMode}
        >
          <I18nProvider
            key={`locale-${localePref}`}
            initialPreference={localePref}
            onPreferenceChange={setLocalePref}
          >
            <AuthProvider onPreferencesLoaded={handlePrefsLoaded}>
              <RootNavigator />
            </AuthProvider>
          </I18nProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
