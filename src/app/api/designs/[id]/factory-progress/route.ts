// GET /api/designs/[id]/factory-progress
// 业主端实时读取关联佛山合作工厂的 6 阶段排产履约进度与车间审计流水（纯 GET，严格脱敏，支持 ?demo=1 只读模式）。
import crypto from "node:crypto";
import { db } from "@/lib/db";
import {
  ensureDemoFactoryAccountsOnce,
  FACTORY_ORDER_STAGES,
  isFactoryOrderStage,
  stageLabelForOrder,
  type CutlistSummary,
  type FactoryOrderStage,
} from "@/lib/factoryAuth";
import { assertDesignAccess } from "@/lib/session";

export type HomeownerFactoryEvent = {
  actorName: string;
  actorRole: string;
  fromStage: string | null;
  toStage: FactoryOrderStage;
  note: string;
  photoUrl?: string;
  createdAt: string;
};

export type HomeownerFactoryCutlistSummary = {
  boardCount: number;
  utilizationPct: number;
  boardSpec: string;
  hardwareSummary: string;
  packagingNote: string;
};

export type HomeownerFactoryOrder = {
  orderId: string;
  rfqNo: string | null;
  title: string;
  factoryName: string;
  factoryCity: string;
  stage: FactoryOrderStage;
  stageLabel: string;
  stageIndex: number;
  totalStages: number;
  etaDays: number | null;
  itemCount: number;
  cutlistSummary: HomeownerFactoryCutlistSummary | null;
  updatedAt: string;
  events: HomeownerFactoryEvent[];
};

const ALLOWED_ROLES = new Set(["owner", "estimator", "production"]);

/** 仅透传真实的车间拆单套料指标；若工厂尚未回传或字段缺失，返回 null（绝不编造虚假板数或利用率）。 */
function sanitizeCutlist(raw: unknown): HomeownerFactoryCutlistSummary | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CutlistSummary>;
    if (
      typeof parsed.boardCount !== "number" ||
      !Number.isFinite(parsed.boardCount) ||
      parsed.boardCount <= 0 ||
      typeof parsed.utilizationPct !== "number" ||
      !Number.isFinite(parsed.utilizationPct) ||
      parsed.utilizationPct <= 0
    ) {
      return null;
    }
    return {
      boardCount: parsed.boardCount,
      utilizationPct: parsed.utilizationPct,
      boardSpec: typeof parsed.boardSpec === "string" ? parsed.boardSpec.trim() : "",
      hardwareSummary: typeof parsed.hardwareSummary === "string" ? parsed.hardwareSummary.trim() : "",
      packagingNote: typeof parsed.packagingNote === "string" ? parsed.packagingNote.trim() : "",
    };
  } catch {
    return null;
  }
}

