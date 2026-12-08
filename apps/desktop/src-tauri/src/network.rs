use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::net::{Ipv4Addr, Ipv6Addr};
use url::Url;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedInstanceUrl {
    pub normalized_url: String,
    pub origin: String,
    pub hostname: String,
    pub insecure_lan: bool,
}

fn is_private_or_lan_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    // 127.0.0.0/8 loopback
    if a == 127 {
        return true;
    }
    // 10.0.0.0/8 RFC1918
    if a == 10 {
        return true;
    }
    // 172.16.0.0/12 RFC1918
    if a == 172 && (16..=31).contains(&b) {
        return true;
    }
    // 192.168.0.0/16 RFC1918
    if a == 192 && b == 168 {
        return true;
    }
    // 100.64.0.0/10 Tailscale / CGNAT
    if a == 100 && (64..=127).contains(&b) {
        return true;
    }
    // 169.254.0.0/16 link-local
    if a == 169 && b == 254 {
        return true;
    }
    false
}

fn is_local_or_lan_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() {
        return true;
    }
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_private_or_lan_ipv4(v4);
    }
    let first = ip.segments()[0];
    // Unique local fc00::/7 or link-local fe80::/10
    (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80
}

pub fn is_local_or_lan_host(raw_host: &str) -> bool {
    let host = raw_host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if host.is_empty() {
        return false;
    }
    if host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".lan")
        || host.ends_with(".ts.net")
        || host.ends_with(".home.arpa")
        || host.ends_with(".internal")
    {
        return true;
    }
    if let Ok(v4) = host.parse::<Ipv4Addr>() {
        return is_private_or_lan_ipv4(v4);
    }
    if let Ok(v6) = host.parse::<Ipv6Addr>() {
        return is_local_or_lan_ipv6(v6);
    }
    false
}

/// Validates and normalizes an Evalia server URL according to the multi-client security policy:
/// - Public servers MUST use HTTPS.
/// - Localhost, RFC1918 private LAN, Tailscale CGNAT (100.64.0.0/10), and LAN domains may use HTTP.
pub fn validate_instance_url(raw_input: &str) -> Result<ValidatedInstanceUrl, String> {
    let trimmed = raw_input.trim();
    if trimmed.is_empty() {
        return Err("Server URL cannot be empty.".to_string());
    }

    let parsed = Url::parse(trimmed).map_err(|_| "Invalid server URL format.".to_string())?;
    let scheme = parsed.scheme();
    if scheme != "https" && scheme != "http" {
        return Err("Only HTTPS (or local/LAN HTTP) server URLs are supported.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Embedded credentials in server URLs are not allowed.".to_string());
    }

    let hostname = parsed
        .host_str()
        .ok_or_else(|| "Server URL is missing a hostname.".to_string())?
        .to_string();

    let origin = parsed.origin().ascii_serialization();
    let clean_path = parsed.path().trim_end_matches('/');
    let normalized_url = format!("{origin}{clean_path}");

    if scheme == "https" {
        return Ok(ValidatedInstanceUrl {
            normalized_url,
            origin,
            hostname,
            insecure_lan: false,
        });
    }

    if is_local_or_lan_host(&hostname) {
        return Ok(ValidatedInstanceUrl {
            normalized_url,
            origin,
            hostname,
            insecure_lan: true,
        });
    }

    Err(
        "Public Evalia servers must use HTTPS. Plain HTTP is only allowed for localhost, RFC1918 LAN, or Tailscale addresses."
            .to_string(),
    )
}

#[derive(Debug, Clone)]
pub struct PkcePair {
    pub state: String,
    pub code_verifier: String,
    pub code_challenge: String,
}

pub fn create_pkce_pair() -> PkcePair {
    let mut verifier_bytes = [0u8; 48];
    let mut state_bytes = [0u8; 24];
    let mut rng = rand::thread_rng();
    rng.fill_bytes(&mut verifier_bytes);
    rng.fill_bytes(&mut state_bytes);

    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let state = URL_SAFE_NO_PAD.encode(state_bytes);
    let code_challenge = compute_pkce_s256(&code_verifier);

    PkcePair {
        state,
        code_verifier,
        code_challenge,
    }
}

pub fn compute_pkce_s256(code_verifier: &str) -> String {
    let digest = Sha256::digest(code_verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

pub fn build_oauth_start_url(
    server_url: &str,
    provider: &str,
    state: &str,
    code_challenge: &str,
) -> Result<String, String> {
    let clean = server_url.trim().trim_end_matches('/');
    let mut url = Url::parse(&format!("{clean}/api/client/auth/start"))
        .map_err(|_| "Invalid server URL for OAuth start.".to_string())?;
    url.query_pairs_mut()
        .append_pair("provider", provider)
        .append_pair("state", state)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("redirect_uri", "evalia://auth/callback");
    Ok(url.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_https_on_public_hosts_and_allows_lan_http() {
        let https = validate_instance_url("https://evalia.example.com/").unwrap();
        assert_eq!(https.normalized_url, "https://evalia.example.com");
        assert!(!https.insecure_lan);

        let local = validate_instance_url("http://localhost:3000/").unwrap();
        assert_eq!(local.normalized_url, "http://localhost:3000");
        assert!(local.insecure_lan);

        let lan = validate_instance_url("http://192.168.1.42:3000").unwrap();
        assert!(lan.insecure_lan);

        let tailscale = validate_instance_url("http://100.80.12.5:3000").unwrap();
        assert!(tailscale.insecure_lan);

        let ts_dns = validate_instance_url("http://study.tailnet.ts.net:3000").unwrap();
        assert!(ts_dns.insecure_lan);

        assert!(validate_instance_url("http://evalia.example.com").is_err());
        assert!(validate_instance_url("http://100.128.0.1:3000").is_err());
        assert!(validate_instance_url("https://user:pass@evalia.example.com").is_err());
        assert!(validate_instance_url("ftp://evalia.example.com").is_err());
    }

    #[test]
    fn pkce_s256_matches_rfc7636_vector() {
        // RFC 7636 Appendix B test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(compute_pkce_s256(verifier), expected);

        let pair = create_pkce_pair();
        assert!(pair.code_verifier.len() >= 43);
        assert_eq!(compute_pkce_s256(&pair.code_verifier), pair.code_challenge);
    }

    #[test]
    fn builds_valid_oauth_start_url() {
        let url = build_oauth_start_url(
            "https://learn.example.com/",
            "github",
            "state1234567890",
            "challenge123",
        )
        .unwrap();
        assert!(url.starts_with("https://learn.example.com/api/client/auth/start?"));
        assert!(url.contains("provider=github"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("redirect_uri=evalia%3A%2F%2Fauth%2Fcallback"));
    }
}
