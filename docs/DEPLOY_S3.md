# Kanshan Home — Hackathon S3 Public Cloud Deployment Guide (5 Minutes)

This guide walks you through deploying **Kanshan Home (看山家装)** publicly with multi-judge concurrency isolation, persistent SQLite WAL storage, HTTPS reverse proxy with SSE streaming, and Zhihu OAuth 2.0 login.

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

# OpenAI-compatible LLM (DeepSeek recommended)
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=sk-your-key
LLM_MODEL=deepseek-chat

# Zhihu Open Platform (optional for S3 live search / Zhida)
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
2. Runs Schema Migration v15 (`homes.user_id` + concurrency PRAGMAs).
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
   - Attach a **CFS / persistent disk volume** mounted at `/app/data`, and keep **max/min replicas = 1** (single writer SQLite WAL supports high concurrency across hundreds of simultaneous judge requests cleanly on one container).
4. Environment Variables:
   - `SANDBOX_MODE=1`
   - `TRUST_PROXY=1`
   - `AUTH_COOKIE_SECURE=1`
   - `KANSHAN_DB=/app/data/kanshan.db`
   - `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`
   - `ZHIHU_ACCESS_SECRET` (and optional `ZHIHU_OAUTH_*`)

---

## 3. HTTPS + SSE Streaming Reverse Proxy (Nginx)

AI agent chat (`/api/designs/[id]/chat`) uses Server-Sent Events (SSE). Buffering proxies will stall live tool-progress updates unless buffering is disabled.

1. Copy the production template:
   ```bash
   sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/kanshan-home.conf
   ```
2. Replace `your-domain.example.com` and obtain a TLS certificate (e.g. `sudo certbot --nginx -d your-domain.example.com`).
3. Confirm the SSE location block keeps:
   ```nginx
   proxy_buffering off;
   proxy_cache off;
   chunked_transfer_encoding on;
   proxy_read_timeout 300s;
   add_header X-Accel-Buffering no;
   ```
4. Reload Nginx:
   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

---

## 4. Zhihu OAuth 2.0 Callback URL Checklist

Before enabling live Zhihu OAuth sign-in for judges:

- [ ] Register exact callback URL in Zhihu Open Platform console:
      `https://<your-domain>/api/auth/zhihu/callback`
- [ ] Set `ZHIHU_OAUTH_APP_ID`, `ZHIHU_OAUTH_APP_SECRET`, and `ZHIHU_OAUTH_REDIRECT_URI` (must match the registered URL byte-for-byte, no trailing slash or `#fragment`).
- [ ] Verify configuration readiness (never exposes secrets):
      ```bash
      curl -s https://<your-domain>/api/auth/zhihu/status
      ```
      Expect `"configured": true` and `"missingEnv": []`.
- [ ] Verify HTTPS + `AUTH_COOKIE_SECURE=1` + `TRUST_PROXY=1` so the OAuth state cookie (`kanshan_zhihu_state`) and login session cookie (`kanshan_auth`) survive the cross-site redirect cleanly.
- [ ] If OAuth credentials are not yet provisioned, leave `ZHIHU_OAUTH_*` empty — `/api/auth/zhihu/start` gracefully redirects to `/login?zhihu_oauth=unconfigured` without crashing, and judges can sign in immediately with demo accounts (`admin / 123456` or Foshan factory accounts `foshan_boss / Foshan2026!`).

---

## 5. Multi-Judge Concurrency Verification Checklist

- [ ] Open the public URL in two separate incognito windows (Judge A & Judge B).
- [ ] Confirm both judges see the official read-only Demo Homes (`isDemo: true`) and cannot directly overwrite them (`PATCH`/`DELETE` returns `403`).
- [ ] Confirm Judge A clicking **Clone** gets a private editable copy that Judge B cannot view, edit, delete, clone, or enroll into group orders (`404`).
- [ ] Confirm logged-in Judge A (`kanshan_auth`) owns their created/cloned homes via `homes.user_id`, completely isolated from logged-in Judge B and anonymous visitors.
