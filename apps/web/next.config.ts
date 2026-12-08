import path from "node:path";
import { fileURLToPath } from "node:url";
import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: ["@evalia/db", "@evalia/core", "@evalia/ai", "@evalia/parsers"],
  serverExternalPackages: ["pg", "unpdf", "canvas"],
};

export default withNextIntl(nextConfig);
