// Item #161 Wave 3: Post-Completion Indoor Air Quality (Formaldehyde HCHO / TVOC) Per-Room Tracker & Ventilation Decay Curve.
// Implements GB/T 18883-2022 national standards (HCHO <= 0.08 mg/m³, TVOC <= 0.60 mg/m³) plus strict family-with-kids target (HCHO <= 0.05 mg/m³).
import { tr } from "./electric/labels";
import { roomInterior } from "./geometry";
import type { Floorplan, I18n, Room } from "./types";

/** GB/T 18883-2022 National Standard limit for Formaldehyde (HCHO) in mg/m³ (1h avg after 12h sealed). */
export const HCHO_NATIONAL_LIMIT = 0.08;
/** Recommended stricter target for families with infants / children / pregnant mothers (mg/m³). */
export const HCHO_KIDS_TARGET = 0.05;
/** GB/T 18883-2022 National Standard limit for TVOC in mg/m³. */
export const TVOC_NATIONAL_LIMIT = 0.6;
/** Recommended stricter TVOC target for families with kids (mg/m³). */
export const TVOC_KIDS_TARGET = 0.4;

export const AIR_TEST_METHODS = ["cma_lab", "portable_meter"] as const;
export type AirTestMethod = (typeof AIR_TEST_METHODS)[number];

export type AirQualityStatus = "pass" | "caution" | "fail";
export type RoomAirStatus = AirQualityStatus | "untested";

export type AirQualityRecord = {
  id: string;
  roomId: string;
  /** Measurement date YYYY-MM-DD. */
  date: string;
  method: AirTestMethod;
  /** Formaldehyde HCHO concentration in mg/m³ (e.g. 0.042). */
  hchoMgM3: number;
  /** TVOC concentration in mg/m³ (e.g. 0.28). */
  tvocMgM3: number;
  /** Indoor temperature in °C. */
  tempC: number;
  /** Relative humidity in %. */
  humidityPct: number;
  /** Whether doors & windows were sealed for 12 hours prior to testing per GB/T 18883-2022. */
  sealed12h: boolean;
  note?: string;
};

/** Persisted per-design post-completion air quality ledger (Design.airQuality). */
export type AirQualitySettings = {
  records: AirQualityRecord[];
  ventilationStartDate?: string;
  updatedAt?: number;
};

export type RoomAirSummary = {
  roomId: string;
  roomName: I18n;
  roomKind: Room["kind"];
  status: RoomAirStatus;
  latest?: AirQualityRecord;
  recordCount: number;
  statusLabel: I18n;
  advisory: I18n;
  center3D: { x: number; y: number; z: number };
};

export type AirTrendPoint = {
  date: string;
  avgHcho: number;
  maxHcho: number;
  avgTvoc: number;
  roomCount: number;
};

export type AirQualitySummary = {
  moveInReady: boolean;
  overallStatus: RoomAirStatus;
  overallLabel: I18n;
  passRooms: number;
  cautionRooms: number;
  failRooms: number;
  untestedRooms: number;
  maxHchoMgM3: number | null;
  maxTvocMgM3: number | null;
  estimatedExtraVentDays: number;
  rooms: RoomAirSummary[];
  trend: AirTrendPoint[];
  records: AirQualityRecord[];
};

export const AIR_METHOD_LABEL: Record<AirTestMethod, I18n> = {
  cma_lab: tr("CMA Certified Lab", "CMA 权威机构检测", "CMA 權威機構檢測", "CMA公認機関測定"),
  portable_meter: tr("Portable Sensor", "便携高精度检测仪", "便攜高精度檢測儀", "携帯型測定器"),
};

