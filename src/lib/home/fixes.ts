// 知乎过来人经验 → 确定性一键修复建议与执行器（纯计算，前后端共用，不依赖 fs / db）。
import { CATALOG, findItem } from "./catalog";
import { CERT_KEYS, KNOCK_DOWN, computeBudget } from "./budget";
import { findMarket } from "./markets";
import { autoPlace, validate } from "./layout";
import type { CabinetSettings } from "./cabinet/types";
import { DEFAULT_ACCESS, type CatalogItem, type ComplianceIssue, type Design, type Floorplan, type I18n, type Placement } from "./types";

export type FixSuggestion = {
  key: string;
  uid: string;
  fromItemId: string;
  toItemId: string;
  toName: I18n;
  reason: I18n;
  deltaLocal: number;
  currency: string;
};

const CAT_BAD_MAT = /boucl[eé]|linen|velvet|rattan|paper cord|jute/i;
const CAT_GOOD_MAT = /scratch-resistant|tech fabric|leather|steel|solid/i;

function electricOk(it: CatalogItem, marketCode: string): boolean {
  const m = findMarket(marketCode);
  if (!m || !it.electric) return false;
  const volt = parseInt(m.voltage, 10);
  const ranges = it.electric.voltages.map((v) => v.match(/(\d+)-(\d+)/)).filter(Boolean) as RegExpMatchArray[];
  const okVolt = ranges.some((r) => volt >= +r[1] - 10 && volt <= +r[2] + 10);
  const certs = CERT_KEYS[m.code] ?? [];
  const okCert = !certs.length || it.electric.certs.some((c) => certs.includes(c));
  return okVolt && okCert;
}

function fitsAccess(it: CatalogItem, d: Design): boolean {
  if (it.shape === "rug" || KNOCK_DOWN.has(it.shape)) return true;
  const access = d.access ?? DEFAULT_ACCESS;
  const box = [it.w, it.d, it.h].map((x) => x + 0.04).sort((a, b) => a - b);
  const door = box[0] <= access.doorW && box[1] <= access.doorH;
  const diag = Math.hypot(access.liftDepth, access.liftH);
  const lift = box[0] <= access.liftDoorW && box[2] <= diag && box[1] <= Math.max(access.liftDepth, access.liftH);
  return door && lift;
}

function pickBest(from: CatalogItem, candidates: CatalogItem[]): CatalogItem | undefined {
  return candidates
    .filter((c) => c.id !== from.id && c.category === from.category)
    .sort((a, b) => {
      const sa = a.styles.filter((s) => from.styles.includes(s)).length;
      const sb = b.styles.filter((s) => from.styles.includes(s)).length;
      if (sa !== sb) return sb - sa;
      return Math.abs(a.priceCny - from.priceCny) - Math.abs(b.priceCny - from.priceCny);
    })[0];
}

export const issueKey = (c: Pick<ComplianceIssue, "kind" | "uid" | "itemId">) => `${c.kind}:${c.uid}:${c.itemId}`;

