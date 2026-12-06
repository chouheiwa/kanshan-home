# Kanshan Home — Production & Self-Hosting Deployment Guide

This guide documents both the **live production architecture** running at `https://kanshanhome.chouheiwa.top` (native Node 24 + hardened non-root `systemd` + Nginx + Let's Encrypt HTTPS + GitHub Webhook auto-deploy) and the **5-minute Docker self-hosting package** for open-source users (MIT License).

---

## 1. Live Production Architecture (`https://kanshanhome.chouheiwa.top`)

The official production instance runs directly on a Linux VM with:
- **Runtime**: Native **Node 24** (`Next.js 16.4.6` + `React 19.3.1` + `Three.js 0.187.0` + built-in `node:sqlite` in WAL mode, `schemaVersion: 21`)
- **Process Isolation**: Dedicated non-root `systemd` unit (`NoNewPrivileges=yes`, `PrivateTmp=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, explicit `ReadWritePaths`)
- **Edge & TLS**: **Nginx** reverse proxy with SSE zero-buffering (`proxy_buffering off`) + **Let's Encrypt** automated TLS renewal
- **Continuous Delivery**: **GitHub Webhook** automated pull, build, and zero-drift service restart
- **Authentication Boundary**:
  - **2C Homeowner & Reviewer Portal (`/`, `/?demo=1`, `/login`)**: Unauthenticated visitors enjoy free read-only browsing of official 3D furnished demo homes (including MEP X-Ray, UFH double-spiral coils, 5GHz Wi-Fi heatmap, spatial harmony, and the 5-turn AI guided demo). Editing, multi-turn AI chat, 6-sheet / 4-way elevation CAD export, and Foshan RFQ submission require **Zhihu OAuth 2.0** login (2C password login, 2C registration, and anonymous write paths are strictly disabled with `401` / `403`).
  - **2B Foshan Partner Factory Portal (`/factory`, `/login?tab=factory`)**: Independent username/password authentication, 3-role RBAC (`owner` / `estimator` / `production`), strict cross-factory tenant isolation, zero owner PII exposure, read-only `403` guards on demo factory metadata/members/built-in quotes, and one-click demo stage reset.

### Hardened Non-Root `systemd` Unit Example

```ini
[Unit]
Description=Kanshan Home (Next.js 16.4.6 + Node 24 + SQLite WAL)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=kanshan
Group=kanshan
WorkingDirectory=/opt/kanshan-home
EnvironmentFile=/opt/kanshan-home/.env.production
ExecStart=/usr/bin/env npm run start
Restart=on-failure
RestartSec=3

# Hardened non-root systemd sandboxing
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/opt/kanshan-home/data /opt/kanshan-home/.next/cache

[Install]
WantedBy=multi-user.target
```

---

## 2. 5-Minute Open-Source Docker Deployment (Self-Hosting)

### Prerequisites
- Linux VM (2 vCPU / 2–4 GB RAM recommended) with Docker & Docker Compose v2 installed.
- Domain name pointing to your VM IP (required for HTTPS + Zhihu OAuth 2.0 callback).

### Step 1: Clone & Configure Environment
```bash
git clone <your-repo-url> kanshan-home
cd kanshan-home
cp .env.example .env
```

Edit `.env` and fill in at minimum:
```dotenv
# Public production origin (used by Next.js metadataBase for og:image / canonical URLs)
NEXT_PUBLIC_SITE_URL=https://kanshanhome.chouheiwa.top

# Enable production security & proxy headers
SANDBOX_MODE=1
TRUST_PROXY=1
AUTH_COOKIE_SECURE=1

# Internal seed hash override (2C password login & registration are strictly disabled with HTTP 403;
# 2C owners authenticate exclusively via Zhihu OAuth 2.0, while username/password
# is strictly enforced for active 2B Foshan factory members only)
AUTH_DEFAULT_PASS=change-me-strong-password

# Scale per-IP rate limits for shared office/venue Wi-Fi
RATE_LIMIT_SCALE=3

# OpenAI-compatible LLM (e.g. DeepSeek or compatible provider)
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=sk-your-key
LLM_MODEL=deepseek-chat

# Optional self-hosted Colab Tesla T4 GPU (RealVisXL V5.0 + ControlNet Depth) render endpoint
# AI_RENDER_API_URL=https://your-colab-render-endpoint
# AI_RENDER_API_KEY=your-render-token

# Daily quota & anti-abuse guards (persisted in SQLite kv_cache, UTC+8 daily reset)
# ZHIHU_DAILY_ZHIDA_BUDGET defaults to 80 (leaves headroom under the 100/day official cap)
ZHIHU_DAILY_ZHIDA_BUDGET=80
# DAILY_LLM_BUDGET defaults to 500 (set 0 to disable global daily LLM cap)
DAILY_LLM_BUDGET=500

# Zhihu Open Platform (live search / hot_list / global_search / zhida)
ZHIHU_ACCESS_SECRET=your-zhihu-access-secret

# Zhihu OAuth 2.0 (required for 2C owner write / AI chat / CAD export)
ZHIHU_OAUTH_APP_ID=your-app-id
ZHIHU_OAUTH_APP_SECRET=your-app-secret
ZHIHU_OAUTH_REDIRECT_URI=https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback
```

> **Plain HTTP quick test (no domain/TLS yet):** set `AUTH_COOKIE_SECURE=0` in `.env` so browsers accept session cookies over `http://<vm-ip>:3000`. Switch back to `AUTH_COOKIE_SECURE=1` as soon as HTTPS is enabled.

### Step 2: Launch with Docker Compose
```bash
docker compose up -d --build
```

On first boot, `scripts/docker-entrypoint.sh` automatically:
1. Initializes SQLite in WAL mode (`/app/data/kanshan.db` on persistent volume `kanshan_data`).
2. Runs all Schema Migrations up to `schemaVersion: 21` (including `zhihu_api_cache`, multi-catalog factory routing, workshop QC photos, eco/pet/child certifications, and performance composite indexes).
3. Idempotently seeds official read-only showcase demo homes (`scripts/seed-showcase.ts`) and Foshan B2B demo factories (`scripts/seed-factory-demo.ts`, including CN domestic order `ord_muyu_cn_04`) **only** when the database has `0` factories / `0` demo homes.

### Step 3: Verify Health
```bash
curl -s http://127.0.0.1:3000/api/health
```
Expected HTTP `200` response (zero secrets, zero PII):
```json
{
  "ok": true,
  "status": "healthy",
  "schemaVersion": 21,
  "counts": { "homes": 7, "demoHomes": 2, "factories": 2 },
  "uptimeSec": 12,
  "sandboxMode": true
}
```

---

## 3. CloudRun / Managed Container Quick Deployment

1. Create a container service linked to this repository using `Dockerfile`, listening port `3000`, and health check path `/api/health`.
2. Attach a persistent volume mounted at `/app/data` and keep **max/min replicas = 1** (single-writer SQLite WAL handles concurrent traffic cleanly on one container).
3. Configure `NEXT_PUBLIC_SITE_URL`, `SANDBOX_MODE=1`, `TRUST_PROXY=1`, `AUTH_COOKIE_SECURE=1`, `KANSHAN_DB=/app/data/kanshan.db`, `LLM_*`, `ZHIHU_ACCESS_SECRET`, and `ZHIHU_OAUTH_*`.

---

## 4. HTTPS + SSE Streaming Reverse Proxy (Nginx)

AI agent chat (`/api/designs/[id]/chat`) and Factory AI Copilot (`/api/factory/ai`) use Server-Sent Events (SSE). Buffering proxies will stall live tool-progress updates unless buffering is disabled.

1. Copy the production template:
   ```bash
   sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/kanshan-home.conf
   ```
2. Configure `server_name kanshanhome.chouheiwa.top;` and obtain an auto-renewing Let's Encrypt TLS certificate (`sudo certbot --nginx -d kanshanhome.chouheiwa.top`).
3. Confirm the SSE location block keeps:
   ```nginx
   proxy_buffering off;
   proxy_cache off;
   chunked_transfer_encoding on;
   proxy_read_timeout 300s;
   add_header X-Accel-Buffering no;
   ```
4. Reload Nginx: `sudo nginx -t && sudo systemctl reload nginx`.

---

## 5. Zhihu OAuth 2.0 Callback URL & Error Handling Checklist

- [ ] Register exact callback URL in Zhihu Open Platform console:
      `https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback`
- [ ] Set `ZHIHU_OAUTH_APP_ID`, `ZHIHU_OAUTH_APP_SECRET`, and `ZHIHU_OAUTH_REDIRECT_URI` (must match byte-for-byte, no trailing slash or `#fragment`).
- [ ] Verify readiness without exposing secrets:
      ```bash
      curl -s https://kanshanhome.chouheiwa.top/api/auth/zhihu/status
      ```
      Expect `"configured": true` and `"missingEnv": []`.
- [ ] Verify HMAC-SHA256 state signing & graceful error redirect:
      ```bash
      curl -i "https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback?error=access_denied"
      ```
      Expect HTTP `302` redirecting to `/login?zhihu_oauth=error&reason=access_denied`.
- [ ] Verify HTTPS + `AUTH_COOKIE_SECURE=1` + `TRUST_PROXY=1` so `kanshan_zhihu_state` and `kanshan_auth` survive cross-site redirects cleanly.

---

## 6. Post-Deployment Security, RBAC & Sync Smoke-Test Checklist

Run this 2-minute smoke test after deploying `https://kanshanhome.chouheiwa.top`:

- [ ] **2C Auth Convergence & Anonymous Write Blocking**:
  - Open `https://kanshanhome.chouheiwa.top/login` (2C Owner tab) and confirm **ZERO username/password inputs** — only **Zhihu OAuth 2.0** login + read-only demo link.
  - Confirm unauthenticated `/?demo=1` and official demo homes are browsable in read-only mode, while unauthenticated write endpoints (`POST /api/homes`, `PATCH /api/designs/[id]`, `POST /api/designs/[id]/chat`) return HTTP `401`.
  - Confirm `POST /api/auth/register` returns HTTP `403` (`OWNER_PASSWORD_REGISTER_DISABLED`) and non-factory `POST /api/auth/login` returns HTTP `403` (`OWNER_PASSWORD_LOGIN_DISABLED`).
- [ ] **2B Foshan Factory Portal RBAC & Cross-Factory Isolation**:
  - Confirm `/login?tab=factory` retains factory password login for seeded demo accounts (`foshan_boss`, `foshan_quote`, `foshan_prod`, `foshan_b_boss` — password `Foshan2026!`) and new factory registration (`POST /api/factory/auth/register`).
  - Confirm `foshan_b_boss` (Factory B) receives `403` when accessing any order or RFQ belonging to Factory A (`fac_foshan_muyu`).
- [ ] **Official Demo Home Immutability**:
  - Confirm official read-only Demo Homes (`isDemo: true`) cannot be overwritten (`PATCH`/`DELETE` returns `403`).
- [ ] **Demo Factory Read-Only Protection (403 Guard)**:
  - Log into `https://kanshanhome.chouheiwa.top/factory` as `foshan_boss` (`Foshan2026!`). Confirm the **「演示工厂只读保护」** badge is visible.
  - Confirm `PATCH /api/factory/profile`, `POST /api/factory/members`, and modifying built-in demo factory quotes return HTTP `403` on protected demo factories.
- [ ] **Reset-Demo Stage Control (`POST /api/factory/orders/[orderId]/reset-demo`)**:
  - In `/factory` → **智能拆单与排产 MES**, advance `ord_muyu_sg_01` from `cutting` to `edge_banding`, then click **「↺ 重置演示阶段」** and confirm it cleanly resets back to `cutting` (`开料下料`), while domestic order `ord_muyu_cn_04` remains intact.
- [ ] **Owner 5-Second & Factory 15-Second Automatic Sync**:
  - Confirm owner Studio → **预算避坑 → 落单** tab displays `每 5 秒自动同步` and reflects workshop stage updates automatically within 5–6 seconds without manual reload.
- [ ] **Quota & Rate-Limit Protection**:
  - Confirm `ZHIHU_DAILY_ZHIDA_BUDGET`, `DAILY_LLM_BUDGET`, and `RATE_LIMIT_SCALE` are set appropriately and `RATE_LIMIT` is **not** set to `0` in production.
