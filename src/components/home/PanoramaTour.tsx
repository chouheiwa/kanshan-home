"use client";

// Stage 7: Multi-Room 720° Interactive Hotspot Panorama Tour with 2D Minimap Radar & Day/Evening toggle.
// Strictly share-token safe: pure client projection with zero private IDs or API fetches.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildWallOpenings, WALL_H } from "@/lib/home/geometry";
import { tr } from "@/lib/home/electric/labels";
import {
  buildRoomMaterialAnnotations,
  buildTourGraph,
  getTourLightingPalette,
  normDeg,
  projectHotspotToViewport,
  type TourLightingMode,
} from "@/lib/home/tour";
import type { CabinetSettings } from "@/lib/home/cabinet/types";
import type { SurfaceFinishesState } from "@/lib/home/surfaceBrush";
import type { ThemeMetadata } from "@/lib/home/themes/types";
import type { TilingSettings } from "@/lib/home/tiling/types";
import type { CatalogItem, Finishes, Floorplan, I18n, Lang, Placement, Pt, Units } from "@/lib/home/types";
import { fmtArea, fmtRoomLen } from "@/lib/home/units";

export type PanoramaTourProps = {
  fp: Floorplan;
  placements?: Placement[];
  catalog?: CatalogItem[] | Map<string, CatalogItem>;
  finishes?: Finishes;
  surfaceFinishes?: SurfaceFinishesState;
  tiling?: TilingSettings;
  cabinets?: CabinetSettings;
  themeMeta?: ThemeMetadata;
  lang: Lang;
  units: Units;
  northDeg?: number;
  initialRoomId?: string;
  onRoomChange?: (roomId: string) => void;
  compact?: boolean;
  initialShowAnnotations?: boolean;
  extraControls?: ReactNode;
  onFullscreen?: () => void;
};

const L = {
  dragHint: tr(
    "Drag to look 720° · Click glowing floor rings to walk between rooms",
    "拖拽 720° 环视 · 点击地面发光热点穿梭房间",
    "拖曳 720° 環視 · 點擊地面發光熱點穿梭房間",
    "ドラッグで720°見渡し・床のホットスポットで部屋移動",
  ),
  day: tr("Daylight", "日光白天", "日光白天", "昼光"),
  evening: tr("Evening", "温馨夜晚", "溫馨夜晚", "夜間照明"),
  annotations: tr("Material Tags", "材质与预算标注", "材質與預算標註", "素材・予算タグ"),
  minimap: tr("Minimap radar", "小地图视锥", "小地圖視錐", "ミニマップ"),
  enter: tr("Go to", "前往", "前往", "移動："),
  fullscreen: tr("Fullscreen", "全屏", "全螢幕", "全画面"),
  resetView: tr("Reset view", "回正视角", "重設視角", "視点リセット"),
  noHotspots: tr("Single room view", "单房间环视", "單房間環視", "単一ルーム表示"),
} satisfies Record<string, I18n>;

type Vec3 = { x: number; y: number; z: number };

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return [236, 231, 222];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
}

