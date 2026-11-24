// 把一份设计转换成 Blender 渲染用的场景描述（JSON）。坐标仍用 three.js 约定（Y 向上、米），
// Blender 脚本里统一换算：three (x, y, z) → Blender (x, -z, y)。
import path from "node:path";
import { findItem } from "../home/catalog";
import { designFloorplan } from "../home/floorplan";
import { footprint } from "../home/layout";
import { WALL_H, doorGaps, photoCamera, wallSegments, windowFor } from "../home/geometry";
import { ceilingWallPlan } from "../home/ceilingWall"; // Stage 5
import { analyzeLighting, kelvinToHex } from "../home/lighting"; // Stage 6
import type { Design, Finishes, Pt, Room } from "../home/types";
import type { TilingMaterial, TilingPattern, WallTilingPattern } from "../home/tiling/types";

export type RenderQuality = "preview" | "final" | "panorama";

export type RenderRoomFloorTiling = {
  material: TilingMaterial;
  tileW: number;
  tileH: number;
  pattern: TilingPattern;
  groutMm: number;
  groutColor: string;
  color: string;
  originX?: number;
  originZ?: number;
  rotationDeg?: number;
};

export type RenderRoomWallTiling = {
  material: TilingMaterial;
  tileW: number;
  tileH: number;
  pattern: WallTilingPattern;
  groutMm: number;
  groutColor: string;
  color: string;
  bottomM?: number;
  topM?: number;
};

export type RenderCeilingWall = {
  slabHeightM: number;
  rooms: {
    roomId: string;
    style: string;
    dropMm: number;
    accentColor: string;
    polygon: Pt[];
    innerPolygon: Pt[];
    eyelidStepsMm: [number, number] | null;
    curtainBox: { a: Pt; b: Pt; inward: Pt; depthMm: number; dropMm: number } | null;
    coveSegments: { a: Pt; b: Pt; elevationM: number }[];
    downlights: { x: number; y: number; z: number }[];
  }[];
  featureWalls: {
    id: string;
    roomId: string;
    wallA: Pt;
    wallB: Pt;
    wallU: Pt;
    inward: Pt;
    accentColor: string;
    ledBacklight: boolean;
    panels: { s0: number; s1: number; y0: number; y1: number; role: string; color: string }[];
    slats: { s0: number; s1: number; y0: number; y1: number }[];
    moldingFrames: { s0: number; s1: number; y0: number; y1: number }[];
    floatingConsole: { s0: number; s1: number; elevationM: number; heightM: number; depthM: number; widthM: number; color: string } | null;
  }[];
};

export type RenderLighting = {
  mood: string;
  season: string;
  hour: number;
  sunVector3D: [number, number, number];
  sunColorHex: string;
  skyColorHex: string;
  isDaylight: boolean;
  altitudeDeg: number;
  sunIntensityScale: number;
  envIntensity: number;
  rooms: {
    roomId: string;
    kelvin: number;
    colorHex: string;
    totalLumens: number;
    avgLux: number;
  }[];
};

export type RenderScene = {
  output: string;
  quality: { samples: number; width: number; height: number };
  finishes?: Finishes;
  camera: { panorama?: boolean; pos: [number, number, number]; target: [number, number, number]; fovV: number };
  wallHeight: number;
  rooms: {
    id?: string;
    kind: Room["kind"];
    polygon: Pt[];
    floorTiling?: RenderRoomFloorTiling;
    wallTiling?: RenderRoomWallTiling;
  }[];
  walls: { a: Pt; b: Pt }[];
  doors: { a: Pt; b: Pt }[];
  windows: { a: Pt; b: Pt; inward: Pt; sill: number; height: number }[];
  /** 阳光照进来的方向（取被渲染房间自己的窗） */
  sunInward: Pt | null;
  /** Stage 5: optional ceiling & feature wall geometry for Cycles */
  ceilingWall?: RenderCeilingWall;
  /** Stage 6: optional dynamic solar & per-room Kelvin/lumens lighting for Cycles */
  lighting?: RenderLighting;
  items: {
    uid: string;
    shape: string;
    model: string | null; // glTF 绝对路径
    w: number;
    d: number;
    h: number;
    x: number;
    z: number;
    rot: number;
    color: string;
    material: string;
  }[];
  assets: { hdri: string; wood: string; tiles: string; woodFurniture: string };
};

const ROOT = process.cwd();

