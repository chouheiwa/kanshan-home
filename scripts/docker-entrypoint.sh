#!/bin/sh
set -eu

DB_PATH="${KANSHAN_DB:-/app/data/kanshan.db}"
DB_DIR="$(dirname "$DB_PATH")"
mkdir -p "$DB_DIR"

# Inspect existing counts via Node built-in node:sqlite (zero extra binaries required).
COUNTS="$(node -e '
  const fs = require("node:fs");
  const { DatabaseSync } = require("node:sqlite");
  const dbPath = process.env.KANSHAN_DB || "/app/data/kanshan.db";
  if (!fs.existsSync(dbPath)) {
    console.log("0 0");
    process.exit(0);
  }
  const db = new DatabaseSync(dbPath, { timeout: 5000 });
  const count = (sql) => {
    try {
      const row = db.prepare(sql).get();
      return Number(row ? row.n : 0);
    } catch {
      return 0;
    }
  };
  const demoHomes = count("SELECT COUNT(*) AS n FROM homes WHERE is_demo = 1");
  const factories = count("SELECT COUNT(*) AS n FROM factories");
  console.log(`${demoHomes} ${factories}`);
')"

DEMO_HOMES="$(printf '%s' "$COUNTS" | awk '{print $1}')"
FACTORIES="$(printf '%s' "$COUNTS" | awk '{print $2}')"

# Auto-seed cleanly ONLY when the persistent volume has 0 factories / 0 demo homes.
if [ "${FACTORIES:-0}" -eq 0 ]; then
  echo "[entrypoint] Seeding initial Foshan B2B factories & demo RFQs..."
  ./node_modules/.bin/tsx scripts/seed-factory-demo.ts
fi

if [ "${DEMO_HOMES:-0}" -eq 0 ]; then
  echo "[entrypoint] Seeding initial official showcase demo homes..."
  ./node_modules/.bin/tsx scripts/seed-showcase.ts
fi

# Clean up stale temporary judge_* sandbox accounts (>24h old) on startup
if [ -f "$DB_PATH" ]; then
  ./node_modules/.bin/tsx -e '
    import { cleanupStaleJudgeAccounts } from "./src/lib/home/store";
    const res = cleanupStaleJudgeAccounts(24);
    if (res.deletedUsers > 0) {
      console.log("[entrypoint] Cleaned stale judge_* sandbox accounts:", JSON.stringify(res));
    }
  ' || true
fi

echo "[entrypoint] Starting Kanshan Home server on 0.0.0.0:${PORT:-3000} (SANDBOX_MODE=${SANDBOX_MODE:-0})"
exec "$@"
