// GET /api/factory/orders/[orderId]/cutlist：下载脱敏佛山车间 CNC 开料清单 CSV（含楼层分箱贴标，严格租户隔离，零业主 PII）
import {
  buildOrderCutlistCsv,
  getFactoryOrderForTenant,
  requireFactorySession,
  type CutlistPanelSpec,
  type FactoryOrderPublic,
} from "@/lib/factoryAuth";

function csvCell(v: string | number | boolean | undefined | null): string {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Parse RFC-4180 CSV lines cleanly (handles quoted commas). */
function parseCsvRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

function floorCodeToOrder(code?: string): number {
  if (!code) return 0;
  const mB = code.match(/^B(\d+)$/i);
  if (mB) return -Number(mB[1]);
  const mF = code.match(/^(\d+)F$/i);
  if (mF) return Number(mF[1]) - 1;
  return 0;
}

/** Derive deterministic, 100% homeowner-PII-free floor sort key and packing mark (e.g. "B1-影音室-CAB01", "1F-客厅-CAB01", "2F-主卧-CAB02"). */
function deriveFloorMark(panel: CutlistPanelSpec | undefined, fallbackCode: string, fallbackName: string, rowIdx: number): {
  levelOrder: number;
  floorMark: string;
} {
  if (panel?.packingMark) {
    const levelOrder =
      panel.levelIndex !== undefined
        ? panel.levelIndex
        : floorCodeToOrder(panel.floorCode ?? panel.packingMark.split("-")[0]);
    return { levelOrder, floorMark: panel.packingMark };
  }

  const code = panel?.partCode ?? fallbackCode;
  const name = panel?.partName ?? fallbackName;
  const combined = `${code} ${name}`;

  let levelOrder = panel?.levelIndex ?? 0;
  let floorCode = panel?.floorCode ?? (levelOrder < 0 ? `B${Math.abs(levelOrder)}` : `${levelOrder + 1}F`);
  if (!panel?.floorCode && panel?.levelIndex === undefined) {
    if (/\bB2\b|地下二层|地下2/i.test(combined)) {
      levelOrder = -2;
      floorCode = "B2";
    } else if (/\bB1\b|地下室|地下一层|地下/i.test(combined)) {
      levelOrder = -1;
      floorCode = "B1";
    } else if (/\b3F\b|三层|3层|阁楼/i.test(combined)) {
      levelOrder = 2;
      floorCode = "3F";
    } else if (/\b2F\b|二层|2层/i.test(combined)) {
      levelOrder = 1;
      floorCode = "2F";
    } else if (/\b4F\b|四层|4层/i.test(combined)) {
      levelOrder = 3;
      floorCode = "4F";
    }
  }

  // Extract a clean room tag from partName (zero homeowner PII, strictly workshop room category)
  const roomMatch = name.match(/(影音室|客餐厅|客厅|餐厅|主卧|次卧|儿童房|书房|衣帽间|厨房|玄关|和室|阁楼|阳台|卫浴)/);
  const roomTag = roomMatch ? roomMatch[1] : levelOrder < 0 ? "地下室" : levelOrder === 2 ? "阁楼" : "标准区";
  const seq = `CAB${String(rowIdx + 1).padStart(2, "0")}`;

  return { levelOrder, floorMark: `${floorCode}-${roomTag}-${seq}` };
}

/** Attach the "楼层分箱贴标 (Floor Mark)" column and sort panel rows by floor (B1 → 1F → 2F → 3F), keeping UTF-8 BOM & zero PII. */
function attachFloorMarkColumn(rawCsv: string, order: FactoryOrderPublic): string {
  const hasBom = rawCsv.startsWith("\uFEFF");
  const body = hasBom ? rawCsv.slice(1) : rawCsv;
  const lines = body.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length < 2) return rawCsv;

  const headerCells = parseCsvRow(lines[0]);
  const nextHeader = [...headerCells, "楼层分箱贴标 (Floor Mark)"];
  const panels = order.cutlistSummary.panels ?? [];

  const enrichedRows = lines.slice(1).map((line, idx) => {
    const cells = parseCsvRow(line);
    const panel = panels[idx];
    const { levelOrder, floorMark } = deriveFloorMark(panel, cells[4] ?? `PART-${idx + 1}`, cells[5] ?? "", idx);
    return { levelOrder, idx, cells: [...cells, floorMark] };
  });

  enrichedRows.sort((a, b) => a.levelOrder - b.levelOrder || a.idx - b.idx);
  const serialized = [nextHeader, ...enrichedRows.map((r) => r.cells)].map((r) => r.map(csvCell).join(",")).join("\r\n");
  return "\uFEFF" + serialized;
}

export async function GET(req: Request, ctx: { params: Promise<{ orderId: string }> }) {
  const auth = requireFactorySession(req, "canDownloadCutlist");
  if (!auth.ok) return auth.response;

  const { orderId } = await ctx.params;
  const order = getFactoryOrderForTenant(auth.session.factory.id, orderId);
  if (!order) {
    return Response.json({ error: "生产订单不存在或不属于本工厂。" }, { status: 404 });
  }

  const baseCsv = buildOrderCutlistCsv(auth.session.factory, order);
  const csv = attachFloorMarkColumn(baseCsv, order);
  const safeId = order.id.replace(/[^A-Za-z0-9_-]/g, "");
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cutlist-${safeId}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