export function buildRenderScene(design: Design, roomId: string, quality: RenderQuality, output: string): RenderScene {
  const fp = designFloorplan(design);
  const room = fp.rooms.find((r) => r.id === roomId) ?? fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  // 家具轮廓：高于 1m 的（衣柜、书架）算视线遮挡；除地毯外的家具机位都不贴着站（免得前景被柜子挡住）
  const rect = (p: (typeof design.placements)[number]) => {
    const it = findItem(p.itemId)!;
    const r = footprint(it, p.x, p.z, p.rot);
    return [{ x: r.minX, z: r.minZ }, { x: r.maxX, z: r.minZ }, { x: r.maxX, z: r.maxZ }, { x: r.minX, z: r.maxZ }];
  };
  const known = design.placements.filter((p) => findItem(p.itemId));
  const tall = known.filter((p) => findItem(p.itemId)!.h >= 1.0).map(rect);
  // 高家具外扩 0.4m，机位离衣柜、书架更远一些，前景不会被一大块柜子侧板占掉
  const grow = (r: { x: number; z: number }[], k: number) => {
    const [a, , c] = [r[0], r[1], r[2]];
    return [{ x: a.x - k, z: a.z - k }, { x: c.x + k, z: a.z - k }, { x: c.x + k, z: c.z + k }, { x: a.x - k, z: c.z + k }];
  };
  const solid = known.filter((p) => findItem(p.itemId)!.shape !== "rug").map((p) => (findItem(p.itemId)!.h >= 1.0 ? grow(rect(p), 0.3) : rect(p)));
  const weighted = known.map((p) => {
    const it = findItem(p.itemId)!;
    return { x: p.x, z: p.z, area: it.shape === "rug" ? 0.3 : it.w * it.d };
  });
  const cam = photoCamera(room, weighted, [...fp.rooms.map((r) => r.polygon), ...tall], solid, tall, fp.doors);
  const windows = (design.importedFloorplan ? [] : fp.rooms)
    .filter((r) => r.kind === "living" || r.kind === "bedroom" || r.kind === "kitchen")
    .map((r) => windowFor(r, fp))
    .filter((w): w is NonNullable<typeof w> => !!w)
    .map((w) => ({ a: w.a, b: w.b, inward: w.inward, sill: w.sill, height: w.height }));
  const wallHeight = design.ceilingWall?.ceilingHeightM ?? design.electric?.ceilingH ?? WALL_H;

  // Stage 5: serialize configured ceiling & feature-wall geometry for Cycles when present
  let ceilingWall: RenderCeilingWall | undefined;
  if (design.ceilingWall) {
    const cw = ceilingWallPlan({ fp, settings: design.ceilingWall, ceilingH: wallHeight });
    ceilingWall = {
      slabHeightM: cw.slabHeightM,
      rooms: cw.rooms.map((r) => ({
        roomId: r.roomId,
        style: r.config.style,
        dropMm: r.config.dropMm,
        accentColor: r.config.accentColor ?? "#f8f6f1",
        polygon: r.polygon,
        innerPolygon: r.innerPolygon,
        eyelidStepsMm: r.eyelidStepsMm,
        curtainBox: r.curtainBox
          ? { a: r.curtainBox.a, b: r.curtainBox.b, inward: r.curtainBox.inward, depthMm: r.curtainBox.depthMm, dropMm: r.curtainBox.dropMm }
          : null,
        coveSegments: r.coveSegments.map((s) => ({ a: s.a, b: s.b, elevationM: s.elevationM })),
        downlights: r.downlights.map((d) => ({ x: d.x, y: d.y, z: d.z })),
      })),
      featureWalls: cw.featureWalls.map((fw) => ({
        id: fw.config.id,
        roomId: fw.config.roomId,
        wallA: fw.wallA,
        wallB: fw.wallB,
        wallU: fw.wallU,
        inward: fw.inward,
        accentColor: fw.config.accentColor,
        ledBacklight: Boolean(fw.config.ledBacklight),
        panels: fw.panels.map((p) => ({ s0: p.s0, s1: p.s1, y0: p.y0, y1: p.y1, role: p.role, color: p.color })),
        slats: fw.slats.map((sl) => ({ s0: sl.s0, s1: sl.s1, y0: sl.y0, y1: sl.y1 })),
        moldingFrames: fw.moldingFrames.map((mf) => ({ s0: mf.s0, s1: mf.s1, y0: mf.y0, y1: mf.y1 })),
        floatingConsole: fw.floatingConsole
          ? {
              s0: fw.floatingConsole.s0,
              s1: fw.floatingConsole.s1,
              elevationM: fw.floatingConsole.elevationM,
              heightM: fw.floatingConsole.heightM,
              depthM: fw.floatingConsole.depthM,
              widthM: fw.floatingConsole.widthM,
              color: fw.floatingConsole.color,
            }
          : null,
      })),
    };
  }

  // Stage 6: serialize lighting simulation & sun path for Cycles when present
  let lighting: RenderLighting | undefined;
  if (design.lighting) {
    const la = analyzeLighting({
      fp,
      market: design.market,
      settings: design.lighting,
      northDeg: design.north,
      household: design.household,
      finishes: design.finishes,
      placements: design.placements,
      lookup: findItem,
      ceilingH: wallHeight,
    });
    const sun = la.sunStudy.sun;
    lighting = {
      mood: la.settings.mood,
      season: la.settings.season,
      hour: la.settings.hour,
      sunVector3D: sun.sunVector3D,
      sunColorHex: sun.sunColorHex,
      skyColorHex: sun.skyColorHex,
      isDaylight: sun.isDaylight,
      altitudeDeg: sun.altitudeDeg,
      sunIntensityScale: la.preset.sunIntensityScale,
      envIntensity: la.preset.envIntensity,
      rooms: la.rooms.map((rm) => ({
        roomId: rm.roomId,
        kelvin: rm.kelvin,
        colorHex: kelvinToHex(rm.kelvin),
        totalLumens: Math.round(rm.fixtures.reduce((s, f) => s + f.lumens, 0)),
        avgLux: rm.avgLux,
      })),
    };
  }

  return {
    output,
    quality: quality === "panorama" ? { samples: 64, width: 2048, height: 1024 } : quality === "final" ? { samples: 256, width: 1920, height: 1200 } : { samples: 64, width: 1280, height: 800 },
    finishes: design.finishes,
    camera: { ...cam, panorama: quality === "panorama", fovV: room.area < 20 ? 66 : 58 }, // 小房间用更广的视角
    wallHeight,
    rooms: fp.rooms.map((r) => {
      const ft = design.tiling?.rooms?.[r.id];
      const wt = design.tiling?.walls?.[r.id];
      return {
        id: r.id,
        kind: r.kind,
        polygon: r.polygon,
        ...(ft
          ? {
              floorTiling: {
                material: ft.material,
                tileW: ft.tileW,
                tileH: ft.tileH,
                pattern: ft.pattern,
                groutMm: ft.groutMm,
                groutColor: ft.groutColor,
                color: ft.color,
                originX: ft.originX,
                originZ: ft.originZ,
                rotationDeg: ft.rotationDeg,
              },
            }
          : {}),
        ...(wt?.enabled
          ? {
              wallTiling: {
                material: wt.material,
                tileW: wt.tileW,
                tileH: wt.tileH,
                pattern: wt.pattern,
                groutMm: wt.groutMm,
                groutColor: wt.groutColor,
                color: wt.color,
                bottomM: wt.bottomM,
                topM: wt.topM,
              },
            }
          : {}),
      };
    }),
    walls: wallSegments(fp),
    doors: doorGaps(fp),
    windows,
    sunInward: design.importedFloorplan ? null : (windowFor(room, fp) ?? windows[0])?.inward ?? null,
    ...(ceilingWall ? { ceilingWall } : {}),
    ...(lighting ? { lighting } : {}),
    items: design.placements.flatMap((p) => {
      const it = findItem(p.itemId);
      if (!it) return [];
      return [
        {
          uid: p.uid,
          shape: it.shape,
          model: it.model ? path.join(ROOT, "public/models", it.model, "model.glb") : null,
          w: it.w,
          d: it.d,
          h: it.h,
          x: p.x,
          z: p.z,
          rot: p.rot,
          color: it.color,
          material: it.material,
        },
      ];
    }),
    assets: {
      hdri: path.join(ROOT, "render/hdri/sky_2k.hdr"),
      wood: path.join(ROOT, "render/textures/laminate_floor_02"),
      tiles: path.join(ROOT, "render/textures/long_white_tiles"),
      woodFurniture: path.join(ROOT, "render/textures/oak_veneer_01"),
    },
  };
}