export const AIR_STATUS_LABEL: Record<RoomAirStatus, I18n> = {
  pass: tr("Safe to Move In", "达标可入住", "達標可入住", "基準適合・入居可"),
  caution: tr("Borderline · Keep Ventilating", "接近临界 · 继续通风", "接近臨界 · 繼續通風", "基準付近・換気継続"),
  fail: tr("Exceeds Limit · Do Not Move In", "超标严禁入住", "超標嚴禁入住", "基準超過・入居不可"),
  untested: tr("Not Tested Yet", "待实测打卡", "待實測打卡", "未測定"),
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Classify a single HCHO / TVOC measurement against GB/T 18883-2022 & strict kids-family threshold.
 * - fail (red): HCHO > 0.08 mg/m³ OR TVOC > 0.60 mg/m³
 * - caution (amber): HCHO in (0.05, 0.08] OR TVOC in (0.40, 0.60] OR room was NOT sealed 12h
 * - pass (green): HCHO <= 0.05 mg/m³ AND TVOC <= 0.40 mg/m³ AND sealed12h === true
 */
export function classifyAirRecord(rec: Pick<AirQualityRecord, "hchoMgM3" | "tvocMgM3" | "sealed12h">): AirQualityStatus {
  if (rec.hchoMgM3 > HCHO_NATIONAL_LIMIT || rec.tvocMgM3 > TVOC_NATIONAL_LIMIT) {
    return "fail";
  }
  if (rec.hchoMgM3 > HCHO_KIDS_TARGET || rec.tvocMgM3 > TVOC_KIDS_TARGET || !rec.sealed12h) {
    return "caution";
  }
  return "pass";
}

function sanitizeRecord(raw: unknown, idx: number, validRooms?: Set<string>): AirQualityRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const roomId = typeof o.roomId === "string" && o.roomId.trim() ? o.roomId.trim().slice(0, 48) : "";
  if (!roomId || (validRooms && !validRooms.has(roomId))) return null;
  const date =
    typeof o.date === "string" && DATE_RE.test(o.date)
      ? o.date
      : new Date().toISOString().slice(0, 10);
  const method: AirTestMethod = AIR_TEST_METHODS.includes(o.method as AirTestMethod)
    ? (o.method as AirTestMethod)
    : "portable_meter";
  const hchoMgM3 =
    typeof o.hchoMgM3 === "number" && Number.isFinite(o.hchoMgM3) ? r3(clamp(o.hchoMgM3, 0, 2)) : 0.05;
  const tvocMgM3 =
    typeof o.tvocMgM3 === "number" && Number.isFinite(o.tvocMgM3) ? r3(clamp(o.tvocMgM3, 0, 5)) : 0.3;
  const tempC =
    typeof o.tempC === "number" && Number.isFinite(o.tempC) ? r2(clamp(o.tempC, 5, 45)) : 24;
  const humidityPct =
    typeof o.humidityPct === "number" && Number.isFinite(o.humidityPct) ? Math.round(clamp(o.humidityPct, 10, 95)) : 52;
  const sealed12h = typeof o.sealed12h === "boolean" ? o.sealed12h : true;
  const id =
    typeof o.id === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(o.id)
      ? o.id
      : `air-${idx + 1}`;
  const note = typeof o.note === "string" && o.note.trim() ? o.note.trim().slice(0, 120) : undefined;

  return {
    id,
    roomId,
    date,
    method,
    hchoMgM3,
    tvocMgM3,
    tempC,
    humidityPct,
    sealed12h,
    ...(note ? { note } : {}),
  };
}

/** Merge & sanitize AirQualitySettings payload for PATCH /api/designs/[id]. */
export function mergeAirQualitySettings(
  existing: AirQualitySettings | undefined,
  raw: unknown,
  fp?: Floorplan,
): AirQualitySettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid air quality configuration.");
  }
  const o = raw as Record<string, unknown>;
  const validRooms = fp ? new Set(fp.rooms.map((r) => r.id)) : undefined;

  const records = Array.isArray(o.records)
    ? o.records
        .slice(0, 120)
        .map((r, idx) => sanitizeRecord(r, idx, validRooms))
        .filter((r): r is AirQualityRecord => r !== null)
    : (existing?.records ?? []);

  const ventilationStartDate =
    typeof o.ventilationStartDate === "string" && DATE_RE.test(o.ventilationStartDate)
      ? o.ventilationStartDate
      : existing?.ventilationStartDate;

  return {
    records,
    ...(ventilationStartDate ? { ventilationStartDate } : {}),
    updatedAt: Date.now(),
  };
}

/**
 * Build realistic multi-day post-completion ventilation decay demo records for a floorplan
 * (Day 1 -> Day 15 -> Day 35 -> Day 60) so demo visitors immediately experience the 3D room badges
 * and decay curve (with most rooms reaching kids-safe green <=0.05 and one enclosed room in amber).
 */
