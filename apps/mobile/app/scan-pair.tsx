import { Ionicons } from "@expo/vector-icons";
import { type BarcodeScanningResult, CameraView, useCameraPermissions } from "expo-camera";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../src/auth/AuthContext.tsx";
import { Banner, Button } from "../src/components/UiPrimitives.tsx";
import { useI18n } from "../src/i18n/I18nProvider.tsx";
import { useTheme } from "../src/theme/ThemeProvider.tsx";
import { RADIUS, SPACING } from "../src/theme/tokens.ts";

export default function ScanPairScreen() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { handlePairingUri } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();

  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  const onBarcodeScanned = async (result: BarcodeScanningResult) => {
    if (lockRef.current || pairing) return;
    const raw = result.data?.trim();
    if (!raw) return;

    if (!raw.startsWith("evalia://pair")) {
      setError(t.scanner.invalidQr);
      return;
    }

    lockRef.current = true;
    setPairing(true);
    setError(null);
    try {
      await handlePairingUri(raw);
      router.replace("/(tabs)");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      lockRef.current = false;
    } finally {
      setPairing(false);
    }
  };

  if (!permission) {
    return (
      <View style={[styles.center, { backgroundColor: colors.canvas }]}>
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: colors.canvas, padding: SPACING.xxl }]}>
        <Ionicons name="camera-outline" size={44} color={colors.mute} />
        <Text style={[styles.permTitle, { color: colors.ink }]}>{t.scanner.permissionTitle}</Text>
        <Text style={[styles.permBody, { color: colors.mute }]}>{t.scanner.permissionBody}</Text>
        <Button
          label={t.scanner.grantPermission}
          onPress={() => void requestPermission()}
          style={{ marginTop: SPACING.lg, minWidth: 200 }}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: "#000" }]}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={pairing ? undefined : onBarcodeScanned}
      />

      <View style={styles.overlay}>
        <View style={styles.frame} />
        <View style={[styles.hintBox, { backgroundColor: "rgba(10, 10, 10, 0.78)" }]}>
          {pairing ? (
            <View style={styles.pairingRow}>
              <ActivityIndicator size="small" color="#ffffff" />
              <Text style={styles.hintText}>{t.scanner.pairing}</Text>
            </View>
          ) : (
            <Text style={styles.hintText}>{t.scanner.hint}</Text>
          )}
        </View>
        {error ? (
          <View style={styles.errorWrap}>
            <Banner text={error} tone="error" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
  },
  permTitle: {
    fontSize: 18,
    fontWeight: "700",
    marginTop: SPACING.sm,
  },
  permBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  overlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: SPACING.xl,
  },
  frame: {
    width: 240,
    height: 240,
    borderRadius: 20,
    borderWidth: 2.5,
    borderColor: "#ffffff",
    backgroundColor: "transparent",
  },
  hintBox: {
    marginTop: SPACING.xxl,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
    maxWidth: 320,
  },
  pairingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  hintText: {
    color: "#ffffff",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  errorWrap: {
    marginTop: SPACING.lg,
    width: "100%",
    maxWidth: 320,
  },
});
