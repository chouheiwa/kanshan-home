// POST /api/factory/orders：将已回价/已采用的海外询价单或同楼盘拼单「一键转入排产订单」
// RBAC：仅限 owner（厂长/管理员）与 estimator（报价/接单员），production（生产拆单员）返回 403。
// 严格租户隔离 + 自动生成脱敏 CNC 板件清单与首条 confirmed 审计日志，绝不返回业主 PII 或 design_id。
import crypto from "node:crypto";
import { db, transaction } from "@/lib/db";
import { buildCutlistFromLines } from "@/lib/factoryAi";
import {
  getFactoryOrderForTenant,
  requireFactorySession,
} from "@/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "@/lib/home/factoryDesk";
import { object } from "@/lib/home/importPlan";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function POST(req: Request) {
  const auth = requireFactorySession(req, "canQuote");
  if (!auth.ok) return auth.response;

  const blocked = limited([LIMITS.factory, auth.session.factory.id], [LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 32 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const sourceType = body.sourceType === "group" ? "group" : "rfq";
  const rfqNo = typeof body.rfqNo === "string" ? body.rfqNo.trim() : "";
  const groupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
  const customNote = typeof body.note === "string" ? body.note.trim().slice(0, 260) : "";

  const desk = await loadAuthenticatedFactoryDesk(auth.session.factory);
  const conn = db();
  const nowIso = new Date().toISOString();

  if (sourceType === "group") {
    if (!groupId) {
      return Response.json({ error: "缺少拼单编号 groupId。" }, { status: 400 });
    }
    const group = desk.groups.find((g) => g.id === groupId);
    if (!group) {
      return Response.json({ error: "该同楼盘拼单不存在或不包含本厂款式。" }, { status: 404 });
    }

    const existing = conn
      .prepare("SELECT id FROM factory_orders WHERE factory_id = ? AND group_id = ?")
      .get(auth.session.factory.id, group.id) as { id?: string } | undefined;
    if (existing?.id) {
      const order = getFactoryOrderForTenant(auth.session.factory.id, existing.id);
      return Response.json(
        { error: "该拼单已转入排产订单，请前往排产 MES 中心查看。", existingOrderId: existing.id, order },
        { status: 409 },
      );
    }

    const destCode = /中国|大陆|国内|深圳|广州|北京|上海|杭州|成都|\bCN\b/i.test(group.dest)
      ? "CN"
      : /新加坡|SG/i.test(group.dest)
      ? "SG"
      : /日本|JP/i.test(group.dest)
      ? "JP"
      : /美|US/i.test(group.dest)
      ? "US"
      : /澳|AU/i.test(group.dest)
      ? "AU"
      : /香港|HK/i.test(group.dest)
      ? "HK"
      : "SG";

    // 解析同楼盘拼单发起户的 design_id（仅用于数据库内部双边履约关联，绝不暴露给工厂端响应）
    const grpDesignRow = conn
      .prepare(
        `SELECT gm.design_id
         FROM group_members gm
         JOIN group_orders go ON go.id = gm.group_id
         WHERE gm.group_id = ?
         ORDER BY CASE WHEN gm.home_id = go.creator_home THEN 0 ELSE 1 END, gm.joined_at ASC
         LIMIT 1`,
      )
      .get(group.id) as { design_id?: string | null } | undefined;
    const resolvedGroupDesignId = grpDesignRow?.design_id ? String(grpDesignRow.design_id) : null;

    const orderId = `ord_grp_${crypto.randomBytes(4).toString("hex")}`;
    const eventId = `ev_${crypto.randomBytes(6).toString("hex")}`;
    const title = `${destCode} · ${group.estate} ${group.households} 户拼单排产批次`;
    const amountCny = group.eval?.currentTotalCny ?? group.targetCny;
    const etaDays = group.quote?.leadDays ?? group.leadDays;
    const cutlist = buildCutlistFromLines(
      group.lines.map((l) => ({
        id: l.id,
        nameCN: l.nameCN,
        qty: l.total,
        size: l.size,
        material: l.material,
      })),
      destCode,
      `${destCode}-${group.estate.slice(0, 10)}-A/B/C户分包`,
    );
    const note =
      customNote ||
      `由 ${auth.session.user.displayName} 从同楼盘拼单（${group.households} 户，共 ${group.qty} 件）一键转入排产队列。`;

    transaction(conn, () => {
      conn
        .prepare(
          `INSERT INTO factory_orders (id, factory_id, design_id, rfq_no, group_id, title, destination_country, item_count, amount_cny, stage, eta_days, cutlist_summary, updated_at, created_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?)`,
        )
        .run(
          orderId,
          auth.session.factory.id,
          resolvedGroupDesignId,
          group.id,
          title,
          destCode,
          group.qty,
          Math.round(amountCny),
          etaDays,
          JSON.stringify(cutlist),
          nowIso,
          nowIso,
        );
      conn
        .prepare(
          `INSERT INTO factory_order_events (id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, 'confirmed', ?, ?)`,
        )
        .run(eventId, orderId, auth.session.user.id, auth.session.user.displayName, auth.session.member.role, note, nowIso);
    });

    const created = getFactoryOrderForTenant(auth.session.factory.id, orderId)!;
    return Response.json({ ok: true, order: created }, { status: 201 });
  }

  // RFQ -> Production Order
  if (!rfqNo) {
    return Response.json({ error: "缺少询价单号 rfqNo。" }, { status: 400 });
  }
  const rfq = desk.rfqs.find((r) => r.no === rfqNo);
  if (!rfq) {
    return Response.json({ error: "询价单不存在或不属于本工厂。" }, { status: 404 });
  }

  const existing = conn
    .prepare("SELECT id FROM factory_orders WHERE factory_id = ? AND rfq_no = ?")
    .get(auth.session.factory.id, rfq.no) as { id?: string } | undefined;
  if (existing?.id) {
    const order = getFactoryOrderForTenant(auth.session.factory.id, existing.id);
    return Response.json(
      { error: "该询价单已转入排产订单，请前往排产 MES 中心查看。", existingOrderId: existing.id, order },
      { status: 409 },
    );
  }

  // 从 rfq_tokens 解析真实的 design_id 并写入 factory_orders（仅用于后端双边同步，工厂端 API 响应严禁泄露 design_id）
  const rfqTokenRow = conn
    .prepare("SELECT design_id FROM rfq_tokens WHERE token = ? OR rfq_no = ? ORDER BY created_at DESC LIMIT 1")
    .get(rfq.token, rfq.no) as { design_id?: string | null } | undefined;
  const resolvedDesignId = rfqTokenRow?.design_id ? String(rfqTokenRow.design_id) : null;

  const orderId = `ord_rfq_${crypto.randomBytes(4).toString("hex")}`;
  const eventId = `ev_${crypto.randomBytes(6).toString("hex")}`;
  const destCode = rfq.market || "SG";
  const title = `${destCode} · ${rfq.estate ? `${rfq.estate} ` : ""}${rfq.no} 整屋定制排产批次`;
  const amountCny = rfq.quote?.totalCny ?? rfq.targetCny;
  const etaDays = rfq.quote?.leadDays ?? rfq.leadDays;
  const cutlist = buildCutlistFromLines(
    rfq.lines.map((l) => ({
      id: l.id,
      nameCN: l.nameCN,
      qty: l.qty,
      size: l.size,
      material: l.material,
    })),
    destCode,
    `${destCode}-${rfq.no}`,
  );
  const note =
    customNote ||
    `由 ${auth.session.user.displayName} 从询价单 ${rfq.no}（${rfq.status === "accepted" ? "业主已采用" : rfq.status === "quoted" ? "已回价" : "待回价预排产"}，共 ${rfq.qty} 件）一键转入车间排产。`;

  transaction(conn, () => {
    conn
      .prepare(
        `INSERT INTO factory_orders (id, factory_id, design_id, rfq_no, group_id, title, destination_country, item_count, amount_cny, stage, eta_days, cutlist_summary, updated_at, created_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?)`,
      )
      .run(
        orderId,
        auth.session.factory.id,
        resolvedDesignId,
        rfq.no,
        title,
        destCode,
        rfq.qty,
        Math.round(amountCny),
        etaDays,
        JSON.stringify(cutlist),
        nowIso,
        nowIso,
      );
    conn
      .prepare(
        `INSERT INTO factory_order_events (id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'confirmed', ?, ?)`,
      )
      .run(eventId, orderId, auth.session.user.id, auth.session.user.displayName, auth.session.member.role, note, nowIso);
  });

  const created = getFactoryOrderForTenant(auth.session.factory.id, orderId)!;
  return Response.json({ ok: true, order: created }, { status: 201 });
}
