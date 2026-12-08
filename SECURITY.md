# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `0.3.x` | Yes |
| `0.2.x` | Security fixes only |
| `< 0.2` | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately via GitHub Security Advisories (`Security` → `Report a vulnerability` on the repository) or email the maintainer directly. Please include:
- A clear description of the vulnerability and affected component/endpoint
- Steps to reproduce or proof-of-concept
- Potential impact and any suggested mitigation

We will acknowledge receipt within 72 hours and work with you on a coordinated disclosure.

## Self-Hosting Security Checklist

When deploying Evalia on a public network:
1. Set strong random values for `BETTER_AUTH_SECRET` and `EVALIA_ENCRYPTION_KEY` (at least 32 characters).
2. Keep `EVALIA_AUTH_MODE=standard` — **never** expose `local_single_user` mode to the public internet without reverse-proxy authentication.
3. Disable public signups (`ALLOW_SIGNUP=false` or toggle in Admin Settings) after creating your account(s), or restrict Enterprise/Campus OIDC SSO via `allowedDomains`.
4. Serve Evalia behind HTTPS (Caddy, Nginx, Traefik, or Cloudflare Tunnel) so session cookies, OAuth/OIDC callbacks, and Service Worker PWA registration operate over TLS.
