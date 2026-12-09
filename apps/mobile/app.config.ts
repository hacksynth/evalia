import type { ConfigContext, ExpoConfig } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Evalia",
  slug: "evalia",
  version: "0.5.0",
  orientation: "portrait",
  scheme: "evalia",
  userInterfaceStyle: "automatic",
  newArchEnabled: true,
  icon: "./assets/icon.png",
  splash: {
    image: "./assets/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#fafafa",
    dark: {
      image: "./assets/splash-icon.png",
      resizeMode: "contain",
      backgroundColor: "#0a0a0a",
    },
  },
  ios: {
    bundleIdentifier: "app.evalia.mobile",
    supportsTablet: true,
    infoPlist: {
      NSAllowsLocalNetworking: true,
      NSCameraUsageDescription:
        "Evalia uses the camera to scan pairing QR codes and photograph study notes.",
      NSPhotoLibraryUsageDescription:
        "Evalia accesses your photo library so you can import study notes and diagrams.",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: "app.evalia.mobile",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      monochromeImage: "./assets/adaptive-icon-monochrome.png",
      backgroundColor: "#171717",
    },
    permissions: [
      "android.permission.CAMERA",
      "android.permission.POST_NOTIFICATIONS",
      "android.permission.RECEIVE_BOOT_COMPLETED",
    ],
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: false,
        data: [
          { scheme: "evalia", host: "auth" },
          { scheme: "evalia", host: "pair" },
          { scheme: "evalia", host: "open" },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-sqlite",
    [
      "expo-camera",
      {
        cameraPermission:
          "Allow Evalia to use the camera to scan pairing QR codes and study notes.",
      },
    ],
    [
      "expo-notifications",
      {
        icon: "./assets/icon.png",
        color: "#171717",
      },
    ],
    [
      "expo-share-intent",
      {
        iosActivationRules: {
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsWebPageWithMaxCount: 1,
          NSExtensionActivationSupportsText: true,
          NSExtensionActivationSupportsImageWithMaxCount: 1,
          NSExtensionActivationSupportsFileWithMaxCount: 1,
        },
        androidIntentFilters: ["text/*", "image/*", "application/pdf"],
      },
    ],
    "./plugins/withNetworkSecurityConfig.cjs",
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    router: {},
    eas: {
      projectId: process.env.EAS_PROJECT_ID ?? "00000000-0000-0000-0000-000000000000",
    },
  },
});