export function buildDemoAirQualitySettings(fp: Floorplan): AirQualitySettings {
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
  const master = bedrooms[0];
  const kids = bedrooms[1] ?? bedrooms[0];
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen");

  const dates = ["2026-09-01", "2026-09-16", "2026-10-06", "2026-10-31"];
  const records: AirQualityRecord[] = [];
  let seq = 1;

  const pushSeries = (
    room: Room | undefined,
    series: [number, number, number, number][], // [hcho, tvoc, tempC, rh]
    notes: string[],
  ) => {
    if (!room) return;
    series.forEach(([hcho, tvoc, tempC, humidityPct], idx) => {
      records.push({
        id: `demo-air-${seq++}`,
        roomId: room.id,
        date: dates[idx],
        method: idx === 3 ? "cma_lab" : "portable_meter",
        hchoMgM3: hcho,
        tvocMgM3: tvoc,
        tempC,
        humidityPct,
        sealed12h: true,
        note: notes[idx],
      });
    });
  };

  pushSeries(
    living,
    [
      [0.128, 0.72, 27.5, 62],
      [0.076, 0.46, 26.0, 58],
      [0.048, 0.31, 24.5, 54],
      [0.032, 0.21, 23.0, 50],
    ],
    ["竣工首测：柜体刚安装完", "全屋对流通风第 15 天", "闷放加热 + 强排风扇第 35 天", "CMA 复检达标（有娃安全线内）"],
  );

  if (master && master.id !== living?.id) {
    pushSeries(
      master,
      [
        [0.146, 0.81, 27.2, 63],
        [0.089, 0.54, 25.8, 57],
        [0.059, 0.38, 24.2, 53],
        [0.041, 0.26, 22.8, 51],
      ],
      ["通顶衣柜进场首测超标", "衣柜门敞开+工业风扇换气", "接近有娃安全线，继续散味", "CMA 复检达标可入住"],
    );
  }

  if (kids && kids.id !== master?.id && kids.id !== living?.id) {
    pushSeries(
      kids,
      [
        [0.135, 0.76, 27.0, 61],
        [0.084, 0.51, 25.5, 58],
        [0.068, 0.43, 24.0, 55],
        [0.058, 0.36, 23.2, 52],
      ],
      ["儿童房书桌书柜首测", "持续开窗通风第 15 天", "已低于国标 0.08，距有娃 0.05 仍差一点", "接近临界：建议再通风 10–14 天后入住"],
    );
  }

  if (kitchen && kitchen.id !== living?.id) {
    pushSeries(
      kitchen,
      [
        [0.094, 0.64, 26.8, 60],
        [0.056, 0.39, 25.2, 56],
        [0.039, 0.27, 23.8, 52],
        [0.029, 0.19, 22.5, 49],
      ],
      ["橱柜安装完首测", "通风 15 天明显下降", "进入安全区间", "CMA 复检优异达标"],
    );
  }

  return {
    records,
    ventilationStartDate: dates[0],
  };
}

/**
 * Summarize per-room air quality status (with 3D room centers) and build multi-day decay trend series.
 */
