"use client";

// Apple x Linear style 6-Tile Interactive Spotlight Bento Showcase for Homepage (/).
// 100% pure client-side interactive previews (zero backend mutations, zero auth required).
// Every card features mouse-tracking radial spotlight glow (--mx, --my) on border & surface.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Lang } from "@/lib/home/types";
import { KanshanLogo } from "./KanshanLogo";
import { KanshanMascot } from "./KanshanMascot";
import { useScrollReveal } from "./useScrollReveal";

type CeilingVariant = "double" | "floating" | "cove";

const BENTO_HEAD: Record<Lang, { eyebrow: string; title: string; lead: string; demoCta: string }> = {
  "zh-Hans": {
    eyebrow: "全链路硬核空间引擎 · 首页即可上手交互",
    title: "不止好看，每一项黑科技都能直接点开体验",
    lead: "点击切换 5GHz Wi-Fi 热力图、拖动餐桌尺码测距、切换吊顶剖面——所有能力在 3D 工作台均可真机运行。",
    demoCta: "进入完整 3D 演练",
  },
  "zh-Hant": {
    eyebrow: "全鏈路硬核空間引擎 · 首頁即可上手互動",
    title: "不止好看，每一項黑科技都能直接點開體驗",
    lead: "點擊切換 5GHz Wi-Fi 熱力圖、拖曳餐枱尺碼測距、切換吊頂剖面——所有能力在 3D 工作台均可真機運行。",
    demoCta: "進入完整 3D 演練",
  },
  en: {
    eyebrow: "Interactive Spatial Engine · Try Right Here",
    title: "Six flagship capabilities, interactive before you even enter Studio",
    lead: "Toggle 5GHz Wi-Fi dead zones, slide dining-table clearances, or inspect 3D ceiling profiles live on this page.",
    demoCta: "Launch Full 3D Demo",
  },
  ja: {
    eyebrow: "空間エンジン・インタラクティブ体験",
    title: "見た目だけじゃない。主要機能をトップページで即体験",
    lead: "5GHz Wi-Fiヒートマップ切替・ダイニング家具サイズ判定・天井断面プレビューを今すぐ操作できます。",
    demoCta: "3Dライブデモへ",
  },
};