/** Project a 3D world point (x right, y up, z down/south) into 2D canvas coordinates for a camera looking along (yawDeg, pitchDeg). */
function makeCameraProjector(
  eye: Vec3,
  yawDeg: number,
  pitchDeg: number,
  fovDeg: number,
  w: number,
  h: number,
) {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  // Forward unit vector: yaw=0 -> (0,0,-1), yaw=90 -> (1,0,0)
  const fx = Math.sin(yaw) * Math.cos(pitch);
  const fy = Math.sin(pitch);
  const fz = -Math.cos(yaw) * Math.cos(pitch);
  // Right unit vector (horizontal)
  const rx = Math.cos(yaw);
  const ry = 0;
  const rz = Math.sin(yaw);
  // Up unit vector = right x forward
  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  const focal = (w * 0.5) / Math.tan(((fovDeg * 0.5) * Math.PI) / 180);

  const toCam = (p: Vec3) => {
    const dx = p.x - eye.x;
    const dy = p.y - eye.y;
    const dz = p.z - eye.z;
    return {
      cx: dx * rx + dy * ry + dz * rz,
      cy: dx * ux + dy * uy + dz * uz,
      cz: dx * fx + dy * fy + dz * fz,
    };
  };

  const projectPoly = (pts: Vec3[]): Array<{ x: number; y: number }> | null => {
    const near = 0.08;
    const camPts = pts.map(toCam);
    // Clip polygon against near plane cz >= near (Sutherland-Hodgman)
    const clipped: Array<{ cx: number; cy: number; cz: number }> = [];
    for (let i = 0; i < camPts.length; i++) {
      const a = camPts[i];
      const b = camPts[(i + 1) % camPts.length];
      const aIn = a.cz >= near;
      const bIn = b.cz >= near;
      if (aIn) clipped.push(a);
      if (aIn !== bIn) {
        const t = (near - a.cz) / (b.cz - a.cz || 1e-6);
        clipped.push({
          cx: a.cx + (b.cx - a.cx) * t,
          cy: a.cy + (b.cy - a.cy) * t,
          cz: near,
        });
      }
    }
    if (clipped.length < 3) return null;
    return clipped.map((c) => ({
      x: w * 0.5 + (c.cx / c.cz) * focal,
      y: h * 0.5 - (c.cy / c.cz) * focal,
    }));
  };

  const projectSeg = (a: Vec3, b: Vec3): [{ x: number; y: number }, { x: number; y: number }] | null => {
    const near = 0.08;
    let ca = toCam(a);
    let cb = toCam(b);
    if (ca.cz < near && cb.cz < near) return null;
    if (ca.cz < near) {
      const t = (near - ca.cz) / (cb.cz - ca.cz || 1e-6);
      ca = { cx: ca.cx + (cb.cx - ca.cx) * t, cy: ca.cy + (cb.cy - ca.cy) * t, cz: near };
    } else if (cb.cz < near) {
      const t = (near - cb.cz) / (ca.cz - cb.cz || 1e-6);
      cb = { cx: cb.cx + (ca.cx - cb.cx) * t, cy: cb.cy + (ca.cy - cb.cy) * t, cz: near };
    }
    return [
      { x: w * 0.5 + (ca.cx / ca.cz) * focal, y: h * 0.5 - (ca.cy / ca.cz) * focal },
      { x: w * 0.5 + (cb.cx / cb.cz) * focal, y: h * 0.5 - (cb.cy / cb.cz) * focal },
    ];
  };

  return { projectPoly, projectSeg, toCam };
}

function drawCanvasPoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }> | null,
  fill?: string,
  stroke?: string,
  lineWidth = 1,
) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

