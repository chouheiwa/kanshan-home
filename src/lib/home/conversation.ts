import { detachCabinetRoomRefs } from "./cabinet/presets"; // Stage 3
import { detachCeilingWallRoomRefs } from "./ceilingWall/presets"; // Stage 5
import { detachOpeningRoomRefs } from "./openings/presets"; // Stage 8
import type { ChatArtifact, Design, Floorplan, ImportedFloorplan, Lang } from "./types";

const attachmentCopy = {
  en: { uploaded: "I’ve added my floor plan", sample: "Use this sample floor plan", response: "We can continue planning in this same conversation. You can ask me to furnish a room, review walls, open a panorama or draft service routes." },
  "zh-Hans": { uploaded: "我已经添加了自己的户型图", sample: "使用这个示意户型", response: "可以在这段对话里继续设计。你可以让我布置房间、核对墙体、打开全景或者生成水电走线草案。" },
  "zh-Hant": { uploaded: "我已經加咗自己嘅戶型圖", sample: "用呢個示意戶型", response: "可以喺呢段對話繼續設計。你可以叫我佈置房間、核對牆體、開全景或者出水電走線草案。" },
  ja: { uploaded: "自宅の間取り図を追加しました", sample: "このサンプル間取りを使います", response: "この会話で設計を続けられます。家具の配置、壁の確認、パノラマや給排水・電気の概略図をご依頼ください。" },
} satisfies Record<Lang, { uploaded: string; sample: string; response: string }>;

export function applyConversationPlan(d: Design, plan: Floorplan | ImportedFloorplan, record = true) {
  const replacing = !d.awaitingFloorplan;
  d.floorplanId = plan.id;
  d.floorplanRevision = (d.floorplanRevision ?? 0) + 1;
  delete d.awaitingFloorplan;
  if ("format" in plan) d.importedFloorplan = plan;
  else delete d.importedFloorplan;
  if (replacing) {
    d.placements = [];
    delete d.tiling;
    if (d.cabinets) d.cabinets = detachCabinetRoomRefs(d.cabinets); // Stage 3
    if (d.ceilingWall) { // Stage 5
      const cleaned = detachCeilingWallRoomRefs(d.ceilingWall);
      if (cleaned) d.ceilingWall = cleaned;
      else delete d.ceilingWall;
    }
    if (d.lighting?.roomOverrides) { // Stage 6
      const { roomOverrides: _ro, ...lRest } = d.lighting;
      d.lighting = lRest;
    }
    if (d.openings) d.openings = detachOpeningRoomRefs(d.openings); // Stage 8
    delete d.levels; // Stage 8
    delete d.renovation; // Stage 11
    delete d.surfaceFinishes; // Item #168
    delete d.utilityPoints;
    // 换了户型，房间相关的电路/地暖设置（空调房间、防空房、地暖指定房间）作废，其余需求保留
    if (d.electric) {
      const { acRooms: _ac, shelterRoomId: _shelter, heating, ...rest } = d.electric;
      if (heating) {
        const { rooms: _hr, ...hRest } = heating;
        d.electric = { ...rest, heating: hRest };
      } else {
        d.electric = rest;
      }
    }
    // 新户型的方向和房间都不一样：指北针重新设，家庭成员「睡哪间房」清掉
    delete d.north;
    if (d.household?.members?.some((m) => m.roomId)) d.household = { ...d.household, members: d.household.members.map(({ roomId: _r, ...m }) => m) };
  }
  if (record) {
    const copy = attachmentCopy[d.lang];
    const kind = "format" in plan ? "walls" : "design";
    d.messages.push(
      { role: "user", content: `${"format" in plan ? copy.uploaded : copy.sample} · ${plan.name[d.lang]}` },
      { role: "assistant", content: copy.response, artifacts: [chatArtifact(d, kind)] },
    );
  }
}

export function chatArtifact(d: Design, kind: ChatArtifact["kind"], roomId?: string): ChatArtifact {
  return { kind, ...(roomId ? { roomId } : {}), revision: d.floorplanRevision ?? 0 };
}

/** Deduplicate repeated chat artifact buttons emitted by multi-tool turns (e.g. add_cabinet + get_cabinet_bom). */
export function dedupeChatArtifacts(artifacts: readonly ChatArtifact[]): ChatArtifact[] {
  const seen = new Set<string>();
  const out: ChatArtifact[] = [];
  for (const a of artifacts) {
    const target = a.kind === "panorama" || a.kind === "panorama-image" ? (a.roomId ?? "") : "";
    const key = `${a.kind}:${a.revision}:${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}
