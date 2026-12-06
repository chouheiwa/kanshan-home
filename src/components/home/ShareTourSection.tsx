"use client";

// Item #170: Share-Page & Export-Page One-Click 720° Hotspot Panorama Tour Shell.
// Strictly read-only & share-token safe (zero designId, zero private API fetches, zero login needed).

import { useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import type { CabinetSettings } from "@/lib/home/cabinet/types";
import type { SurfaceFinishesState } from "@/lib/home/surfaceBrush";
import type { ThemeMetadata } from "@/lib/home/themes/types";
import type { TilingSettings } from "@/lib/home/tiling/types";
import type { CatalogItem, Finishes, Floorplan, I18n, Lang, Placement, Units } from "@/lib/home/types";
import { PanoramaTour } from "./PanoramaTour";

const COPY = {
  heading: tr("720° Multi-Room Hotspot Tour", "720° 全屋热点漫游", "720° 全屋熱點漫遊", "720° マルチルーム体験ツアー"),
  enterImmersive: tr("Enter 720° Hotspot Tour Mode", "一键开启 720° 热点漫游模式", "一鍵開啟 720° 熱點漫遊模式", "720°ホットスポット漫遊モードへ"),
  exitImmersive: tr("Compact View", "收起全屏漫游", "收起全屏漫遊", "通常表示に戻す"),
  shareHint: tr(
    "Read-only privacy-safe showroom · No login required · Click glowing floor hotspots to tour every room",
    "只读免登录全景样板间 · 严格脱敏隐私 · 点击地面发光热点逛遍全屋",
    "只讀免登入全景樣板間 · 嚴格脫敏私隱 · 點擊地面發光熱點逛遍全屋",
    "ログイン不要・プライバシー保護済みの閲覧専用バーチャルモデルルーム",
  ),
} satisfies Record<string, I18n>;

export function ShareTourSection(props: {
  fp: Floorplan;
  placements: Placement[];
  catalog: CatalogItem[];
  finishes?: Finishes;
  surfaceFinishes?: SurfaceFinishesState;
  tiling?: TilingSettings;
  cabinets?: CabinetSettings;
  themeMeta?: ThemeMetadata;
  lang: Lang;
  units: Units;
  northDeg?: number;
  isShareMode: boolean;
}) {
  const {
    fp,
    placements,
    catalog,
    finishes,
    surfaceFinishes,
    tiling,
    cabinets,
    themeMeta,
    lang,
    units,
    northDeg,
    isShareMode,
  } = props;
  const [immersive, setImmersive] = useState(false);

  return (
    <section
      className={`ex-tour no-print${immersive ? " is-immersive" : ""}`}
      data-testid="export-panorama-tour"
      data-immersive={immersive ? "true" : "false"}
    >
      <div className="row-between" style={{ gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <div>
          <h2 style={{ margin: 0 }}>{COPY.heading[lang]}</h2>
          {isShareMode && (
            <p className="muted tiny" style={{ margin: "3px 0 0" }}>
              {COPY.shareHint[lang]}
            </p>
          )}
        </div>
        <button
          type="button"
          className={`btn-pill ${immersive ? "ghost" : "primary"} small`}
          aria-pressed={immersive}
          data-testid="share-720-mode-toggle"
          onClick={() => setImmersive((v) => !v)}
        >
          {immersive ? `✕ ${COPY.exitImmersive[lang]}` : `🌐 ${COPY.enterImmersive[lang]}`}
        </button>
      </div>
      <PanoramaTour
        fp={fp}
        placements={placements}
        catalog={catalog}
        finishes={finishes}
        surfaceFinishes={surfaceFinishes}
        tiling={tiling}
        cabinets={cabinets}
        themeMeta={themeMeta}
        lang={lang}
        units={units}
        northDeg={northDeg}
        compact={!immersive}
        initialShowAnnotations={true}
      />
    </section>
  );
}