export function PanoramaTour({
  fp,
  placements = [],
  catalog,
  finishes,
  surfaceFinishes,
  tiling,
  cabinets,
  themeMeta,
  lang,
  units,
  northDeg = 0,
  initialRoomId,
  onRoomChange,
  compact = false,
  initialShowAnnotations = true,
  extraControls,
  onFullscreen,
}: PanoramaTourProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const catalogMap = useMemo(() => {
    if (!catalog) return new Map<string, CatalogItem>();
    return catalog instanceof Map ? catalog : new Map(catalog.map((c) => [c.id, c]));
  }, [catalog]);

  const graph = useMemo(() => buildTourGraph(fp, { placements, eyeHeightM: 1.62 }), [fp, placements]);
  const wallOpenings = useMemo(() => buildWallOpenings(fp, WALL_H), [fp]);

  const [roomId, setRoomId] = useState<string>(() =>
    initialRoomId && graph.nodeById[initialRoomId] ? initialRoomId : graph.startRoomId,
  );
  const [yawDeg, setYawDeg] = useState<number>(() => graph.nodeById[roomId]?.defaultYawDeg ?? 0);
  const [pitchDeg, setPitchDeg] = useState<number>(-4);
  const [fovDeg, setFovDeg] = useState<number>(78);
  const [lightingMode, setLightingMode] = useState<TourLightingMode>("day");
  const [showAnnotations, setShowAnnotations] = useState<boolean>(initialShowAnnotations);
  const [transitioning, setTransitioning] = useState(false);

  // Sync external initialRoomId changes cleanly
  useEffect(() => {
    if (initialRoomId && graph.nodeById[initialRoomId] && initialRoomId !== roomId) {
      setRoomId(initialRoomId);
      setYawDeg(graph.nodeById[initialRoomId].defaultYawDeg);
      setPitchDeg(-4);
    }
  }, [initialRoomId, graph.nodeById, roomId]);

  const activeNode = graph.nodeById[roomId] ?? graph.nodes[0];
  const palette = useMemo(() => getTourLightingPalette(lightingMode, themeMeta), [lightingMode, themeMeta]);
  const roomAnnotations = useMemo(
    () =>
      activeNode
        ? buildRoomMaterialAnnotations({
            fp,
            roomId: activeNode.roomId,
            placements,
            catalog: catalogMap,
            finishes,
            surfaceFinishes,
            tiling,
            cabinets,
            eyeHeightM: activeNode.eyeHeightM,
          })
        : [],
    [activeNode, fp, placements, catalogMap, finishes, surfaceFinishes, tiling, cabinets],
  );

  const teleportToRoom = useCallback(
    (nextRoomId: string, arrivalYaw?: number) => {
      const target = graph.nodeById[nextRoomId];
      if (!target) return;
      setTransitioning(true);
      setRoomId(nextRoomId);
      setYawDeg(arrivalYaw !== undefined ? arrivalYaw : target.defaultYawDeg);
      setPitchDeg(-4);
      onRoomChange?.(nextRoomId);
      setTimeout(() => setTransitioning(false), 180);
    },
    [graph.nodeById, onRoomChange],
  );

  // Pointer drag look-around
  const dragRef = useRef<{ active: boolean; x: number; y: number; yaw: number; pitch: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, x: e.clientX, y: e.clientY, yaw: yawDeg, pitch: pitchDeg };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current?.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setYawDeg(normDeg(dragRef.current.yaw - dx * 0.28));
    setPitchDeg(Math.max(-58, Math.min(58, dragRef.current.pitch + dy * 0.22)));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.active) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
    }
    dragRef.current = null;
  };

  // Real-time 720° spherical perspective room projection on HTML5 Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeNode) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(220, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Sky / Ambient backdrop
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, palette.skyTop);
    skyGrad.addColorStop(0.55, palette.skyBottom);
    skyGrad.addColorStop(1, "#4b433a");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    const eye: Vec3 = { x: activeNode.center.x, y: activeNode.eyeHeightM, z: activeNode.center.z };
    const cam = makeCameraProjector(eye, yawDeg, pitchDeg, fovDeg, w, h);

    const room = fp.rooms.find((r) => r.id === activeNode.roomId);
    const wallHex = finishes?.wallColor ?? "#f4efe6";
    const roomFloorSpec = tiling?.rooms?.[activeNode.roomId];
    const floorHex =
      roomFloorSpec?.color ??
      (finishes?.floor === "walnut" ? "#8f6346" : finishes?.floor === "tile" ? "#dfd9cf" : "#cca47a");

    // 2. Floor polygon + perspective tile/plank grid
    if (room && room.polygon.length >= 3) {
      const floor3d = room.polygon.map((p) => ({ x: p.x, y: 0, z: p.z }));
      drawCanvasPoly(ctx, cam.projectPoly(floor3d), shadeHex(floorHex, palette.floorAmbient), shadeHex(floorHex, 0.72), 1);

      // Subtle floor tile / wood plank perspective lines
      const xs = room.polygon.map((p) => p.x);
      const zs = room.polygon.map((p) => p.z);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minZ = Math.min(...zs);
      const maxZ = Math.max(...zs);
      const stepX = Math.max(0.35, Math.min(1.5, (roomFloorSpec?.tileW ?? 800) / 1000));
      const stepZ = Math.max(0.25, Math.min(1.5, (roomFloorSpec?.tileH ?? 800) / 1000));

      ctx.strokeStyle =
        lightingMode === "evening" ? "rgba(40, 30, 22, 0.24)" : "rgba(80, 68, 56, 0.18)";
      ctx.lineWidth = 0.8;
      for (let gx = Math.ceil(minX / stepX) * stepX; gx < maxX; gx += stepX) {
        const seg = cam.projectSeg({ x: gx, y: 0.002, z: minZ }, { x: gx, y: 0.002, z: maxZ });
        if (seg) {
          ctx.beginPath();
          ctx.moveTo(seg[0].x, seg[0].y);
          ctx.lineTo(seg[1].x, seg[1].y);
          ctx.stroke();
        }
      }
      for (let gz = Math.ceil(minZ / stepZ) * stepZ; gz < maxZ; gz += stepZ) {
        const seg = cam.projectSeg({ x: minX, y: 0.002, z: gz }, { x: maxX, y: 0.002, z: gz });
        if (seg) {
          ctx.beginPath();
          ctx.moveTo(seg[0].x, seg[0].y);
          ctx.lineTo(seg[1].x, seg[1].y);
          ctx.stroke();
        }
      }

      // 3. Ceiling polygon + subtle theme cove perimeter
      const ceil3d = room.polygon.map((p) => ({ x: p.x, y: WALL_H, z: p.z }));
      drawCanvasPoly(ctx, cam.projectPoly(ceil3d), palette.ceilingTint, "rgba(120, 110, 96, 0.28)", 1);
      if (themeMeta?.ceilingCoveLight) {
        const covePts = room.polygon.map((p) => ({
          x: p.x + (activeNode.center.x - p.x) * 0.14,
          y: WALL_H - 0.08,
          z: p.z + (activeNode.center.z - p.z) * 0.14,
        }));
        drawCanvasPoly(
          ctx,
          cam.projectPoly(covePts),
          undefined,
          lightingMode === "evening" ? "rgba(255, 206, 132, 0.72)" : "rgba(205, 188, 156, 0.45)",
          lightingMode === "evening" ? 2.4 : 1.2,
        );
      }
    }

    // 4. Walls sorted back-to-front (painter's algorithm) with door & window cutouts
    const drawables: Array<{ depth: number; draw: () => void }> = [];

    for (const wall of wallOpenings) {
      const ux = (wall.b.x - wall.a.x) / (wall.len || 1);
      const uz = (wall.b.z - wall.a.z) / (wall.len || 1);
      // Directional shading by wall angle for crisp architectural depth
      const angleShade = 0.88 + 0.12 * Math.cos(wall.ang * 2);
      const wallFill = shadeHex(wallHex, palette.wallAmbient * angleShade);
      const wallStroke = shadeHex(wallHex, palette.wallAmbient * 0.74);

      for (const panel of wall.panels) {
        const s0 = panel.cx + wall.len / 2 - panel.w / 2;
        const s1 = panel.cx + wall.len / 2 + panel.w / 2;
        const ax = wall.a.x + ux * s0;
        const az = wall.a.z + uz * s0;
        const bx = wall.a.x + ux * s1;
        const bz = wall.a.z + uz * s1;
        const midX = (ax + bx) / 2;
        const midZ = (az + bz) / 2;
        const depth = Math.hypot(midX - eye.x, midZ - eye.z);
        // Only draw walls reasonably close to the active room so exterior rooms don't clutter
        if (depth > 9.5) continue;

        drawables.push({
          depth,
          draw: () => {
            const poly = cam.projectPoly([
              { x: ax, y: panel.y0, z: az },
              { x: bx, y: panel.y0, z: bz },
              { x: bx, y: panel.y0 + panel.h, z: bz },
              { x: ax, y: panel.y0 + panel.h, z: az },
            ]);
            drawCanvasPoly(ctx, poly, wallFill, wallStroke, 0.8);
            // Skirting band at floor
            if (panel.y0 < 0.02 && panel.h > 0.2) {
              const skirt = cam.projectPoly([
                { x: ax, y: 0, z: az },
                { x: bx, y: 0, z: bz },
                { x: bx, y: 0.09, z: bz },
                { x: ax, y: 0.09, z: az },
              ]);
              drawCanvasPoly(ctx, skirt, shadeHex(floorHex, palette.floorAmbient * 0.85));
            }
          },
        });
      }

      // Window glass frames & door casing trims
      for (const op of wall.openings) {
        const ax = wall.a.x + ux * op.s0;
        const az = wall.a.z + uz * op.s0;
        const bx = wall.a.x + ux * op.s1;
        const bz = wall.a.z + uz * op.s1;
        const depth = Math.hypot((ax + bx) / 2 - eye.x, (az + bz) / 2 - eye.z);
        if (depth > 9.5) continue;
        drawables.push({
          depth: depth - 0.02,
          draw: () => {
            const framePoly = cam.projectPoly([
              { x: ax, y: op.bottom, z: az },
              { x: bx, y: op.bottom, z: bz },
              { x: bx, y: op.top, z: bz },
              { x: ax, y: op.top, z: az },
            ]);
            if (op.kind === "window") {
              drawCanvasPoly(
                ctx,
                framePoly,
                lightingMode === "evening" ? "rgba(25, 38, 66, 0.78)" : "rgba(184, 224, 248, 0.55)",
                "#4d5962",
                2.2,
              );
            } else {
              // Subtle dark doorway architrave outline
              drawCanvasPoly(ctx, framePoly, "rgba(26, 22, 18, 0.12)", "rgba(92, 74, 56, 0.65)", 1.8);
            }
          },
        });
      }
    }

    // 5. Furniture 3D shaded boxes inside active room
    for (const p of placements) {
      if (p.roomId !== activeNode.roomId) continue;
      const item = catalogMap.get(p.itemId);
      if (!item) continue;
      const depth = Math.hypot(p.x - eye.x, p.z - eye.z);
      const rad = (p.rot * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const hw = item.w / 2;
      const hd = item.d / 2;
      const corners: Pt[] = [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd],
        [-hw, hd],
      ].map(([lx, lz]) => ({ x: p.x + lx * cos - lz * sin, z: p.z + lx * sin + lz * cos }));

      drawables.push({
        depth,
        draw: () => {
          const topFill = shadeHex(item.color, palette.wallAmbient * 1.02);
          const sideFill = shadeHex(item.color, palette.wallAmbient * 0.82);
          const stroke = shadeHex(item.color, 0.55);
          // 4 vertical faces
          for (let i = 0; i < 4; i++) {
            const a = corners[i];
            const b = corners[(i + 1) % 4];
            const face = cam.projectPoly([
              { x: a.x, y: 0, z: a.z },
              { x: b.x, y: 0, z: b.z },
              { x: b.x, y: item.h, z: b.z },
              { x: a.x, y: item.h, z: a.z },
            ]);
            drawCanvasPoly(ctx, face, sideFill, stroke, 0.8);
          }
          // Top face
          const topFace = cam.projectPoly(corners.map((c) => ({ x: c.x, y: item.h, z: c.z })));
          drawCanvasPoly(ctx, topFace, topFill, stroke, 0.9);
        },
      });
    }

    drawables.sort((a, b) => b.depth - a.depth);
    for (const d of drawables) d.draw();

    // 6. Glowing ground-plane hotspot rings projected on y = 0.02m toward each adjacent room
    for (const hs of activeNode.hotspots) {
      const vx = activeNode.center.x - hs.doorAt.x;
      const vz = activeNode.center.z - hs.doorAt.z;
      const vLen = Math.hypot(vx, vz) || 1;
      const pull = Math.min(0.45, vLen * 0.28);
      const rx = hs.doorAt.x + (vx / vLen) * pull;
      const rz = hs.doorAt.z + (vz / vLen) * pull;
      const ringPts: Vec3[] = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ringPts.push({ x: rx + Math.cos(a) * 0.28, y: 0.02, z: rz + Math.sin(a) * 0.28 });
      }
      drawCanvasPoly(ctx, cam.projectPoly(ringPts), "rgba(56, 189, 248, 0.34)", "#38BDF8", 2.4);
    }

    // 7. Ceiling lamp glow halo (especially atmospheric in evening mode)
    const lampPt = cam.projectPoly([
      { x: activeNode.center.x - 0.18, y: WALL_H - 0.04, z: activeNode.center.z - 0.18 },
      { x: activeNode.center.x + 0.18, y: WALL_H - 0.04, z: activeNode.center.z - 0.18 },
      { x: activeNode.center.x + 0.18, y: WALL_H - 0.04, z: activeNode.center.z + 0.18 },
      { x: activeNode.center.x - 0.18, y: WALL_H - 0.04, z: activeNode.center.z + 0.18 },
    ]);
    if (lampPt) {
      const lx = lampPt.reduce((s, p) => s + p.x, 0) / lampPt.length;
      const ly = lampPt.reduce((s, p) => s + p.y, 0) / lampPt.length;
      const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 90);
      glow.addColorStop(0, `rgba(255, 240, 200, ${palette.lampGlowAlpha})`);
      glow.addColorStop(1, "rgba(255, 220, 160, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    }

    // 7. Subtle warm evening / daylight color grading overlay
    ctx.fillStyle = palette.warmOverlay;
    ctx.fillRect(0, 0, w, h);

    ctx.restore();
  }, [activeNode, yawDeg, pitchDeg, fovDeg, fp, wallOpenings, placements, catalogMap, finishes, tiling, themeMeta, palette, lightingMode]);

  // Compute minimap transform
  const miniBox = useMemo(() => {
    const pad = 0.6;
    const minX = fp.bounds.minX - pad;
    const maxX = fp.bounds.maxX + pad;
    const minZ = fp.bounds.minZ - pad;
    const maxZ = fp.bounds.maxZ + pad;
    return { minX, minZ, w: Math.max(1, maxX - minX), h: Math.max(1, maxZ - minZ) };
  }, [fp.bounds]);

  // Viewing cone path on minimap SVG
  const radarPath = useMemo(() => {
    if (!activeNode) return "";
    const r = Math.max(miniBox.w, miniBox.h) * 0.24;
    const half = fovDeg / 2;
    const a1 = ((yawDeg - half) * Math.PI) / 180;
    const a2 = ((yawDeg + half) * Math.PI) / 180;
    const cx = activeNode.center.x;
    const cz = activeNode.center.z;
    const p1x = cx + Math.sin(a1) * r;
    const p1z = cz - Math.cos(a1) * r;
    const p2x = cx + Math.sin(a2) * r;
    const p2z = cz - Math.cos(a2) * r;
    return `M ${cx} ${cz} L ${p1x} ${p1z} A ${r} ${r} 0 0 1 ${p2x} ${p2z} Z`;
  }, [activeNode, yawDeg, fovDeg, miniBox]);

  if (!activeNode) return null;

  const visibleHotspots = activeNode.hotspots
    .map((hs) => ({
      hs,
      proj: projectHotspotToViewport(hs.azimuthDeg, hs.pitchDeg, yawDeg, pitchDeg, fovDeg),
    }))
    .filter((item) => item.proj.visible);

  const visibleAnnotations = showAnnotations
    ? roomAnnotations
        .map((ann) => ({
          ann,
          proj: projectHotspotToViewport(ann.azimuthDeg, ann.pitchDeg, yawDeg, pitchDeg, fovDeg),
        }))
        .filter((item) => item.proj.visible)
    : [];

  return (
    <div
      ref={containerRef}
      className={`pano-tour${compact ? " compact" : ""}${transitioning ? " fade" : ""}`}
      data-testid="panorama-tour"
    >
      <div className="pano-topbar">
        <div className="pano-room-pills" role="tablist" aria-label="Rooms">
          {graph.nodes.map((node) => (
            <button
              key={node.roomId}
              type="button"
              role="tab"
              aria-selected={node.roomId === activeNode.roomId}
              className={`pano-pill${node.roomId === activeNode.roomId ? " on" : ""}`}
              onClick={() => teleportToRoom(node.roomId)}
            >
              {node.roomName[lang]}
            </button>
          ))}
        </div>
        <div className="pano-controls">
          {extraControls}
          <div className="pano-mode-switch" role="group" aria-label="Lighting mode">
            <button
              type="button"
              aria-pressed={lightingMode === "day"}
              onClick={() => setLightingMode("day")}
            >
              ☀ {L.day[lang]}
            </button>
            <button
              type="button"
              aria-pressed={lightingMode === "evening"}
              onClick={() => setLightingMode("evening")}
            >
              🌙 {L.evening[lang]}
            </button>
          </div>
          <button
            type="button"
            className={`pano-ctrl-btn${showAnnotations ? " is-active" : ""}`}
            aria-pressed={showAnnotations}
            data-testid="tour-annotations-toggle"
            onClick={() => setShowAnnotations((v) => !v)}
          >
            🏷 {L.annotations[lang]}
          </button>
          <button
            type="button"
            className="pano-ctrl-btn"
            onClick={() => {
              setYawDeg(activeNode.defaultYawDeg);
              setPitchDeg(-4);
              setFovDeg(78);
            }}
          >
            {L.resetView[lang]}
          </button>
          <button
            type="button"
            className="pano-ctrl-btn"
            onClick={() => {
              if (onFullscreen) {
                onFullscreen();
              } else if (document.fullscreenElement) {
                void document.exitFullscreen();
              } else {
                void containerRef.current?.requestFullscreen?.().catch(() => {});
              }
            }}
          >
            {L.fullscreen[lang]}
          </button>
        </div>
      </div>

      <div className="pano-viewport">
        <canvas
          ref={canvasRef}
          className="pano-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={(e) => {
            e.preventDefault();
            setFovDeg((f) => Math.max(55, Math.min(95, f + (e.deltaY > 0 ? 4 : -4))));
          }}
        />

        {/* Room badge + compass azimuth readout */}
        <div className="pano-hud-tl">
          <b>{activeNode.roomName[lang]}</b>
          <span>
            {fmtArea(activeNode.areaM2, units)} · {Math.round(normDeg(yawDeg + northDeg))}° ·{" "}
            {palette.colorTempK}K
          </span>
        </div>

        {/* Clickable doorway teleport hotspots projected in 3D screen space */}
        {visibleHotspots.map(({ hs, proj }) => (
          <button
            key={hs.id}
            type="button"
            className="pano-hotspot"
            style={{ left: `${proj.xPct}%`, top: `${proj.yPct}%` }}
            onClick={() => teleportToRoom(hs.toRoomId, hs.arrivalYawDeg)}
            data-testid={`tour-hotspot-${hs.toRoomId}`}
          >
            <span className="pano-hotspot-ring" aria-hidden="true" />
            <span className="pano-hotspot-label">
              → {L.enter[lang]} {hs.toRoomName[lang]} · {fmtRoomLen(hs.distanceM, units)}
            </span>
          </button>
        ))}

        {/* Item #170: Floating Material & Budget Annotation Cards projected in 720° view */}
        {visibleAnnotations.map(({ ann, proj }) => (
          <div
            key={ann.id}
            className="pano-mat-pin"
            style={{ left: `${proj.xPct}%`, top: `${proj.yPct}%` }}
            data-testid={`tour-annotation-${ann.category}`}
          >
            <span className="pano-mat-dot" style={{ background: ann.swatchHex }} />
            <div className="pano-mat-body">
              <small>{ann.badge[lang]}</small>
              <b>{ann.title[lang]}</b>
              <span>{ann.spec[lang]}</span>
            </div>
          </div>
        ))}

        {/* Quick-step adjacent room bar when user isn't facing a doorway */}
        <div className="pano-hud-bl">
          <span className="pano-hint">{L.dragHint[lang]}</span>
          {activeNode.hotspots.length > 0 && (
            <div className="pano-quick-doors">
              {activeNode.hotspots.map((hs) => (
                <button
                  key={hs.id}
                  type="button"
                  className="pano-door-chip"
                  onClick={() => teleportToRoom(hs.toRoomId, hs.arrivalYawDeg)}
                >
                  ↗ {hs.toRoomName[lang]}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Interactive 2D Minimap Radar with live viewing cone */}
        <div className="pano-minimap" aria-label={L.minimap[lang]} data-testid="tour-minimap">
          <svg viewBox={`${miniBox.minX} ${miniBox.minZ} ${miniBox.w} ${miniBox.h}`}>
            {fp.rooms.map((r) => {
              const pts = r.polygon.map((p) => `${p.x},${p.z}`).join(" ");
              const active = r.id === activeNode.roomId;
              return (
                <polygon
                  key={r.id}
                  points={pts}
                  className={active ? "mini-room active" : "mini-room"}
                  onClick={() => teleportToRoom(r.id)}
                />
              );
            })}
            {/* Live viewing cone wedge */}
            <path d={radarPath} className="mini-cone" />
            {/* Clickable room tour nodes */}
            {graph.nodes.map((node) => (
              <circle
                key={node.roomId}
                cx={node.center.x}
                cy={node.center.z}
                r={node.roomId === activeNode.roomId ? 0.34 : 0.22}
                className={node.roomId === activeNode.roomId ? "mini-dot active" : "mini-dot"}
                onClick={() => teleportToRoom(node.roomId)}
              >
                <title>{node.roomName[lang]}</title>
              </circle>
            ))}
          </svg>
        </div>
      </div>

      {/* Compact room material cards strip (floating top-right on desktop, docked strip below viewport on mobile) */}
      {showAnnotations && roomAnnotations.length > 0 && (
        <div className="pano-mat-strip" data-testid="tour-annotations-strip">
          {roomAnnotations.slice(0, 3).map((ann) => (
            <div key={ann.id} className="pano-mat-chip">
              <i style={{ background: ann.swatchHex }} />
              <div>
                <b>{ann.title[lang]}</b>
                <small>{ann.spec[lang]}</small>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