type OrderRow = {
  id: string;
  rfq_no: string | null;
  title: string;
  destination_country: string | null;
  factory_name: string;
  factory_city: string | null;
  stage: string;
  eta_days: number | null;
  item_count: number;
  cutlist_summary: string | null;
  updated_at: string;
};

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;

  ensureDemoFactoryAccountsOnce();
  const conn = db();

  // 轻量单查方案归属与示范屋标记（零大 JSON 解析）
  const meta = conn
    .prepare(
      `SELECT d.id, d.home_id, h.is_demo
       FROM designs d
       LEFT JOIN homes h ON h.id = d.home_id
       WHERE d.id = ?`,
    )
    .get(id) as { id?: string; home_id?: string | null; is_demo?: number | null } | undefined;
  if (!meta?.id) {
    return Response.json({ error: "not found" }, { status: 404 });
  }
  const homeId = meta.home_id ? String(meta.home_id) : null;
  const isDemoHome = Number(meta.is_demo) === 1;

  // 1. 直接按 design_id 关联的佛山工厂排产单（命中 idx_factory_orders_design）
  let rows = conn
    .prepare(
      `SELECT fo.id, fo.rfq_no, fo.title, fo.destination_country, f.name AS factory_name, f.city AS factory_city,
              fo.stage, fo.eta_days, fo.item_count, fo.cutlist_summary, fo.updated_at
       FROM factory_orders fo
       JOIN factories f ON f.id = fo.factory_id
       WHERE fo.design_id = ? AND f.status = 'active'
       ORDER BY fo.updated_at DESC`,
    )
    .all(id) as unknown as OrderRow[];

  // 2. 若未直接关联，仅查询当前方案/房屋已显式加入（group_members）的拼单组排产单（UNION 分别命中 design_id / home_id 索引，零全表扫描）
  if (rows.length === 0) {
    const groupIds = new Set<string>();
    const memberRows = (
      homeId
        ? conn
            .prepare(
              `SELECT group_id FROM group_members WHERE design_id = ?
               UNION
               SELECT group_id FROM group_members WHERE home_id = ?`,
            )
            .all(id, homeId)
        : conn.prepare("SELECT group_id FROM group_members WHERE design_id = ?").all(id)
    ) as { group_id?: string }[];
    for (const r of memberRows) {
      if (r.group_id) groupIds.add(String(r.group_id));
    }

    if (groupIds.size > 0) {
      const ids = [...groupIds];
      const placeholders = ids.map(() => "?").join(",");
      rows = conn
        .prepare(
          `SELECT fo.id, fo.rfq_no, fo.title, fo.destination_country, f.name AS factory_name, f.city AS factory_city,
                  fo.stage, fo.eta_days, fo.item_count, fo.cutlist_summary, fo.updated_at
           FROM factory_orders fo
           JOIN factories f ON f.id = fo.factory_id
           WHERE fo.group_id IN (${placeholders}) AND f.status = 'active'
           ORDER BY fo.updated_at DESC`,
        )
        .all(...ids) as unknown as OrderRow[];
    }
  }

  // 3. 官方只读示范屋（?demo=1）回退展示佛山南海·木语整屋定制厂实时演示单，确保评委在示范屋开箱即可体验双边联动
  if (rows.length === 0 && isDemoHome) {
    rows = conn
      .prepare(
        `SELECT fo.id, fo.rfq_no, fo.title, fo.destination_country, f.name AS factory_name, f.city AS factory_city,
                fo.stage, fo.eta_days, fo.item_count, fo.cutlist_summary, fo.updated_at
         FROM factory_orders fo
         JOIN factories f ON f.id = fo.factory_id
         WHERE fo.id = 'ord_muyu_sg_01' AND f.status = 'active'
         LIMIT 1`,
      )
      .all() as unknown as OrderRow[];
  }

  const orderIds = rows.map((r) => String(r.id));

  // 弱 ETag 校验：基于匹配订单水位 + 事件水位提前命中 304 Not Modified，跳过 cutlist JSON 解析与序列化
  let evWatermark = "0:";
  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => "?").join(",");
    const wm = conn
      .prepare(
        `SELECT COUNT(*) AS n, MAX(created_at) AS latest
         FROM factory_order_events
         WHERE order_id IN (${placeholders})`,
      )
      .get(...orderIds) as { n?: number; latest?: string | null } | undefined;
    evWatermark = `${Number(wm?.n ?? 0)}:${wm?.latest ?? ""}`;
  }
  const etagInput = `${id}|${rows.map((r) => `${r.id}:${r.stage}:${r.updated_at}:${r.eta_days ?? ""}:${r.cutlist_summary ? r.cutlist_summary.length : 0}`).join(",")}|${evWatermark}`;
  const etag = `W/"fp-${crypto.createHash("sha256").update(etagInput).digest("hex").slice(0, 16)}"`;
  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "private, no-cache",
      },
    });
  }

  const eventsByOrder = new Map<string, HomeownerFactoryEvent[]>();

  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => "?").join(",");
    // 严格脱敏：绝不查询或返回 actor_user_id、username、password_hash 或任何业主 PII
    const evRows = conn
      .prepare(
        `SELECT order_id, actor_name, actor_role, from_stage, to_stage, note, photo_url, created_at
         FROM factory_order_events
         WHERE order_id IN (${placeholders})
         ORDER BY created_at DESC`,
      )
      .all(...orderIds) as Record<string, unknown>[];

    for (const e of evRows) {
      const oid = String(e.order_id);
      const list = eventsByOrder.get(oid) ?? [];
      const rawRole = typeof e.actor_role === "string" ? e.actor_role : "production";
      const toStage: FactoryOrderStage = isFactoryOrderStage(e.to_stage) ? e.to_stage : "confirmed";
      const fromStage = e.from_stage && isFactoryOrderStage(e.from_stage) ? String(e.from_stage) : null;
      const photoUrl = typeof e.photo_url === "string" && e.photo_url.trim() ? e.photo_url.trim() : undefined;
      list.push({
        actorName: e.actor_name ? String(e.actor_name) : "佛山车间",
        actorRole: ALLOWED_ROLES.has(rawRole) ? rawRole : "production",
        fromStage,
        toStage,
        note: e.note ? String(e.note) : "",
        ...(photoUrl ? { photoUrl } : {}),
        createdAt: String(e.created_at),
      });
      eventsByOrder.set(oid, list);
    }
  }

  const orders: HomeownerFactoryOrder[] = rows.map((r) => {
    const stage: FactoryOrderStage = isFactoryOrderStage(r.stage) ? r.stage : "confirmed";
    const stageIndex = FACTORY_ORDER_STAGES.indexOf(stage);
    return {
      orderId: String(r.id),
      rfqNo: r.rfq_no ? String(r.rfq_no) : null,
      title: String(r.title),
      factoryName: String(r.factory_name),
      factoryCity: r.factory_city ? String(r.factory_city) : "佛山",
      stage,
      stageLabel: stageLabelForOrder(stage, r.destination_country),
      stageIndex,
      totalStages: FACTORY_ORDER_STAGES.length,
      etaDays: r.eta_days !== null && r.eta_days !== undefined ? Number(r.eta_days) : null,
      itemCount: Number(r.item_count ?? 0),
      cutlistSummary: sanitizeCutlist(r.cutlist_summary),
      updatedAt: String(r.updated_at),
      events: eventsByOrder.get(String(r.id)) ?? [],
    };
  });

  return Response.json(
    {
      orders,
      syncedAt: new Date().toISOString(),
    },
    {
      headers: {
        ETag: etag,
        "Cache-Control": "private, no-cache",
      },
    },
  );
}
