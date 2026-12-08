const fs = require("node:fs");
const path = require("node:path");
const { withAndroidManifest, withDangerousMod } = require("@expo/config-plugins");

/**
 * Generates Android `res/xml/network_security_config.xml` enforcing HTTPS by default
 * for all public domains while permitting cleartext HTTP for local/LAN/Tailscale hosts
 * matching Evalia's multi-client network security policy.
 *
 * Extra private LAN IP literals (e.g. "192.168.1.50,10.0.0.12") can be injected at
 * build time via the `EVALIA_ANDROID_LAN_HOSTS` environment variable.
 */
function buildNetworkSecurityConfigXml(extraLanHosts = []) {
  const defaultLocalDomains = [
    { host: "localhost", includeSubdomains: true },
    { host: "127.0.0.1", includeSubdomains: false },
    { host: "10.0.2.2", includeSubdomains: false },
    { host: "10.0.3.2", includeSubdomains: false },
    { host: "local", includeSubdomains: true },
    { host: "lan", includeSubdomains: true },
    { host: "home.arpa", includeSubdomains: true },
    { host: "internal", includeSubdomains: true },
    { host: "ts.net", includeSubdomains: true },
  ];

  const seen = new Set(defaultLocalDomains.map((entry) => entry.host));
  const combined = [...defaultLocalDomains];

  for (const raw of extraLanHosts) {
    const host = String(raw ?? "").trim();
    if (!host || seen.has(host)) continue;
    seen.add(host);
    const isIp = /^[\d.:a-fA-F]+$/.test(host);
    combined.push({ host, includeSubdomains: !isIp });
  }

  const domainTags = combined
    .map(
      (entry) =>
        `    <domain includeSubdomains="${entry.includeSubdomains ? "true" : "false"}">${entry.host}</domain>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <!-- Public hosts MUST use HTTPS -->
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors>
      <certificates src="system" />
    </trust-anchors>
  </base-config>

  <!-- Localhost, emulator loopback, LAN mDNS/DNS suffixes, and Tailscale MagicDNS -->
  <domain-config cleartextTrafficPermitted="true">
${domainTags}
  </domain-config>

  <!-- Debug builds additionally trust user-installed CA certificates for local development -->
  <debug-overrides>
    <trust-anchors>
      <certificates src="system" />
      <certificates src="user" />
    </trust-anchors>
  </debug-overrides>
</network-security-config>
`;
}

const withNetworkSecurityConfig = (config) => {
  const extraHosts = (process.env.EVALIA_ANDROID_LAN_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);

  config = withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const xmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res",
        "xml",
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      const xmlPath = path.join(xmlDir, "network_security_config.xml");
      fs.writeFileSync(xmlPath, buildNetworkSecurityConfigXml(extraHosts), "utf8");
      return modConfig;
    },
  ]);

  config = withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults.manifest.application?.[0];
    if (app?.$) {
      app.$["android:networkSecurityConfig"] = "@xml/network_security_config";
      app.$["android:usesCleartextTraffic"] = "false";
    }
    return modConfig;
  });

  return config;
};

module.exports = withNetworkSecurityConfig;
module.exports.buildNetworkSecurityConfigXml = buildNetworkSecurityConfigXml;
