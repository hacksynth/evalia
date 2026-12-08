import * as WebBrowser from "expo-web-browser";
import { useMemo, useState } from "react";
import { StyleSheet, Text, type TextStyle, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { KATEX_OFFLINE_CSS } from "../lib/katex-assets.generated.ts";
import {
  buildOfflineRichHtmlDocument,
  hasRichOrMathContent,
} from "../lib/markdown-katex.ts";
import { useTheme } from "../theme/ThemeProvider.tsx";

interface OfflineMarkdownViewProps {
  markdown: string;
  /**
   * When true, falls back to native `Text` if the string contains no LaTeX math
   * or structured Markdown — preserving 60fps swipe smoothness on plain flashcards.
   */
  preferNativeForPlainText?: boolean;
  compact?: boolean;
  fontSize?: number;
  minHeight?: number;
  plainTextStyle?: TextStyle;
}

export function OfflineMarkdownView({
  markdown,
  preferNativeForPlainText = false,
  compact = false,
  fontSize,
  minHeight = 40,
  plainTextStyle,
}: OfflineMarkdownViewProps) {
  const { isDark, colors } = useTheme();
  const [contentHeight, setContentHeight] = useState(minHeight);

  const shouldUseNative = preferNativeForPlainText && !hasRichOrMathContent(markdown);

  const html = useMemo(() => {
    if (shouldUseNative) return "";
    return buildOfflineRichHtmlDocument({
      markdown,
      isDark,
      katexCss: KATEX_OFFLINE_CSS,
      compact,
      fontSize,
    });
  }, [markdown, isDark, compact, fontSize, shouldUseNative]);

  if (shouldUseNative) {
    return (
      <Text style={[styles.plainText, { color: colors.ink }, plainTextStyle]}>
        {markdown}
      </Text>
    );
  }

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data) as { type?: string; height?: number };
      if (data.type === "height" && typeof data.height === "number" && data.height > 0) {
        setContentHeight(Math.max(minHeight, data.height + 6));
      }
    } catch {
      // Ignore malformed messages
    }
  };

  return (
    <View style={[styles.webWrap, { height: contentHeight }]}>
      <WebView
        originWhitelist={["*"]}
        source={{ html }}
        style={styles.webView}
        scrollEnabled={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        javaScriptEnabled
        onMessage={handleMessage}
        onShouldStartLoadWithRequest={(req) => {
          if (req.url === "about:blank" || req.url.startsWith("data:")) {
            return true;
          }
          if (req.url.startsWith("http://") || req.url.startsWith("https://")) {
            void WebBrowser.openBrowserAsync(req.url);
            return false;
          }
          return false;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  webWrap: {
    width: "100%",
    overflow: "hidden",
  },
  webView: {
    flex: 1,
    backgroundColor: "transparent",
  },
  plainText: {
    fontSize: 16,
    lineHeight: 24,
  },
});
