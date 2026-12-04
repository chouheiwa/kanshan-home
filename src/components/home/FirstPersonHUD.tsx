"use client";

// Modern Kujiale First-Person Walkthrough HUD
// - Top-center floating bar: current room badge, concise controls hint, "抬头看吊顶 / 平视" pitch toggle, "退出漫游" button
// - Bottom-right semi-transparent 2D Floorplan Minimap (SVG) with live blue player dot + FOV cone + click-room-to-teleport
// - Bottom-left translucent circular virtual D-pad for touch / mobile walking without a keyboard
import { useEffect, useMemo, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import { roomInterior } from "@/lib/home/geometry";
import { polygonBounds } from "@/lib/home/tiling/geometry";
import type { Floorplan, I18n, Lang } from "@/lib/home/types";
import type { VirtualPadState, WalkTelemetry } from "./FirstPersonController";

const H = {
  locationPrefix: tr("Location", "当前位置", "目前位置", "現在地"),
  unknownRoom: tr("Interior", "室内", "室內", "室内"),
  shortcutHint: tr(
    "WASD Move · Drag to Look · Click Floor to Walk · ESC Exit",
    "WASD 移动 · 拖拽环顾 · 点击地面走动 · ESC 退出",
    "WASD 移動 · 拖曳環顧 · 點擊地面走動 · ESC 退出",
    "WASD 移動 · ドラッグ見渡し · 床クリック歩行 · ESC 終了",
  ),
  lookUp: tr("Look at Ceiling", "抬头看吊顶", "抬頭看吊頂", "天井を見上げる"),
  lookLevel: tr("Level View", "平视", "平視", "水平視線"),
  exitWalk: tr("Exit Walk", "退出漫游", "退出漫遊", "漫遊を終了"),
  minimapTitle: tr("Floorplan · Click room to jump", "户型小地图 · 点击房间瞬移", "戶型小地圖 · 點擊房間瞬移", "ミニマップ · 部屋クリック移動"),
  minimapShort: tr("Map", "户型图", "戶型圖", "マップ"),
  padToggle: tr("Move Pad", "方向盘", "方向盤", "移動パッド"),
  moveForward: tr("Walk forward", "前进", "前進", "前進"),
  moveBack: tr("Walk backward", "后退", "後退", "後退"),
  moveLeft: tr("Strafe left", "向左移动", "向左移動", "左移動"),
  moveRight: tr("Strafe right", "向右移动", "向右移動", "右移動"),
};

export type FirstPersonHUDProps = {
  floorplan: Floorplan;
  lang: Lang;
  telemetry: WalkTelemetry | null;
  virtualPadRef: React.MutableRefObject<VirtualPadState>;
  wakeCanvasRef: React.MutableRefObject<(() => void) | null>;
  onTeleportRoom: (roomId: string) => void;
  onToggleCeilingPitch: () => void;
  onExitWalk: () => void;
};

export function FirstPersonHUD({
  floorplan,
  lang,
  telemetry,
  virtualPadRef,
  wakeCanvasRef,
  onTeleportRoom,
  onToggleCeilingPitch,
  onExitWalk,
}: FirstPersonHUDProps) {
  const t = (x: I18n) => x[lang];
  const [minimapOpen, setMinimapOpen] = useState(true);
  const [padOpen, setPadOpen] = useState(false);
  const [activeDir, setActiveDir] = useState<"up" | "down" | "left" | "right" | null>(null);

  // Auto-adapt initial compact layout on narrow/touch viewports (390px mobile)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const isNarrow = window.innerWidth <= 768;
    const isCoarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    if (isNarrow) setMinimapOpen(false);
    if (isNarrow || isCoarse) setPadOpen(true);
  }, []);

  // Ensure virtual pad vector resets cleanly on unmount
  useEffect(() => {
    return () => {
      virtualPadRef.current.forward = 0;
      virtualPadRef.current.strafe = 0;
    };
  }, [virtualPadRef]);

  const setPadVector = (dir: "up" | "down" | "left" | "right" | null) => {
    setActiveDir(dir);
    virtualPadRef.current.forward = dir === "up" ? 1 : dir === "down" ? -1 : 0;
    virtualPadRef.current.strafe = dir === "right" ? 1 : dir === "left" ? -1 : 0;
    if (dir !== null) wakeCanvasRef.current?.();
  };

  // Compute minimap SVG viewBox and room centers once per floorplan
  const minimapGeo = useMemo(() => {
    const allPts = floorplan.rooms.flatMap((r) => r.polygon);
    const b = allPts.length ? polygonBounds(allPts) : floorplan.bounds;
    const pad = 0.65;
    const vbX = b.minX - pad;
    const vbY = b.minZ - pad;
    const vbW = Math.max(2, b.maxX - b.minX + pad * 2);
    const vbH = Math.max(2, b.maxZ - b.minZ + pad * 2);
    const span = Math.max(vbW, vbH);
    const rooms = floorplan.rooms.map((r) => ({
      room: r,
      points: r.polygon.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).join(" "),
      center: roomInterior(r.polygon),
    }));
    return { vbX, vbY, vbW, vbH, span, rooms };
  }, [floorplan]);

  const currentRoomLabel = telemetry?.roomName || floorplan.rooms[0]?.name[lang] || t(H.unknownRoom);
  const lookingUp = Boolean(telemetry?.lookingUp);

  // Build directional FOV view cone SVG path from live player telemetry
  const fovCone = useMemo(() => {
    if (!telemetry) return null;
    const px = telemetry.x;
    const pz = telemetry.z;
    // Matches FirstPersonController YXZ forward: fx = -sin(yaw), fz = -cos(yaw)
    const dirAngle = Math.atan2(-Math.cos(telemetry.yaw), -Math.sin(telemetry.yaw));
    const halfFov = 0.56; // ~32 deg half-cone
    const coneLen = Math.max(1.2, minimapGeo.span * 0.16);
    const x1 = px + Math.cos(dirAngle - halfFov) * coneLen;
    const z1 = pz + Math.sin(dirAngle - halfFov) * coneLen;
    const x2 = px + Math.cos(dirAngle + halfFov) * coneLen;
    const z2 = pz + Math.sin(dirAngle + halfFov) * coneLen;
    return {
      px,
      pz,
      path: `M ${px.toFixed(2)} ${pz.toFixed(2)} L ${x1.toFixed(2)} ${z1.toFixed(2)} A ${coneLen.toFixed(2)} ${coneLen.toFixed(2)} 0 0 1 ${x2.toFixed(2)} ${z2.toFixed(2)} Z`,
      dotR: Math.max(0.18, minimapGeo.span * 0.022),
    };
  }, [telemetry, minimapGeo.span]);

  return (
    <div className="fp-hud" data-testid="fp-hud" role="region" aria-label="First-person walkthrough controls">
      {/* Top-center compact floating badge */}
      <div className="fp-topbar">
        <div className="fp-loc-pill">
          <span className="fp-loc-dot" aria-hidden="true" />
          <span className="fp-loc-label">
            {t(H.locationPrefix)}：<b>{currentRoomLabel}</b>
          </span>
        </div>

        <span className="fp-hint" aria-hidden="true">
          {t(H.shortcutHint)}
        </span>

        <div className="fp-actions">
          <button
            type="button"
            className={`fp-btn${lookingUp ? " active" : ""}`}
            data-testid="fp-pitch-toggle"
            aria-pressed={lookingUp}
            onClick={onToggleCeilingPitch}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {lookingUp ? (
                <path d="M5 12h14" />
              ) : (
                <>
                  <path d="M12 19V5" />
                  <path d="m5 12 7-7 7 7" />
                </>
              )}
            </svg>
            <span>{lookingUp ? t(H.lookLevel) : t(H.lookUp)}</span>
          </button>

          <button
            type="button"
            className="fp-btn fp-btn-exit"
            data-testid="fp-exit-btn"
            onClick={onExitWalk}
          >
            <span>{t(H.exitWalk)}</span>
          </button>
        </div>
      </div>

      {/* Bottom-left Mobile / Touch Virtual D-Pad */}
      <div className="fp-pad-dock">
        {padOpen ? (
          <div className="fp-dpad" data-testid="fp-virtual-pad" role="group" aria-label={t(H.padToggle)}>
            <button
              type="button"
              className={`fp-dpad-btn fp-dpad-up${activeDir === "up" ? " active" : ""}`}
              aria-label={t(H.moveForward)}
              onPointerDown={(e) => { e.preventDefault(); setPadVector("up"); }}
              onPointerUp={() => setPadVector(null)}
              onPointerLeave={() => setPadVector(null)}
              onPointerCancel={() => setPadVector(null)}
            >
              ▲
            </button>
            <button
              type="button"
              className={`fp-dpad-btn fp-dpad-left${activeDir === "left" ? " active" : ""}`}
              aria-label={t(H.moveLeft)}
              onPointerDown={(e) => { e.preventDefault(); setPadVector("left"); }}
              onPointerUp={() => setPadVector(null)}
              onPointerLeave={() => setPadVector(null)}
              onPointerCancel={() => setPadVector(null)}
            >
              ◀
            </button>
            <button
              type="button"
              className="fp-dpad-center"
              title={t(H.padToggle)}
              aria-label={t(H.padToggle)}
              onClick={() => setPadOpen(false)}
            >
              •
            </button>
            <button
              type="button"
              className={`fp-dpad-btn fp-dpad-right${activeDir === "right" ? " active" : ""}`}
              aria-label={t(H.moveRight)}
              onPointerDown={(e) => { e.preventDefault(); setPadVector("right"); }}
              onPointerUp={() => setPadVector(null)}
              onPointerLeave={() => setPadVector(null)}
              onPointerCancel={() => setPadVector(null)}
            >
              ▶
            </button>
            <button
              type="button"
              className={`fp-dpad-btn fp-dpad-down${activeDir === "down" ? " active" : ""}`}
              aria-label={t(H.moveBack)}
              onPointerDown={(e) => { e.preventDefault(); setPadVector("down"); }}
              onPointerUp={() => setPadVector(null)}
              onPointerLeave={() => setPadVector(null)}
              onPointerCancel={() => setPadVector(null)}
            >
              ▼
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="fp-mini-toggle"
            data-testid="fp-pad-open-btn"
            onClick={() => setPadOpen(true)}
          >
            ✛ {t(H.padToggle)}
          </button>
        )}
      </div>

      {/* Bottom-right semi-transparent 2D Floorplan Minimap */}
      <div className={`fp-minimap-dock${minimapOpen ? " open" : " collapsed"}`} data-testid="fp-minimap">
        <div className="fp-minimap-head">
          <span className="fp-minimap-title">{minimapOpen ? t(H.minimapTitle) : t(H.minimapShort)}</span>
          <button
            type="button"
            className="fp-minimap-toggle"
            aria-expanded={minimapOpen}
            aria-label={t(H.minimapShort)}
            onClick={() => setMinimapOpen((v) => !v)}
          >
            {minimapOpen ? "–" : "+"}
          </button>
        </div>

        {minimapOpen && (
          <svg
            className="fp-minimap-svg"
            viewBox={`${minimapGeo.vbX.toFixed(2)} ${minimapGeo.vbY.toFixed(2)} ${minimapGeo.vbW.toFixed(2)} ${minimapGeo.vbH.toFixed(2)}`}
            role="img"
            aria-label={t(H.minimapTitle)}
          >
            {minimapGeo.rooms.map(({ room, points, center }) => {
              const isCurrent = telemetry?.roomId === room.id;
              return (
                <g
                  key={room.id}
                  className={`fp-mm-room${isCurrent ? " active" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-label={room.name[lang]}
                  onClick={() => onTeleportRoom(room.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onTeleportRoom(room.id);
                    }
                  }}
                >
                  <polygon
                    points={points}
                    fill={isCurrent ? "rgba(37, 99, 235, 0.16)" : "rgba(248, 250, 252, 0.92)"}
                    stroke={isCurrent ? "#2563EB" : "#64748B"}
                    strokeWidth={Math.max(0.06, minimapGeo.span * 0.008)}
                  />
                  {room.area >= 3.2 && (
                    <text
                      x={center.x}
                      y={center.z}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={Math.max(0.32, minimapGeo.span * 0.036)}
                      fontWeight={isCurrent ? "700" : "500"}
                      fill={isCurrent ? "#1D4ED8" : "#334155"}
                      style={{ pointerEvents: "none", userSelect: "none" }}
                    >
                      {room.name[lang]}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Live FOV cone + blue player dot */}
            {fovCone && (
              <g style={{ pointerEvents: "none" }}>
                <path d={fovCone.path} fill="rgba(37, 99, 235, 0.28)" />
                <circle
                  cx={fovCone.px}
                  cy={fovCone.pz}
                  r={fovCone.dotR * 1.45}
                  fill="rgba(37, 99, 235, 0.22)"
                />
                <circle
                  cx={fovCone.px}
                  cy={fovCone.pz}
                  r={fovCone.dotR}
                  fill="#2563EB"
                  stroke="#FFFFFF"
                  strokeWidth={fovCone.dotR * 0.42}
                />
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}

export default FirstPersonHUD;