/** 为当前方案的合规/避坑项生成确定性一键替换建议（含精确到岸价差）。 */
export function suggestFixes(d: Design, issues: ComplianceIssue[]): Record<string, FixSuggestion> {
  const m = findMarket(d.market);
  if (!m || !issues.length) return {};
  const baseTotal = computeBudget(d.placements, d.market, d.quotes).totalLocal;
  const out: Record<string, FixSuggestion> = {};

  for (const issue of issues) {
    if (issue.level === "info") continue;
    const key = issueKey(issue);
    if (out[key]) continue;
    const p = d.placements.find((x) => x.uid === issue.uid);
    const from = p ? findItem(p.itemId) : findItem(issue.itemId);
    if (!p || !from) continue;

    let target: CatalogItem | undefined;
    let reason: I18n | undefined;

    if (issue.kind === "electric") {
      target = pickBest(
        from,
        CATALOG.filter((c) => electricOk(c, d.market)),
      );
      if (target) {
        reason = {
          en: `Certified for ${m.name.en} (${m.voltage}, ${m.electricCert})`,
          "zh-Hans": `换成带 ${m.electricCert} 认证、适配 ${m.voltage} 的出口版`,
          "zh-Hant": `換成帶 ${m.electricCert} 認證、適配 ${m.voltage} 的出口版`,
          ja: `${m.name.ja}仕様（${m.voltage}・${m.electricCert}認証）に交換`,
        };
      }
    } else if (issue.kind === "access") {
      target = pickBest(
        from,
        CATALOG.filter((c) => fitsAccess(c, d)),
      );
      if (target) {
        reason = {
          en: "Fits through front door and lift",
          "zh-Hans": "换成能顺利进门进电梯的尺寸",
          "zh-Hant": "換成能順利進門進電梯的尺寸",
          ja: "玄関・エレベーターを通るサイズに交換",
        };
      }
    } else if (issue.kind === "household") {
      const msg = issue.message.en.toLowerCase();
      if (/cat|scratch|claw/.test(msg) && CAT_BAD_MAT.test(from.material)) {
        target = pickBest(
          from,
          CATALOG.filter((c) => !CAT_BAD_MAT.test(c.material) && CAT_GOOD_MAT.test(c.material) && (c.seats ?? 0) >= (from.seats ?? 0)),
        );
        if (target) {
          reason = {
            en: "Scratch-resistant fabric for cats",
            "zh-Hans": "换成防猫抓耐磨面料",
            "zh-Hant": "換成防貓抓耐磨面料",
            ja: "猫の爪に強い生地に交換",
          };
        }
      } else if (/seat|armrest|65\+|older|bed.*high|sleeping height/.test(msg)) {
        const isBed = from.shape === "bed";
        const sleepsOf = (x: CatalogItem) => x.sleeps ?? (x.w >= 1.35 ? 2 : 1);
        target = pickBest(
          from,
          CATALOG.filter((c) => (c.seatH ?? 0) >= 0.45 && (isBed ? sleepsOf(c) >= sleepsOf(from) : !!c.arms && (c.seats ?? 0) >= (from.seats ?? 0))),
        );
        if (target) {
          reason = {
            en: isBed ? "Higher sleeping surface (≥45 cm) for easier standing" : "Higher seat (≥45 cm) with sturdy armrests",
            "zh-Hans": isBed ? "换成睡面 ≥45 cm 的加高床，方便起身" : "换成坐高 ≥45 cm 带扶手款，方便长者起身",
            "zh-Hant": isBed ? "換成睡面 ≥45 cm 的加高床，方便起身" : "換成坐高 ≥45 cm 帶扶手款，方便長者起身",
            ja: isBed ? "立ち上がりやすい高めのベッド（寝面45cm以上）に交換" : "立ち上がりやすい肘掛け付きハイシートに交換",
          };
        }
      }
    }

    if (!target || !reason) continue;
    const nextPlacements = d.placements.map((x) => (x.uid === p.uid ? { ...x, itemId: target!.id } : x));
    const nextTotal = computeBudget(nextPlacements, d.market, d.quotes).totalLocal;
    out[key] = {
      key,
      uid: p.uid,
      fromItemId: from.id,
      toItemId: target.id,
      toName: target.name,
      reason,
      deltaLocal: Math.round((nextTotal - baseTotal) * 100) / 100,
      currency: m.currency,
    };
  }
  return out;
}

/** 服务端执行一键替换：先尝试原位校验，放不下则在同房间重新寻找合法位置。 */
export function applyFixToPlacements(
  fp: Floorplan,
  placements: Placement[],
  uid: string,
  toItemId: string,
  cabinets?: CabinetSettings,
): { ok: true; placements: Placement[] } | { ok: false; error: string } {
  const old = placements.find((p) => p.uid === uid);
  const target = findItem(toItemId);
  if (!old || !target) return { ok: false, error: "Unknown placement or replacement item." };
  const others = placements.filter((p) => p.uid !== uid);
  const valOpts = cabinets?.items?.length ? { cabinets } : undefined;
  let next: Placement | null = { ...old, itemId: target.id };
  if (!validate(fp, others, next, valOpts).ok) {
    next = autoPlace(fp, others, old.uid, target.id, old.roomId, undefined, undefined, valOpts);
  }
  if (!next) return { ok: false, error: "The replacement item does not fit in this room." };
  return { ok: true, placements: [...others, next] };
}