export function summarizeAirQuality(
  fp: Floorplan,
  settings?: AirQualitySettings | null,
): AirQualitySummary {
  const records = [...(settings?.records ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const byRoom = new Map<string, AirQualityRecord[]>();
  for (const r of records) {
    const arr = byRoom.get(r.roomId) ?? [];
    arr.push(r);
    byRoom.set(r.roomId, arr);
  }

  const rooms: RoomAirSummary[] = fp.rooms
    .filter((r) => r.kind !== "void" && r.kind !== "stairwell")
    .map((room) => {
      const list = byRoom.get(room.id) ?? [];
      const latest = list[list.length - 1];
      const status: RoomAirStatus = latest ? classifyAirRecord(latest) : "untested";
      const ctr = roomInterior(room.polygon);

      let advisory: I18n;
      if (!latest) {
        advisory = tr(
          "Seal doors & windows for 12h at 22–26°C, then log HCHO & TVOC reading.",
          "建议室温 22–26°C 下密闭门窗 12 小时后实测录入甲醛与 TVOC。",
          "建議密閉門窗 12 小時後實測錄入甲醛與 TVOC。",
          "室温22〜26℃で12時間密閉後、ホルムアルデヒド・TVOCを測定記録してください。",
        );
      } else if (status === "fail") {
        advisory = tr(
          `Exceeds GB/T 18883-2022 limit (HCHO ${latest.hchoMgM3} > ${HCHO_NATIONAL_LIMIT} or TVOC ${latest.tvocMgM3} > ${TVOC_NATIONAL_LIMIT}). Do not move in — run cross-ventilation & cabinet-door airing.`,
          `超出国标 GB/T 18883-2022 限值（甲醛 ${latest.hchoMgM3} / TVOC ${latest.tvocMgM3} mg/m³），严禁入住！请全开柜门抽屉并加循环风扇持续排风。`,
          `超出國標限值，嚴禁入住！請全開櫃門加強對流通風。`,
          `GB/T 18883-2022基準超過（入居厳禁）。収納扉を全開し強制換気を継続してください。`,
        );
      } else if (status === "caution") {
        advisory = !latest.sealed12h
          ? tr(
              "Values look low, but room wasn't sealed 12h — retest after 12h closed per GB/T 18883-2022 before moving in with kids.",
              "数值虽不高，但本次未密闭 12 小时，建议按国标密闭 12h 复测确认后再带娃入住。",
              "本次未密閉 12 小時，建議按國標密閉 12h 複測確認。",
              "12時間密閉条件を満たしていません。密閉再測定で確認してください。",
            )
          : tr(
              `Within national 0.08 limit, but above kids-safe 0.05 target (HCHO ${latest.hchoMgM3} mg/m³) — ventilate 10–14 more days.`,
              `已低于国标 0.08，但仍高于有娃安全线 0.05（当前 ${latest.hchoMgM3} mg/m³），建议继续通风 10–14 天复检。`,
              `低於國標 0.08 但高於有娃安全線 0.05，建議繼續通風 10–14 天。`,
              `国標0.08以下ですが子育て推奨0.05超（${latest.hchoMgM3} mg/m³）。あと10〜14日換気を推奨。`,
            );
      } else {
        advisory = tr(
          `Meets strict kids-family target (HCHO ${latest.hchoMgM3} ≤ ${HCHO_KIDS_TARGET}, TVOC ${latest.tvocMgM3} ≤ ${TVOC_KIDS_TARGET} mg/m³, 12h sealed).`,
          `满足有娃家庭严苛安全线（密闭 12h 甲醛 ${latest.hchoMgM3} ≤ 0.05、TVOC ${latest.tvocMgM3} ≤ 0.40 mg/m³），可安心入住。`,
          `滿足有娃安全線（甲醛 ${latest.hchoMgM3} ≤ 0.05 mg/m³），可安心入住。`,
          `子育て推奨基準達成（HCHO ${latest.hchoMgM3} ≤ 0.05 mg/m³・12時間密閉）。入居可能です。`,
        );
      }

      return {
        roomId: room.id,
        roomName: room.name,
        roomKind: room.kind,
        status,
        latest,
        recordCount: list.length,
        statusLabel: AIR_STATUS_LABEL[status],
        advisory,
        center3D: { x: r3(ctr.x), y: 1.15, z: r3(ctr.z) },
      };
    });

  // Group records by date for SVG ventilation decay curve
  const byDate = new Map<string, AirQualityRecord[]>();
  for (const r of records) {
    const arr = byDate.get(r.date) ?? [];
    arr.push(r);
    byDate.set(r.date, arr);
  }
  const trend: AirTrendPoint[] = [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, list]) => ({
      date,
      avgHcho: r3(list.reduce((s, r) => s + r.hchoMgM3, 0) / list.length),
      maxHcho: r3(Math.max(...list.map((r) => r.hchoMgM3))),
      avgTvoc: r3(list.reduce((s, r) => s + r.tvocMgM3, 0) / list.length),
      roomCount: new Set(list.map((r) => r.roomId)).size,
    }));

  const passRooms = rooms.filter((r) => r.status === "pass").length;
  const cautionRooms = rooms.filter((r) => r.status === "caution").length;
  const failRooms = rooms.filter((r) => r.status === "fail").length;
  const untestedRooms = rooms.filter((r) => r.status === "untested").length;

  const testedLatest = rooms.map((r) => r.latest).filter((x): x is AirQualityRecord => Boolean(x));
  const maxHchoMgM3 = testedLatest.length ? r3(Math.max(...testedLatest.map((r) => r.hchoMgM3))) : null;
  const maxTvocMgM3 = testedLatest.length ? r3(Math.max(...testedLatest.map((r) => r.tvocMgM3))) : null;

  const overallStatus: RoomAirStatus =
    failRooms > 0 ? "fail" : cautionRooms > 0 ? "caution" : passRooms > 0 ? "pass" : "untested";
  const moveInReady = passRooms > 0 && failRooms === 0 && cautionRooms === 0;

  let estimatedExtraVentDays = 0;
  if (maxHchoMgM3 !== null && maxHchoMgM3 > HCHO_KIDS_TARGET) {
    estimatedExtraVentDays = Math.min(90, Math.max(7, Math.round(((maxHchoMgM3 - HCHO_KIDS_TARGET) / 0.01) * 6)));
  }

  return {
    moveInReady,
    overallStatus,
    overallLabel: AIR_STATUS_LABEL[overallStatus],
    passRooms,
    cautionRooms,
    failRooms,
    untestedRooms,
    maxHchoMgM3,
    maxTvocMgM3,
    estimatedExtraVentDays,
    rooms,
    trend,
    records,
  };
}