const AI_STEPS: readonly {
  num: string;
  label: Record<Lang, string>;
  userPrompt: Record<Lang, string>;
  toolCall: string;
  aiReply: Record<Lang, string>;
}[] = [
  {
    num: "01",
    label: { "zh-Hans": "毛坯空房", "zh-Hant": "毛坯空房", en: "Bare Shell", ja: "毛坯空室" },
    userPrompt: {
      "zh-Hans": "「这是我家 95㎡ 四房毛坯，帮我按三代同堂重做动线」",
      "zh-Hant": "「呢間係我家 95㎡ 四房毛坯，幫我按三代同堂重做動線」",
      en: "\"Here is my 95m² bare shell — plan a multi-gen family layout\"",
      ja: "「95㎡の空室です。三世代家族向けの動線を設計して」",
    },
    toolCall: 'parse_floorplan("95m² · 6 zones")',
    aiReply: {
      "zh-Hans": "已识别 6 房间真实净高 2.8m，准备进入全屋硬装打底。",
      "zh-Hant": "已識別 6 房間真實淨高 2.8m，準備進入全屋硬裝打底。",
      en: "6 rooms reconstructed at 2.8m ceiling height. Ready for hard finishes.",
      ja: "6部屋・天井高2.8mを正確に3D化しました。",
    },
  },
  {
    num: "02",
    label: { "zh-Hans": "硬装吊顶", "zh-Hant": "硬裝吊頂", en: "Ceilings", ja: "硬装天井" },
    userPrompt: {
      "zh-Hans": "「全屋原木奶油风，客厅做悬浮吊顶加 3000K 洗墙灯带」",
      "zh-Hant": "「全屋原木奶油風，客廳做懸浮吊頂加 3000K 洗牆燈帶」",
      en: "\"Apply Cream Oak palette with floating cove ceiling & 3000K wash\"",
      ja: "「クリームオーク調にして、浮遊天井＋3000K間接照明を入れて」",
    },
    toolCall: 'set_ceiling("floating", 3000K)',
    aiReply: {
      "zh-Hans": "悬浮顶立体剖面与柔光大砖通铺已生成，抬头可见灯槽层次。",
      "zh-Hant": "懸浮頂立體剖面與柔光大磚通鋪已生成，抬頭可見燈槽層次。",
      en: "Floating ceiling cross-section & seamless tiles applied.",
      ja: "浮遊天井の立体断面と大判タイルを生成しました。",
    },
  },
  {
    num: "03",
    label: { "zh-Hans": "双卫厨房", "zh-Hant": "雙衛廚房", en: "Bath & Kitchen", ja: "水回り＆家具" },
    userPrompt: {
      "zh-Hans": "「补齐双卫干湿分离、L 型橱柜和 39 件零穿模家具」",
      "zh-Hant": "「補齊雙衛乾濕分離、L 型廚櫃與 39 件零穿模傢俬」",
      en: "\"Stage dual wet-dry bathrooms, L-kitchen & 39 zero-clip furnishings\"",
      ja: "「2浴室・L型キッチンと39点の家具をゼロ干渉で配置して」",
    },
    toolCall: "auto_furnish(39 pcs · 0 collisions)",
    aiReply: {
      "zh-Hans": "39 件软装与厨卫洁具落地，四向过道净距全部 ≥ 85cm。",
      "zh-Hant": "39 件軟裝與廚衛潔具落地，四向過道淨距全部 ≥ 85cm。",
      en: "39 fixtures placed cleanly with ≥85cm ergonomic walkways.",
      ja: "39点を配置完了。通路幅はすべて85cm以上を確保。",
    },
  },
  {
    num: "04",
    label: { "zh-Hans": "水电风水", "zh-Hant": "水電風水", en: "MEP & Fengshui", ja: "水電＆風水" },
    userPrompt: {
      "zh-Hans": "「一键校核 5 地水电走管、5GHz Wi-Fi 覆盖和 11 条格局风水」",
      "zh-Hant": "「一鍵校核 5 地水電走管、5GHz Wi-Fi 覆蓋與 11 條格局風水」",
      en: "\"Audit 5-region MEP routing, 5GHz Wi-Fi & 11 spatial Fengshui rules\"",
      ja: "「5地域水電・5GHz Wi-Fi・11項目の空間風水を検証して」",
    },
    toolCall: 'audit_mep_wifi_fengshui("SG PUB/EMA")',
    aiReply: {
      "zh-Hans": "水走顶电走地 X 光透视就绪，AC+AP 方案 5GHz 覆盖达 100%。",
      "zh-Hant": "水走頂電走地 X 光透視就緒，AC+AP 方案 5GHz 覆蓋達 100%。",
      en: "3D MEP X-Ray verified & AC+PoE AP hits 100% 5GHz coverage.",
      ja: "3D配管透視＆AC+PoE APで5GHz 100%カバーを達成。",
    },
  },
  {
    num: "05",
    label: { "zh-Hans": "佛山算账", "zh-Hant": "佛山算賬", en: "Foshan Direct", ja: "仏山直採見積" },
    userPrompt: {
      "zh-Hans": "「出佛山工厂 CNC 拆单和 40HQ 到岸总价，对比海外本地报价」",
      "zh-Hant": "「出佛山工廠 CNC 拆單與 40HQ 到岸總價，對比海外本地報價」",
      en: "\"Generate Foshan CNC cut-list & 40HQ landed cost vs local retail\"",
      ja: "「仏山工場のCNC板取りと40HQ到着総額を現地相場と比較して」",
    },
    toolCall: 'cost_estimate("40HQ · 9% GST")',
    aiReply: {
      "zh-Hans": "到岸总价 SGD 15,800（含海运税费），比本地零售立省 44%！",
      "zh-Hant": "到岸總價 SGD 15,800（含海運稅費），比本地零售立省 44%！",
      en: "Landed total SGD 15,800 incl. sea freight & GST — 44% saved!",
      ja: "海上輸送・税込 SGD 15,800、現地相場より44%節約！",
    },
  },
  {
    num: "06",
    label: { "zh-Hans": "全屋视频", "zh-Hant": "全屋影片", en: "Whole-House", ja: "全室動画" },
    userPrompt: {
      "zh-Hans": "「用 MiniMax-H3-Image 渲电影实景图，再一键生成全屋多空间实景漫游视频」",
      "zh-Hant": "「用 MiniMax-H3-Image 渲電影實景圖，再一鍵生成全屋多空間實景漫遊影片」",
      en: "\"Render a MiniMax-H3-Image photoreal still & whole-house multi-room walkthrough video\"",
      ja: "「MiniMax-H3-Imageで実写パース化し、MiniMax-H3で全室実景漫遊動画を生成して」",
    },
    toolCall: 'minimax_h3_tour("FL2VA-Chain", "fl2v_chain")',
    aiReply: {
      "zh-Hans": "100% 锁定 3D 几何直出电影实景图 + 首尾帧无缝串联全屋漫游视频！",
      "zh-Hant": "100% 鎖定 3D 幾何直出電影實景圖 + 首尾幀無縫串聯全屋漫遊影片！",
      en: "100% 3D-locked 1536×896 still + seamless FL2VA first-last-frame whole-house tour!",
      ja: "3D幾何100%ロックで1536×896実写＆FL2VA首尾無縫連結の全室動画を生成！",
    },
  },
];

function computeTableFit(lengthCm: number, lang: Lang) {
  // Dining alcove width = 320cm; both left & right walkways share (320 - lengthCm) / 2
  const clearanceCm = Math.round((320 - lengthCm) / 2);
  if (lengthCm <= 170) {
    return {
      tone: "ok" as const,
      score: 100,
      clearanceCm,
      badge:
        lang === "en"
          ? "100/100 Golden Fit"
          : lang === "ja"
            ? "100点 黄金サイズ"
            : lang === "zh-Hant"
              ? "100分 黃金尺碼"
              : "100分 黄金尺码",
      hint:
        lang === "en"
          ? `Walkway ${clearanceCm}cm each side · chairs pull out effortlessly`
          : lang === "ja"
            ? `両側通路 ${clearanceCm}cm · 椅子の出し引きも快適`
            : lang === "zh-Hant"
              ? `雙側過道 ${clearanceCm}cm · 拉椅通行從容不迫`
              : `双侧过道 ${clearanceCm}cm · 拉椅通行从容不迫`,
    };
  }
  if (lengthCm <= 195) {
    return {
      tone: "warn" as const,
      score: 74,
      clearanceCm,
      badge:
        lang === "en"
          ? "74/100 Tight Fit"
          : lang === "ja"
            ? "74点 やや窮屈"
            : lang === "zh-Hant"
              ? "74分 略顯局促"
              : "74分 略显局促",
      hint:
        lang === "en"
          ? `Walkway ${clearanceCm}cm · slightly tight when seated`
          : lang === "ja"
            ? `両側通路 ${clearanceCm}cm · 着席時はややタイト`
            : lang === "zh-Hant"
              ? `雙側過道 ${clearanceCm}cm · 有人入座時通行偏窄`
              : `双侧过道 ${clearanceCm}cm · 有人入座时通行偏窄`,
    };
  }
  return {
    tone: "risk" as const,
    score: 29,
    clearanceCm,
    badge:
      lang === "en"
        ? "29/100 Collision Risk"
        : lang === "ja"
          ? "29点 干渉警告"
          : lang === "zh-Hant"
            ? "29分 超尺碰撞"
            : "29分 超尺碰撞",
    hint:
      lang === "en"
        ? `Only ${clearanceCm}cm clearance · blocks chair pull-out!`
        : lang === "ja"
          ? `通路わずか ${clearanceCm}cm · 椅子が壁に干渉します`
          : lang === "zh-Hant"
            ? `過道僅剩 ${clearanceCm}cm · 餐椅無法正常拉出！`
            : `过道仅剩 ${clearanceCm}cm · 餐椅无法正常拉出！`,
  };
}

