#!/usr/bin/env tsx
// Stage 4: Local stdio MCP server entrypoint for kanshan-home.
// Usage:
//   npm run mcp -- --design <design_id>
//   KANSHAN_DESIGN_ID=<design_id> npm run mcp
//   npm run mcp -- --design <design_id> --read-only --rooms living,master
//
// Strictly writes ONLY JSON-RPC 2.0 responses to stdout; diagnostics go to stderr.

import readline from "node:readline";
import { createMcpServer, type McpServerOptions } from "../src/lib/agent/mcp";

function parseArgs(argv: string[]): McpServerOptions & { db?: string; help?: boolean } {
  const opts: McpServerOptions & { db?: string; help?: boolean } = {
    designId: process.env.KANSHAN_DESIGN_ID || undefined,
    readOnly: process.env.KANSHAN_MCP_READ_ONLY === "1" || process.env.KANSHAN_MCP_READ_ONLY === "true",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if ((a === "--design" || a === "-d") && argv[i + 1]) {
      opts.designId = argv[++i];
    } else if (a === "--db" && argv[i + 1]) {
      opts.db = argv[++i];
    } else if (a === "--rooms" && argv[i + 1]) {
      opts.rooms = argv[++i]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (a === "--read-only") {
      opts.readOnly = true;
    } else if (a === "--allow-any-design") {
      opts.allowDesignIdOverride = true;
    }
  }
  return opts;
}

function printHelp() {
  process.stderr.write(
    [
      "kanshan-home local MCP server (JSON-RPC 2.0 over stdio)",
      "",
      "Options:",
      "  --design, -d <id>    Pin all tool & resource calls to a specific local design ID (recommended)",
      "  --db <path>          SQLite database path (defaults to KANSHAN_DB or data/kanshan.db)",
      "  --rooms <r1,r2>      Restrict edits to specific room IDs",
      "  --read-only          Expose only read-only analysis/estimation tools & resources",
      "  --allow-any-design   Allow callers to pass design_id per call even when --design is set",
      "  --help, -h           Show this help",
      "",
    ].join("\n"),
  );
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.help) {
    printHelp();
    process.exit(0);
  }
  if (parsed.db) {
    process.env.KANSHAN_DB = parsed.db;
  }

  let server: ReturnType<typeof createMcpServer>;
  try {
    server = createMcpServer(parsed);
  } catch (err) {
    process.stderr.write(`[kanshan-mcp] startup error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }

  process.stderr.write(
    `[kanshan-mcp] ready (tools=${server.listTools().length}, design=${parsed.designId ?? "unscoped"}, readOnly=${Boolean(parsed.readOnly)})\n`,
  );

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
    terminal: false,
  });

  // Process incoming lines sequentially so SQLite optimistic writes happen cleanly in request order.
  let queue = Promise.resolve();
  rl.on("line", (line) => {
    queue = queue.then(async () => {
      const reply = await server.handleLine(line);
      if (reply !== null) {
        process.stdout.write(`${reply}\n`);
      }
    });
  });

  rl.on("close", () => {
    queue.finally(() => process.exit(0));
  });
}

main().catch((err) => {
  process.stderr.write(`[kanshan-mcp] fatal: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
