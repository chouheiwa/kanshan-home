# Local MCP Server (`kanshan-home`)

`kanshan-home` includes an optional, zero-dependency **Model Context Protocol (MCP)** JSON-RPC 2.0 stdio server (`src/lib/agent/mcp.ts` + `scripts/mcp-server.ts`). It lets external local AI tools (**Antigravity**, **Claude Desktop**, **Cursor**, etc.) inspect, verify, calculate, and safely update a local `kanshan-home` design using the exact same deterministic TypeScript engine and SQLite optimistic concurrency (`store.updateDesign`) as the web app.

## Quick Start

1. Find your local design ID (from the URL `http://localhost:3000/h/<design_id>` or seed a demo design with `npx tsx scripts/seed-design.ts SG en sg-hdb-4rm`).
2. Start the stdio MCP server pinned to that design:

```bash
npm run mcp -- --design <design_id>
```

### CLI Options & Environment Variables

| Option / Env | Default | Description |
|---|---|---|
| `--design, -d <id>` / `KANSHAN_DESIGN_ID` | *(unscoped)* | Pin all tool calls and resources strictly to one local design ID (recommended). |
| `--db <path>` / `KANSHAN_DB` | `data/kanshan.db` | SQLite database file path. |
| `--rooms <r1,r2>` | *(all rooms)* | Restrict layout/tiling/cabinet edits to specific room IDs. |
| `--read-only` / `KANSHAN_MCP_READ_ONLY=1` | `false` | Expose only read-only inspection, spatial clearance, and estimation tools. |
| `--allow-any-design` | `false` | Allow callers to override `design_id` per call even when `--design` is set. |

## Client Configuration Examples

### Antigravity / Cursor (`.cursor/mcp.json` or MCP settings)

```json
{
  "mcpServers": {
    "kanshan-home": {
      "command": "npm",
      "args": ["run", "--silent", "mcp", "--", "--design", "<your_design_id>"],
      "cwd": "/path/to/kanshan-home",
      "env": {
        "KANSHAN_DB": "/path/to/kanshan-home/data/kanshan.db"
      }
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "kanshan-home": {
      "command": "npx",
      "args": ["tsx", "scripts/mcp-server.ts", "--design", "<your_design_id>", "--read-only"],
      "cwd": "/path/to/kanshan-home"
    }
  }
}
```

## Supported MCP Methods

- `initialize` / `notifications/initialized` / `ping`
- `tools/list` & `tools/call` — exposes `kanshan-home`'s deterministic tools (`get_floorplan`, `search_catalog`, `place_item`, `check_spatial_clearance`, `estimate_materials`, `auto_tiling`, `auto_electrical`, `auto_plumbing`, `auto_heating`, `auto_cabinets`, `get_cabinet_bom`, `get_budget`, `audit_contract`, etc.).
- `resources/list` & `resources/read` — exposes read-only JSON resources:
  - `kanshan://design/<design_id>/summary` (floor plan, budget, compliance, cabinets, spatial summary)
  - `kanshan://design/<design_id>/spatial` (full 2D spatial usage-field & door-swing/wheelchair clearance report)

## Safety & Concurrency Guarantees

- **Strict local scoping**: when started with `--design <id>`, cross-design tool calls and resource reads are rejected with JSON-RPC `-32602`.
- **SQLite optimistic concurrency**: every mutating tool executes inside `store.updateDesign()` with version checks and retry loops; rejected/invalid edits never write to SQLite.
- **Clean stdio framing**: only newline-delimited JSON-RPC 2.0 messages are written to `stdout`; all server logs go to `stderr`.