const CEILING_SPECS: Record<
  CeilingVariant,
  {
    label: Record<Lang, string>;
    drop: string;
    note: Record<Lang, string>;
  }
> = {
  double: {
    label: { "zh-Hans": "双眼皮", "zh-Hant": "雙眼皮", en: "Double Trim", ja: "二段モール" },
    drop: "18cm + 3cm 错层",
    note: {
      "zh-Hans": "极简防积灰 · 保留 2.75m 极致层高",
      "zh-Hant": "極簡防積灰 · 保留 2.75m 極致層高",
      en: "Dust-free stepped trim · keeps 2.75m headroom",
      ja: "ホコリ知らずの二段仕上げ・2.75m天井高を維持",
    },
  },
  floating: {
    label: { "zh-Hans": "悬浮顶", "zh-Hant": "懸浮頂", en: "Floating Cove", ja: "浮遊天井" },
    drop: "20cm 边槽 + 3000K 洗墙",
    note: {
      "zh-Hans": "四周隐形洗墙灯带 · 空间纵深感翻倍",
      "zh-Hant": "四周隱形洗牆燈帶 · 空間縱深感翻倍",
      en: "Perimeter 3000K wash · doubles visual depth",
      ja: "全周3000K間接光で空間に圧倒的な奥行き",
    },
  },
  cove: {
    label: { "zh-Hans": "回型灯槽", "zh-Hant": "回型燈槽", en: "Recessed Ring", ja: "折上げ灯槽" },
    drop: "26cm 内凹 + 主灯无眩光",
    note: {
      "zh-Hans": "隐藏中央空调风口 · 柔和漫反射照明",
      "zh-Hant": "隱藏中央空調風口 · 柔和漫反射照明",
      en: "Conceals ducted AC · soft indirect glow",
      ja: "ダクト空調を隠し柔らかな間接照明を実現",
    },
  },
};

