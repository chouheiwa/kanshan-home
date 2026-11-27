# Kanshan Home — Hackathon S3 Public Cloud Deployment Guide (5 Minutes)

This guide walks you through deploying **Kanshan Home (看山家装)** publicly with one-click multi-judge concurrency isolation, persistent SQLite WAL storage, daily Zhihu/LLM quota protection, HTTPS reverse proxy with SSE streaming, and Zhihu OAuth 2.0 login.

---

## 1. 5-Minute Docker Deployment (Cloud VM: Tencent CVM / Aliyun ECS / AWS EC2)

### Prerequisites
- Linux VM (2 vCPU / 2–4 GB RAM recommended) with Docker & Docker Compose v2 installed.
- Domain name pointing to your VM IP (required for HTTPS + Zhihu OAuth callback).

### Step 1: Clone & Configure Environment
```bash
git clone <your-repo-url> kanshan-home
cd kanshan-home
cp .env.example .env
```

Edit `.env` and fill in at minimum:
```dotenv
# Enable multi-judge concurrency isolation (enabled by default in docker-compose.yml)
SANDBOX_MODE=1
TRUST_PROXY=1
AUTH_COOKIE_SECURE=1

# OpenAI-compatible LLM (e.g. MiniMax-M3.1-Flash or DeepSeek)
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=sk-your-key
LLM_MODEL=deepseek-chat

# Daily quota & anti-abuse guards (persisted in SQLite kv_cache, UTC+8 daily reset)
# ZHIHU_DAILY_ZHIDA_BUDGET defaults to 80 (leaves 20-call headroom under the 100/day official cap)
ZHIHU_DAILY_ZHIDA_BUDGET=80
# DAILY_LLM_BUDGET defaults to 500 (set 0 to disable global daily LLM cap)
DAILY_LLM_BUDGET=500

# Zhihu Open Platform (optional for S3 live search / hot_list / global_search / zhida)
ZHIHU_ACCESS_SECRET=your-zhihu-access-secret

# Zhihu OAuth 2.0 (optional; falls back gracefully if unset)
ZHIHU_OAUTH_APP_ID=your-app-id
ZHIHU_OAUTH_APP_SECRET=your-app-secret
ZHIHU_OAUTH_REDIRECT_URI=https://your-domain.example.com/api/auth/zhihu/callback
```

> **Plain HTTP quick test (no domain/TLS yet):** set `AUTH_COOKIE_SECURE=0` in `.env` so browsers accept session cookies over `http://<vm-ip>:3000`. Switch back to `AUTH_COOKIE_SECURE=1` as soon as HTTPS is enabled.

### Step 2: Launch with Docker Compose
```bash
docker compose up -d --build
```

On first boot, `scripts/docker-entrypoint.sh` automatically:
1. Initializes SQLite in WAL mode (`/app/data/kanshan.db` on persistent volume `kanshan_data`).
2. Runs all Schema Migrations (`homes.user_id`, `zhihu_uid`, `factory_orders.design_id`, concurrency PRAGMAs).
3. Idempotently seeds official read-only showcase demo homes (`scripts/seed-showcase.ts`) and Foshan B2B demo factories (`scripts/seed-factory-demo.ts`) **only** when the database has `0` factories / `0` demo homes.

### Step 3: Verify Health
```bash
curl -s http://127.0.0.1:3000/api/health
```
Expected HTTP `200` response (zero secrets, zero PII):
```json
{
  "ok": true,
  "status": "healthy",
  "schemaVersion": 15,
  "counts": { "homes": 7, "demoHomes": 2, "factories": 2 },
  "uptimeSec": 12,
  "sandboxMode": true
}
```

---

## 2. Tencent CloudBase (CloudRun / 云托管) Quick Deployment

1. Open **Tencent CloudBase Console -> CloudRun (云托管)** and create a new service linked to this repository.
2. Build settings:
   - **Dockerfile**: `Dockerfile`
   - **Listening Port**: `3000`
   - **Health Check Path**: `/api/health`
3. Storage (strongly recommended for SQLite WAL persistence):
   - Attach a **CFS / persistent disk volume** mounted at `/app/data`, and keep **max/min replicas = 1** (single-writer SQLite WAL handles concurrent judge traffic cleanly on one container).
