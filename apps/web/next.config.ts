import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@evalia/db", "@evalia/core", "@evalia/ai", "@evalia/parsers"],
  serverExternalPackages: ["pg", "unpdf", "canvas"],
};

export default withNextIntl(nextConfig);