function handleSpotlightMove(e: ReactPointerEvent<HTMLElement>) {
  if (e.pointerType === "touch") return;
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${(e.clientX - rect.left).toFixed(1)}px`);
  el.style.setProperty("--my", `${(e.clientY - rect.top).toFixed(1)}px`);
}

export function HeroBentoShowcase({
  lang,
  reducedMotion = false,
  onLaunchDemo,
}: {
  lang: Lang;
  reducedMotion?: boolean;
  onLaunchDemo?: () => void;
}) {
  const reveal = useScrollReveal<HTMLElement>({ threshold: 0.08, fallbackMs: 900 });

  // Tile A: live cycling 5-turn AI chat preview
  const [aiStep, setAiStep] = useState(1);
  const [aiPaused, setAiPaused] = useState(false);

  // Tile B: live clickable Wi-Fi heatmap toggle (default: AC+PoE vs Single Router)
  const [wifiMode, setWifiMode] = useState<"single" | "poe">("single");

  // Tile C: live interactive dining-table sizer slider (120cm -> 220cm)
  const [tableLen, setTableLen] = useState(160);

  // Tile D: live interactive ceiling profile chips
  const [ceilingStyle, setCeilingStyle] = useState<CeilingVariant>("floating");

  // Tile F: scroll-triggered count-up for Foshan savings bars
  const [foshanProgress, setFoshanProgress] = useState(reducedMotion ? 1 : 0);
  const foshanAnimatedRef = useRef(false);

  useEffect(() => {
    if (reducedMotion || aiPaused) return;
    const timer = window.setInterval(() => {
      setAiStep((prev) => (prev + 1) % AI_STEPS.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [reducedMotion, aiPaused]);

  useEffect(() => {
    if (reducedMotion) {
      setFoshanProgress(1);
      return;
    }
    if (!reveal.visible || foshanAnimatedRef.current) return;
    foshanAnimatedRef.current = true;
    const duration = 950;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setFoshanProgress(eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else setFoshanProgress(1);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reveal.visible, reducedMotion]);

  const head = BENTO_HEAD[lang];
  const currentAi = AI_STEPS[aiStep] ?? AI_STEPS[0];
  const fit = computeTableFit(tableLen, lang);
  const ceilSpec = CEILING_SPECS[ceilingStyle];

  // Count-up values for Tile F
  const localCost = Math.round(28400 * foshanProgress);
  const foshanCost = Math.round(15800 * foshanProgress);
  const savedAmt = Math.max(0, localCost - foshanCost);
  const savedPct = Math.round(44 * foshanProgress);

  // Table geometry inside 260x132 blueprint SVG (room inner box: x=18..242 => 224px = 320cm => 0.7 px/cm)
  const tablePxW = Math.round(tableLen * 0.7);
  const tableX = Math.round(130 - tablePxW / 2);
  const tableY = 44;
  const tableH = 44;

  return (
    <section
      id="bento"
      ref={reveal.ref}
      className={`kh-bento-band kh-reveal${reveal.visible ? " is-visible" : ""}`}
      aria-labelledby="bento-h"
      data-testid="hero-bento-showcase"
    >
      <div className="kh-container">
        <div className="kh-bento-head">
          <div>
            <span className="kh-bento-eyebrow">
              <KanshanLogo size={16} variant="badge" />
              <span>{head.eyebrow}</span>
            </span>
            <h2 id="bento-h">{head.title}</h2>
            <p>{head.lead}</p>
          </div>
          {onLaunchDemo && (
            <button type="button" className="kh-bento-head-cta" onClick={onLaunchDemo}>
              <span>{head.demoCta}</span>
              <span aria-hidden="true">→</span>
            </button>
          )}
        </div>

        <div className="kh-bento-grid">
          {/* ── Tile A (span 7): 6 轮对话式 AI 造家 ── */}
          <article
            className="kh-bento-card kh-bento-a kh-reveal-card"
            style={{ transitionDelay: "0ms" }}
            onPointerMove={handleSpotlightMove}
            onMouseEnter={() => setAiPaused(true)}
            onMouseLeave={() => setAiPaused(false)}
            data-testid="bento-tile-ai"
          >
            <div className="kh-bento-card-head">
              <div>
                <span className="kh-bento-kicker">01 · CONVERSATIONAL 3D AGENT</span>
                <h3>
                  {lang === "en"
                    ? "6-Turn Conversational AI Home Builder"
                    : lang === "ja"
                      ? "6ターン対話式 AI 3Dホーム生成"
                      : lang === "zh-Hant"
                        ? "6 輪對話式 AI 造家"
                        : "6 轮对话式 AI 造家"}
                </h3>
              </div>
              <span className="kh-bento-live-pill">
                <i className="kh-radar-dot cyan" aria-hidden="true" />
                <span>Turn {aiStep + 1} / {AI_STEPS.length}</span>
              </span>
            </div>

            {/* Glowing step progress connector */}
            <div className="kh-bento-ai-steps" role="tablist" aria-label="AI 6-turn steps">
              <span
                className="kh-bento-ai-progress"
                style={{ width: `${(aiStep / (AI_STEPS.length - 1)) * 100}%` }}
                aria-hidden="true"
              />
              {AI_STEPS.map((st, idx) => (
                <button
                  key={st.num}
                  type="button"
                  role="tab"
                  aria-selected={idx === aiStep}
                  className={`kh-bento-step-chip${idx === aiStep ? " is-active" : ""}${idx < aiStep ? " is-done" : ""}`}
                  onClick={() => {
                    setAiStep(idx);
                    setAiPaused(true);
                  }}
                >
                  <b>{st.num}</b>
                  <span>{st.label[lang]}</span>
                </button>
              ))}
            </div>

            {/* Live animated chat preview with Official 3D Liu Kanshan (laptop) */}
            <div className="kh-bento-chat-stage" key={`${lang}-${aiStep}`}>
              <div className="kh-bento-chat-user">
                <span className="kh-bento-chat-tag">{lang === "en" ? "Owner" : "业主"}</span>
                <p>{currentAi.userPrompt[lang]}</p>
              </div>
              <div className="kh-bento-chat-ai">
                <div className="kh-bento-mascot-ring">
                  <KanshanMascot
                    variant="avatar"
                    action="laptop"
                    size={46}
                    alt="刘看山抱小鱼电脑"
                  />
                </div>
                <div className="kh-bento-chat-ai-body">
                  <div className="kh-bento-tool-pill">
                    <span className="kh-bento-tool-dot" aria-hidden="true" />
                    <code>{currentAi.toolCall}</code>
                    <span className="kh-thinking-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>
                  <p>{currentAi.aiReply[lang]}</p>
                </div>
              </div>
            </div>
          </article>

          {/* ── Tile B (span 5, Interactive!): 3D 5GHz Wi-Fi 信号热力图 ── */}
          <article
            className="kh-bento-card kh-bento-b kh-reveal-card"
            style={{ transitionDelay: "70ms" }}
            onPointerMove={handleSpotlightMove}
            data-testid="bento-tile-wifi"
          >
            <div className="kh-bento-card-head">
              <div>
                <span className="kh-bento-kicker">02 · LIVE INTERACTIVE WIDGET</span>
                <h3>
                  {lang === "en"
                    ? "3D 5GHz Wi-Fi Signal Heatmap"
                    : lang === "ja"
                      ? "3D 5GHz Wi-Fi ヒートマップ"
                      : lang === "zh-Hant"
                        ? "3D 5GHz Wi-Fi 訊號熱力圖"
                        : "3D 5GHz Wi-Fi 信号热力图"}
                </h3>
              </div>
            </div>

            {/* Clickable topology toggle */}
            <div className="kh-bento-seg" role="group" aria-label="Wi-Fi topology preview" data-testid="bento-wifi-toggle">
              <button
                type="button"
                className={wifiMode === "single" ? "is-active is-warn" : ""}
                aria-pressed={wifiMode === "single"}
                data-testid="bento-wifi-single"
                onClick={() => setWifiMode("single")}
              >
                {lang === "en" ? "1 Router · 77% · 4 Dead" : "单主路由 77% · 4 死角"}
              </button>
              <button
                type="button"
                className={wifiMode === "poe" ? "is-active is-ok" : ""}
                aria-pressed={wifiMode === "poe"}
                data-testid="bento-wifi-poe"
                onClick={() => setWifiMode("poe")}
              >
                {lang === "en" ? "AC+PoE AP · 100% · 0 Dead" : "AC+PoE AP 100% · 0 死角"}
              </button>
            </div>

            {/* Interactive SVG Mini Floorplan Heatmap */}
            <div className={`kh-bento-wifi-map is-${wifiMode}`}>
              <svg viewBox="0 0 280 128" className="kh-bento-svg" role="img" aria-label="5GHz Wi-Fi heatmap floorplan">
                <defs>
                  <radialGradient id="wf-hot-green" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.88" />
                    <stop offset="55%" stopColor="#34D399" stopOpacity="0.44" />
                    <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id="wf-mid-amber" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.62" />
                    <stop offset="65%" stopColor="#F59E0B" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id="wf-dead-red" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#EF4444" stopOpacity="0.72" />
                    <stop offset="60%" stopColor="#DC2626" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
                  </radialGradient>
                </defs>

                {/* Base apartment plate */}
                <rect x="8" y="8" width="264" height="112" rx="10" fill="rgba(15, 23, 42, 0.72)" stroke="rgba(148, 163, 184, 0.25)" strokeWidth="1.2" />

                {/* Silky Crossfading Dual-Layer Heatmap (single router <-> AC+PoE AP) */}
                <g className={`kh-wifi-layer${wifiMode === "single" ? " is-shown" : ""}`}>
                  <ellipse cx="78" cy="64" rx="76" ry="56" fill="url(#wf-hot-green)" />
                  <ellipse cx="152" cy="64" rx="54" ry="48" fill="url(#wf-mid-amber)" />
                  <ellipse cx="226" cy="36" rx="46" ry="30" fill="url(#wf-dead-red)" />
                  <ellipse cx="226" cy="92" rx="46" ry="30" fill="url(#wf-dead-red)" />
                  <circle cx="226" cy="36" r="10" fill="none" stroke="#F87171" strokeWidth="1" className="kh-wifi-ripple delay-1" />
                  <circle cx="226" cy="92" r="10" fill="none" stroke="#F87171" strokeWidth="1" className="kh-wifi-ripple delay-2" />
                </g>
                <g className={`kh-wifi-layer${wifiMode === "poe" ? " is-shown" : ""}`}>
                  <ellipse cx="72" cy="64" rx="82" ry="62" fill="url(#wf-hot-green)" />
                  <ellipse cx="164" cy="40" rx="76" ry="52" fill="url(#wf-hot-green)" />
                  <ellipse cx="218" cy="86" rx="74" ry="52" fill="url(#wf-hot-green)" />
                </g>

                {/* Interior partition walls (240mm concrete attenuating 5GHz) */}
                <g stroke="rgba(226, 232, 240, 0.45)" strokeWidth="1.6" fill="none">
                  <line x1="138" y1="8" x2="138" y2="48" />
                  <line x1="138" y1="74" x2="138" y2="120" />
                  <line x1="138" y1="64" x2="272" y2="64" />
                  <line x1="208" y1="8" x2="208" y2="64" />
                </g>

                {/* Room labels + live dBm badges */}
                <g fontSize="8.5" fontWeight="600" fill="#E2E8F0">
                  <text x="20" y="24">{lang === "en" ? "Living" : "客餐厅"}</text>
                  <text x="148" y="24">{lang === "en" ? "Master" : "主卧"}</text>
                  <text x="218" y="24">{lang === "en" ? "Bath" : "主卫"}</text>
                  <text x="148" y="80">{lang === "en" ? "Bed 2" : "次卧"}</text>
                  <text x="218" y="80">{lang === "en" ? "Study" : "书房"}</text>
                </g>

                <g fontSize="8.5" fontWeight="700" fontFamily="monospace">
                  <text x="20" y="109" fill="#6EE7B7">-42 dBm</text>
                  <text x="148" y="54" fill={wifiMode === "poe" ? "#6EE7B7" : "#FCD34D"}>
                    {wifiMode === "poe" ? "-48 dBm" : "-65 dBm"}
                  </text>
                  <text x="218" y="54" fill={wifiMode === "poe" ? "#6EE7B7" : "#FCA5A5"}>
                    {wifiMode === "poe" ? "-55 dBm" : "-81 dBm"}
                  </text>
                  <text x="218" y="109" fill={wifiMode === "poe" ? "#6EE7B7" : "#FCA5A5"}>
                    {wifiMode === "poe" ? "-51 dBm" : "-79 dBm"}
                  </text>
                </g>

                {/* AP / Router nodes with concentric dual-ring pulsing radar ripples */}
                <g>
                  <circle cx="72" cy="64" r="11" fill="none" stroke="#38BDF8" strokeWidth="1.2" className="kh-wifi-ripple" />
                  <circle cx="72" cy="64" r="11" fill="none" stroke="#38BDF8" strokeWidth="0.9" className="kh-wifi-ripple delay-1" />
                  <circle cx="72" cy="64" r="4.5" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="1.4" />
                </g>
                <g className={`kh-wifi-layer${wifiMode === "poe" ? " is-shown" : ""}`}>
                  <circle cx="174" cy="36" r="11" fill="none" stroke="#34D399" strokeWidth="1.2" className="kh-wifi-ripple delay-1" />
                  <circle cx="174" cy="36" r="11" fill="none" stroke="#34D399" strokeWidth="0.9" className="kh-wifi-ripple delay-2" />
                  <circle cx="174" cy="36" r="4.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.4" />
                  <circle cx="218" cy="92" r="11" fill="none" stroke="#34D399" strokeWidth="1.2" className="kh-wifi-ripple delay-2" />
                  <circle cx="218" cy="92" r="11" fill="none" stroke="#34D399" strokeWidth="0.9" className="kh-wifi-ripple" />
                  <circle cx="218" cy="92" r="4.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.4" />
                </g>
              </svg>
            </div>
          </article>

          {/* ── Tile C (span 6, Interactive!): 自由家具卖场尺码模拟器 ── */}
          <article
            className="kh-bento-card kh-bento-c kh-reveal-card"
            style={{ transitionDelay: "140ms" }}
            onPointerMove={handleSpotlightMove}
            data-testid="bento-tile-sizer"
          >
            <div className="kh-bento-card-head">
              <div>
                <span className="kh-bento-kicker">03 · INTERACTIVE CLEARANCE ENGINE</span>
                <h3>
                  {lang === "en"
                    ? "Interactive Furniture Sizer Simulator"
                    : lang === "ja"
                      ? "自由サイズ・家具＆通路幅シミュレーター"
                      : lang === "zh-Hant"
                        ? "自由傢俬賣場尺碼模擬器"
                        : "自由家具卖场尺码模拟器"}
                </h3>
              </div>
              <span className={`kh-bento-score-pill is-${fit.tone}`} data-testid="bento-sizer-score">
                <i className={`kh-score-dot is-${fit.tone}`} aria-hidden="true" />
                <span>{fit.badge}</span>
              </span>
            </div>

            {/* Interactive top-down room + scaling dining table + 4 chairs */}
            <div className={`kh-bento-sizer-stage is-${fit.tone}`}>
              <svg viewBox="0 0 260 132" className="kh-bento-svg" role="img" aria-label="Dining table clearance preview">
                {/* Room boundary box (320cm x 260cm) */}
                <rect
                  x="18"
                  y="12"
                  width="224"
                  height="108"
                  rx="8"
                  fill="rgba(7, 13, 28, 0.72)"
                  stroke={fit.tone === "risk" ? "rgba(239, 68, 68, 0.75)" : fit.tone === "warn" ? "rgba(245, 158, 11, 0.6)" : "rgba(56, 189, 248, 0.35)"}
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                />

                {/* Clearance ruler lines & end-cap ticks left & right */}
                <g
                  className="kh-sizer-spring"
                  stroke={fit.tone === "risk" ? "#F87171" : fit.tone === "warn" ? "#FBBF24" : "#34D399"}
                  strokeWidth="1.35"
                >
                  <line x1="22" y1="66" x2={Math.max(24, tableX - 4)} y2="66" />
                  <line x1="22" y1="61" x2="22" y2="71" />
                  <line x1={Math.max(24, tableX - 4)} y1="61" x2={Math.max(24, tableX - 4)} y2="71" />
                  <line x1={Math.min(236, tableX + tablePxW + 4)} y1="66" x2="238" y2="66" />
                  <line x1={Math.min(236, tableX + tablePxW + 4)} y1="61" x2={Math.min(236, tableX + tablePxW + 4)} y2="71" />
                  <line x1="238" y1="61" x2="238" y2="71" />
                </g>
                <g
                  className="kh-sizer-spring"
                  fontSize="8.5"
                  fontWeight="700"
                  fontFamily="monospace"
                  textAnchor="middle"
                  fill={fit.tone === "risk" ? "#FCA5A5" : fit.tone === "warn" ? "#FDE68A" : "#6EE7B7"}
                >
                  <text x={Math.max(32, (18 + tableX) / 2)} y="58">
                    {fit.clearanceCm}cm
                  </text>
                  <text x={Math.min(228, (tableX + tablePxW + 242) / 2)} y="58">
                    {fit.clearanceCm}cm
                  </text>
                </g>

                {/* 4 dining chairs (top 2 + bottom 2) with spring resizing */}
                <g className="kh-sizer-spring" fill="rgba(148, 163, 184, 0.32)" stroke="rgba(226, 232, 240, 0.48)" strokeWidth="1">
                  <rect x={tableX + tablePxW * 0.22 - 11} y={tableY - 12} width="22" height="9" rx="3" />
                  <rect x={tableX + tablePxW * 0.78 - 11} y={tableY - 12} width="22" height="9" rx="3" />
                  <rect x={tableX + tablePxW * 0.22 - 11} y={tableY + tableH + 3} width="22" height="9" rx="3" />
                  <rect x={tableX + tablePxW * 0.78 - 11} y={tableY + tableH + 3} width="22" height="9" rx="3" />
                </g>

                {/* Sintered-stone dining table dynamically scaling with spring transition */}
                <rect
                  className="kh-sizer-spring"
                  x={tableX}
                  y={tableY}
                  width={tablePxW}
                  height={tableH}
                  rx="7"
                  fill={fit.tone === "risk" ? "rgba(239, 68, 68, 0.26)" : fit.tone === "warn" ? "rgba(245, 158, 11, 0.22)" : "rgba(0, 102, 255, 0.28)"}
                  stroke={fit.tone === "risk" ? "#F87171" : fit.tone === "warn" ? "#FBBF24" : "#38BDF8"}
                  strokeWidth="1.8"
                />
                <text x="130" y="69" fontSize="10.5" fontWeight="700" fontFamily="monospace" textAnchor="middle" fill="#FFFFFF">
                  {tableLen} × 90 cm
                </text>
              </svg>
            </div>

            {/* Interactive slider row */}
            <div className="kh-bento-slider-row">
              <div className="kh-bento-slider-meta">
                <span>{fit.hint}</span>
                <strong>{tableLen} cm</strong>
              </div>
              <div className="kh-bento-slider-wrap">
                <span>120</span>
                <input
                  type="range"
                  min={120}
                  max={220}
                  step={5}
                  value={tableLen}
                  aria-label="Dining table length in centimeters"
                  data-testid="bento-table-slider"
                  onChange={(e) => setTableLen(Number(e.target.value))}
                />
                <span>220</span>
              </div>
            </div>
          </article>

          {/* ── Tile D (span 6, Interactive!): 1.62m 第一人称进屋漫游 + 吊顶剖面图解 ── */}
          <article
            className="kh-bento-card kh-bento-d kh-reveal-card"
            style={{ transitionDelay: "210ms" }}
            onPointerMove={handleSpotlightMove}
            data-testid="bento-tile-ceiling"
          >
            <div className="kh-bento-card-head">
              <div>
                <span className="kh-bento-kicker">04 · 1.62M EYE-LEVEL WALKTHROUGH</span>
                <h3>
                  {lang === "en"
                    ? "1st-Person Roam + 3D Ceiling Sections"
                    : lang === "ja"
                      ? "1.62m 一人称散策 ＋ 天井立体断面"
                      : lang === "zh-Hant"
                        ? "1.62m 第一人稱進屋漫遊 + 吊頂剖面圖解"
                        : "1.62m 第一人称进屋漫游 + 吊顶剖面图解"}
                </h3>
              </div>
              <span className="kh-bento-mini-tag">3000K LED</span>
            </div>

            {/* Interactive ceiling profile selector chips */}
            <div className="kh-bento-seg kh-bento-seg-3" role="group" aria-label="Ceiling profiles" data-testid="bento-ceiling-chips">
              {(["double", "floating", "cove"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={ceilingStyle === key ? "is-active" : ""}
                  aria-pressed={ceilingStyle === key}
                  onClick={() => setCeilingStyle(key)}
                >
                  {CEILING_SPECS[key].label[lang]}
                </button>
              ))}
            </div>

            {/* Animated interior perspective & ceiling cove cross-section SVG */}
            <div className="kh-bento-ceil-stage">
              <svg viewBox="0 0 280 112" className="kh-bento-svg" role="img" aria-label="First-person ceiling cross-section">
                <defs>
                  <linearGradient id="ceil-warm-glow" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.65" />
                    <stop offset="45%" stopColor="#F59E0B" stopOpacity="0.20" />
                    <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="ceil-sweep" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
                    <stop offset="50%" stopColor="#FDE68A" stopOpacity="0.95" />
                    <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Perspective room walls & floor */}
                <rect x="6" y="6" width="268" height="100" rx="8" fill="rgba(7, 13, 28, 0.78)" stroke="rgba(148, 163, 184, 0.22)" />
                <polygon points="6,6 56,34 224,34 274,6" fill="rgba(30, 41, 59, 0.65)" />
                <polygon points="6,106 56,82 224,82 274,106" fill="rgba(15, 23, 42, 0.85)" />
                <line x1="6" y1="6" x2="56" y2="34" stroke="rgba(148, 163, 184, 0.28)" strokeWidth="1" />
                <line x1="274" y1="6" x2="224" y2="34" stroke="rgba(148, 163, 184, 0.28)" strokeWidth="1" />
                <line x1="6" y1="106" x2="56" y2="82" stroke="rgba(148, 163, 184, 0.24)" strokeWidth="1" />
                <line x1="274" y1="106" x2="224" y2="82" stroke="rgba(148, 163, 184, 0.24)" strokeWidth="1" />
                <rect x="56" y="34" width="168" height="48" fill="rgba(15, 23, 42, 0.45)" stroke="rgba(148, 163, 184, 0.22)" />

                {/* Morphing ceiling profile geometry */}
                <g key={ceilingStyle} className="kh-ceil-morph">
                  {ceilingStyle === "double" && (
                    <>
                      <path d="M18 14 L58 34 L222 34 L262 14" fill="none" stroke="#93C5FD" strokeWidth="2.2" />
                      <path d="M26 20 L62 38 L218 38 L254 20" fill="none" stroke="#38BDF8" strokeWidth="1.4" strokeDasharray="3 2" />
                      <rect x="58" y="34" width="164" height="14" fill="url(#ceil-warm-glow)" opacity="0.52" className="kh-cove-pulse" />
                    </>
                  )}
                  {ceilingStyle === "floating" && (
                    <>
                      <polygon points="44,18 236,18 214,31 66,31" fill="rgba(56, 189, 248, 0.14)" stroke="#38BDF8" strokeWidth="1.6" />
                      <line x1="38" y1="16" x2="242" y2="16" stroke="url(#ceil-sweep)" strokeWidth="3" className="kh-cove-pulse" />
                      <rect x="44" y="18" width="192" height="24" fill="url(#ceil-warm-glow)" className="kh-cove-pulse" />
                    </>
                  )}
                  {ceilingStyle === "cove" && (
                    <>
                      <polygon points="28,12 252,12 220,33 60,33" fill="none" stroke="#60A5FA" strokeWidth="1.8" />
                      <polygon points="56,17 224,17 204,29 76,29" fill="rgba(253, 230, 138, 0.14)" stroke="#FBBF24" strokeWidth="1.6" />
                      <rect x="56" y="17" width="168" height="22" fill="url(#ceil-warm-glow)" className="kh-cove-pulse" />
                    </>
                  )}
                </g>

                {/* 1.62m Eye-Level HUD Reticle with subtle breathing pulse */}
                <g className="kh-reticle-breathe" stroke="rgba(56, 189, 248, 0.78)" strokeWidth="1" fill="none">
                  <circle cx="140" cy="60" r="9" strokeDasharray="3 3" />
                  <line x1="126" y1="60" x2="133" y2="60" />
                  <line x1="147" y1="60" x2="154" y2="60" />
                </g>
                <text x="140" y="96" fontSize="9" fontWeight="600" textAnchor="middle" fill="#CBD5E1">
                  {ceilSpec.drop} · {ceilSpec.note[lang]}
                </text>
              </svg>
            </div>
          </article>

          {/* ── Tile E (span 5): 5 地水电真实落地 + 格局风水飞镜联动 ── */}
          <article
            className="kh-bento-card kh-bento-e kh-reveal-card"
            style={{ transitionDelay: "280ms" }}
            onPointerMove={handleSpotlightMove}
            data-testid="bento-tile-mep"
          >
            <div className="kh-bento-card-head">
              <div>
                <span className="kh-bento-kicker">05 · 5-REGION MEP & FENGSHUI</span>
                <h3>
                  {lang === "en"
                    ? "5-Region MEP + Spatial Fengshui"
                    : lang === "ja"
                      ? "5地域水電配管 ＋ 空間風水連動"
                      : lang === "zh-Hant"
                        ? "5 地水電真實落地 + 格局風水飛鏡聯動"
                        : "5 地水电真实落地 + 格局风水飞镜联动"}
                </h3>
              </div>
            </div>

            <div className="kh-bento-mep-dual">
              {/* Neon Circuit / Water Elevation Schematic */}
              <div className="kh-bento-mep-box">
                <svg viewBox="0 0 154 96" className="kh-bento-svg" role="img" aria-label="Water ceiling power floor schematic">
                  <rect x="4" y="4" width="146" height="88" rx="7" fill="rgba(7, 13, 28, 0.72)" stroke="rgba(148, 163, 184, 0.2)" />
                  {/* Ceiling water & lighting */}
                  <path d="M14 20 H136 V34" fill="none" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" className="kh-neon-flow" />
                  <path d="M14 27 H110" fill="none" stroke="#F87171" strokeWidth="1.8" strokeLinecap="round" className="kh-neon-flow delay-2" />
                  <circle cx="136" cy="34" r="3" fill="#38BDF8" className="kh-cove-pulse" />
                  <text x="14" y="15" fontSize="7.8" fontWeight="700" fill="#7DD3FC">
                    {lang === "en" ? "Ceiling: Water + Light" : "走顶：冷热水 · 照明"}
                  </text>
                  {/* Floor sockets & low voltage */}
                  <path d="M14 76 H136 V62" fill="none" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" className="kh-neon-flow delay-1" />
                  <path d="M24 82 H122" fill="none" stroke="#34D399" strokeWidth="1.6" strokeLinecap="round" className="kh-neon-flow" />
                  <circle cx="136" cy="62" r="3" fill="#FBBF24" className="kh-cove-pulse" />
                  <text x="14" y="69" fontSize="7.8" fontWeight="700" fill="#FDE68A">
                    {lang === "en" ? "Floor: Power + Cat6A" : "走地：插座 · 弱电"}
                  </text>
                </svg>
                <div className="kh-bento-region-pills">
                  <span>SG</span>
                  <span>HK</span>
                  <span>CN</span>
                  <span>US</span>
                  <span>JP</span>
                </div>
              </div>

              {/* Animated Precision Fengshui Compass */}
              <div className="kh-bento-compass-box">
                <svg viewBox="0 0 96 96" className="kh-bento-compass-svg" role="img" aria-label="Fengshui compass">
                  <circle cx="48" cy="48" r="40" fill="rgba(7, 13, 28, 0.72)" stroke="rgba(56, 189, 248, 0.35)" strokeWidth="1.4" />
                  <circle cx="48" cy="48" r="30" fill="none" stroke="rgba(148, 163, 184, 0.25)" strokeWidth="1" strokeDasharray="2 3" />
                  <g fontSize="8" fontWeight="700" fill="#94A3B8" textAnchor="middle">
                    <text x="48" y="17" fill="#38BDF8">N</text>
                    <text x="48" y="85">S</text>
                    <text x="15" y="51">W</text>
                    <text x="81" y="51">E</text>
                  </g>
                  <g className="kh-compass-needle">
                    <polygon points="48,22 52.5,48 48,52 43.5,48" fill="#EF4444" />
                    <polygon points="48,74 52.5,48 48,44 43.5,48" fill="#38BDF8" />
                    <circle cx="48" cy="48" r="3.2" fill="#FFFFFF" />
                  </g>
                </svg>
                <span className="kh-bento-compass-tag">
                  {lang === "en" ? "South-Facing · Wealth" : "坐北朝南 · 明财位"}
                </span>
              </div>
            </div>
          </article>

          {/* ── Tile F (span 7): 佛山 40HQ 源头工厂直采 · 透明省钱核价 ── */}
          <article
            className="kh-bento-card kh-bento-f kh-reveal-card"
            style={{ transitionDelay: "350ms" }}
            onPointerMove={handleSpotlightMove}
            data-testid="bento-tile-foshan"
          >
            <div className="kh-bento-card-head">
              <div>
                <span className="kh-bento-kicker">06 · FOSHAN 40HQ DIRECT SUPPLY CHAIN</span>
                <h3>
                  {lang === "en"
                    ? "Foshan 40HQ Factory Direct · Deterministic Cost Audit"
                    : lang === "ja"
                      ? "仏山 40HQ 工場直結 · 透明コスト比較"
                      : lang === "zh-Hant"
                        ? "佛山 40HQ 源頭工廠直採 · 透明慳錢核價"
                        : "佛山 40HQ 源头工厂直采 · 透明省钱核价"}
                </h3>
              </div>
              <span className="kh-bento-save-pill">
                {lang === "en" ? `Save ${savedPct}%` : `省 ${savedPct}% · 立省 SGD ${savedAmt.toLocaleString()}`}
              </span>
            </div>

            {/* Animated comparison bars */}
            <div className="kh-bento-cost-bars">
              <div className="kh-cost-row">
                <div className="kh-cost-meta">
                  <span>{lang === "en" ? "Overseas Local Retail Quote" : "海外本地零售价"}</span>
                  <strong className="is-muted">SGD {localCost.toLocaleString()}</strong>
                </div>
                <div className="kh-cost-track">
                  <div
                    className="kh-cost-fill is-local"
                    style={{ width: `${Math.round(100 * foshanProgress)}%` }}
                  />
                </div>
              </div>

              <div className="kh-cost-row">
                <div className="kh-cost-meta">
                  <span className="is-highlight">
                    {lang === "en"
                      ? "Foshan Direct Landed (Sea Freight + 9% GST)"
                      : "佛山源头直采到岸价（含 40HQ 海运 + 9% GST）"}
                  </span>
                  <strong className="is-foshan">SGD {foshanCost.toLocaleString()}</strong>
                </div>
                <div className="kh-cost-track">
                  <div
                    className="kh-cost-fill is-foshan"
                    style={{ width: `${Math.round(55.6 * foshanProgress)}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="kh-bento-foshan-tags">
              <span>{lang === "en" ? "ENF Zero-Formaldehyde Boards" : "ENF 级环保板材"}</span>
              <span>{lang === "en" ? "1220×2440 CNC Nesting" : "1220×2440 CNC 智能套料"}</span>
              <span>{lang === "en" ? "Direct Factory QC & Shipping" : "源头厂长直连核价"}</span>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