4. Environment Variables:
   - `SANDBOX_MODE=1`, `TRUST_PROXY=1`, `AUTH_COOKIE_SECURE=1`, `KANSHAN_DB=/app/data/kanshan.db`
   - `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`
   - `ZHIHU_DAILY_ZHIDA_BUDGET=80`, `DAILY_LLM_BUDGET=500`
   - `ZHIHU_ACCESS_SECRET` (and optional `ZHIHU_OAUTH_*`)

---

## 3. HTTPS + SSE Streaming Reverse Proxy (Nginx)

AI agent chat (`/api/designs/[id]/chat`) uses Server-Sent Events (SSE). Buffering proxies will stall live tool-progress updates unless buffering is disabled.

1. Copy the production template:
   ```bash
   sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/kanshan-home.conf
   ```
2. Replace `your-domain.example.com` and obtain a TLS certificate (`sudo certbot --nginx -d your-domain.example.com`).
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

## 4. Zhihu OAuth 2.0 Callback URL & Error Handling Checklist

- [ ] Register exact callback URL in Zhihu Open Platform console:
      `https://<your-domain>/api/auth/zhihu/callback`
- [ ] Set `ZHIHU_OAUTH_APP_ID`, `ZHIHU_OAUTH_APP_SECRET`, and `ZHIHU_OAUTH_REDIRECT_URI` (must match byte-for-byte, no trailing slash or `#fragment`).
- [ ] Verify readiness without exposing secrets:
      ```bash
      curl -s https://<your-domain>/api/auth/zhihu/status
      ```
      Expect `"configured": true` and `"missingEnv": []`.
- [ ] Verify HMAC-SHA256 state signing & graceful error redirect:
      ```bash
      curl -i "https://<your-domain>/api/auth/zhihu/callback?error=access_denied"
      ```
      Expect HTTP `302` redirecting to `/login?zhihu_oauth=error&reason=access_denied` (and friendly Chinese alert rendered on `/login`).
- [ ] Verify HTTPS + `AUTH_COOKIE_SECURE=1` + `TRUST_PROXY=1` so `kanshan_zhihu_state` and `kanshan_auth` survive cross-site redirects cleanly.

---

## 5. Multi-Judge Concurrency, Demo Protection & Reset Smoke-Test Checklist

Run this 2-minute smoke test before sharing the public URL with S3 judges:

- [ ] **One-Click Isolated Judge Sessions (`POST /api/auth/judge-session`)**:
  - Open `/login` in two separate incognito windows (Judge A & Judge B) and click **「评委一键生成独立体验账号（数据完全隔离）」** in both.
  - Confirm `GET /api/auth/me` returns two distinct `judge_<hex>` usernames, two distinct cloned `homeId`s, and two dedicated Foshan orders (`ord_judge_<hex>`).
  - Confirm Judge B requesting `GET /api/homes/<judgeA_homeId>` receives `404` (strict `user_id` isolation).
- [ ] **Official Demo Home Immutability**:
  - Confirm both judges see official read-only Demo Homes (`isDemo: true`) and cannot directly overwrite them (`PATCH`/`DELETE` returns `403`).
- [ ] **Demo Factory Read-Only Protection (403 Guard)**:
  - Log into `/factory` as `foshan_boss` (`Foshan2026!`). Confirm the **「演示工厂只读保护」** badge is visible.
  - Confirm `PATCH /api/factory/profile` and `POST /api/factory/members` return HTTP `403` on the protected demo factories (preventing concurrent judges from breaking demo accounts or factory metadata).
- [ ] **Reset-Demo Stage Control (`POST /api/factory/orders/[orderId]/reset-demo`)**:
  - In `/factory` → **智能拆单与排产 MES**, advance `ord_muyu_sg_01` from `cutting` to `edge_banding`, then click **「↺ 重置演示阶段」** and confirm it cleanly resets back to `cutting` (`开料下料`).
- [ ] **Owner 5-Second Automatic Sync**:
  - Open Judge A's Studio → **预算避坑 → 落单** tab, confirm `每 5 秒自动同步` is visible, advance Judge A's dedicated `ord_judge_*` order from `/factory`, and confirm the owner card updates automatically within 5–6 seconds with zero manual clicks.
- [ ] **Quota & Rate-Limit Protection**:
  - Confirm `ZHIHU_DAILY_ZHIDA_BUDGET` and `DAILY_LLM_BUDGET` are set appropriately for judge traffic and `RATE_LIMIT` is **not** set to `0` in production.
