# Cloudflare Origin Certificates & Authenticated Origin Pulls (mTLS)

Caddy enforces **mutual TLS (mTLS)** via Cloudflare Authenticated Origin Pulls on all public HTTPS listeners (`deploy/oracle/Caddyfile` and `deploy/oracle/Caddyfile.monitor`). Any direct connection to the Origin/NLB IP without a valid Cloudflare client certificate is terminated during the TLS handshake before reaching Next.js.

## Required Files in `/etc/campass/certs/` on the VM

| File Path | Purpose | Permissions |
| --- | --- | --- |
| `/etc/campass/certs/origin-cert.pem` | 15-year Cloudflare Origin CA Server Certificate | `0644` |
| `/etc/campass/certs/origin-key.pem` | Private key for Origin CA Server Certificate | `0600` |
| `/etc/campass/certs/cloudflare-origin-pull-ca.pem` | Official Cloudflare Authenticated Origin Pulls Root CA | `0644` |

## 1. Download Official Cloudflare Authenticated Origin Pulls CA

Run on the Oracle ARM VM (and AMD Micro monitor VM):

```bash
sudo mkdir -p /etc/campass/certs
sudo chmod 700 /etc/campass/certs

sudo curl -fsSL \
  https://developers.cloudflare.com/ssl/static/authenticated_origin_pull_ca.pem \
  -o /etc/campass/certs/cloudflare-origin-pull-ca.pem

sudo chmod 644 /etc/campass/certs/cloudflare-origin-pull-ca.pem

# Verify certificate subject and SHA-256 fingerprint before reloading Caddy
openssl x509 -in /etc/campass/certs/cloudflare-origin-pull-ca.pem -noout -subject -issuer -dates -fingerprint -sha256
```

## 2. Install Cloudflare Origin Server Certificate (`origin-cert.pem` & `origin-key.pem`)

1. Open **Cloudflare Dashboard → SSL/TLS → Origin Server → Create Certificate** (RSA 2048 or ECDSA, 15 years, covering `doantunanghy.dpdns.org` and `*.doantunanghy.dpdns.org`).
2. Save the PEM certificate and private key onto the VM (never commit them into Git):

```bash
sudo install -m 0644 /dev/stdin /etc/campass/certs/origin-cert.pem <<'EOF'
-----BEGIN CERTIFICATE-----
...paste Cloudflare Origin Certificate...
-----END CERTIFICATE-----
EOF

sudo install -m 0600 /dev/stdin /etc/campass/certs/origin-key.pem <<'EOF'
-----BEGIN PRIVATE KEY-----
...paste Cloudflare Origin Private Key...
-----END PRIVATE KEY-----
EOF
```

## 3. Enable mTLS in Cloudflare Dashboard

1. **SSL/TLS → Overview**: Set encryption mode to **Full (strict)**.
2. **SSL/TLS → Origin Server**: Toggle **Authenticated Origin Pulls** to **ON**.
3. Reload Caddy and verify direct IP connections fail TLS handshake while proxied HTTPS requests succeed:

```bash
docker compose -f /opt/campass/deploy/oracle/docker-compose.prod.yml exec caddy caddy reload --config /etc/caddy/Caddyfile
```
