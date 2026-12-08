import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootPackage = JSON.parse(readFileSync(path.join(__dirname, "../../package.json"), "utf8")) as {
  version: string;
};
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  env: {
    EVALIA_APP_VERSION: rootPackage.version,
  },
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: ["@evalia/db", "@evalia/core", "@evalia/ai", "@evalia/parsers"],
  serverExternalPackages: ["pg", "unpdf", "@napi-rs/canvas", "undici"],
};

export default withNextIntl(nextConfig);
