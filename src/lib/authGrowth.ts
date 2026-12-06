// Contextual AuthModal scenarios, trust badges, WeChat browser detection & pending /homes/new draft persistence.
import type { ClimateZone, ImportedFloorplan, Lang, RenovationStatus, Units } from "@/lib/home/types";

export type AuthIntentScenario =
  | "ai_render"
  | "ai_chat"
  | "create_home"
  | "kids_room"
  | "pet_home"
  | "fengshui"
  | "style_swap"
  | "general";

export type AuthScenarioCopy = {
  scenario: AuthIntentScenario;
  badge: Record<Lang, string>;
  title: Record<Lang, string>;
  subtitle: Record<Lang, string>;
};

export const AUTH_SCENARIO_COPY: Record<AuthIntentScenario, AuthScenarioCopy> = {
  ai_render: {
    scenario: "ai_render",
    badge: {
      en: "Cinematic AI Render",
      "zh-Hans": "电影级 AI 实景图",
      "zh-Hant": "電影級 AI 實景圖",
      ja: "シネマティック AI パース",
    },
    title: {
      en: "Sign in with Zhihu · Generate photorealistic renders for free",
      "zh-Hans": "知乎一键登录 · 免费生成你的电影级实景效果图",
      "zh-Hant": "知乎一鍵登入 · 免費生成你的電影級實景效果圖",
      ja: "知乎ログイン · 映画品質の3D実景パースを無料生成",
    },
    subtitle: {
      en: "Unlock high-res interior photography renders, panorama views & style comparisons synced to your cloud workspace.",
      "zh-Hans": "登录后即可一键生成高清实景效果图与全景漫游视角，所有出图自动云端保存对比。",
      "zh-Hant": "登入後即可一鍵生成高清實景效果圖與全景漫遊視角，所有出圖自動雲端儲存對比。",
      ja: "ログインすると高精細パース生成・パノラマ表示・スタイル比較がクラウド保存付きで使えます。",
    },
  },
  ai_chat: {
    scenario: "ai_chat",
    badge: {
      en: "AI Home Designer",
      "zh-Hans": "AI 设计师副驾",
      "zh-Hant": "AI 設計師副駕",
      ja: "AI 住まいデザイナー",
    },
    title: {
      en: "Sign in with Zhihu · Let AI design your custom 3D home",
      "zh-Hans": "知乎一键登录 · 让 AI 设计师定制你家方案",
      "zh-Hant": "知乎一鍵登入 · 讓 AI 設計師訂製你家方案",
      ja: "知乎ログイン · AIデザイナーがあなたの住まいを最適化",
    },
    subtitle: {
      en: "Chat with Liu Kanshan AI to rearrange furniture, generate custom cabinets, audit MEP pitfalls & calculate transparent Foshan quotes.",
      "zh-Hans": "对话式指挥刘看山 AI 实时改家具、出全屋定制柜、做水电避坑与佛山源头直采核算。",
      "zh-Hant": "對話式指揮劉看山 AI 即時改傢俬、出全屋訂造櫃、做水電避坑與佛山源頭直採核算。",
      ja: "劉看山 AI と対話しながら家具配置・造作収納・設備診断・仏山工場見積をリアルタイム作成。",
    },
  },
  create_home: {
    scenario: "create_home",
    badge: {
      en: "Instant 3D Floorplan",
      "zh-Hans": "30 秒生成 3D 户型",
      "zh-Hant": "30 秒生成 3D 戶型",
      ja: "30秒で 3D 間取り生成",
    },
    title: {
      en: "Sign in with Zhihu · Save & launch your 3D floorplan",
      "zh-Hans": "知乎一键登录 · 保存并生成你的 3D 户型",
      "zh-Hant": "知乎一鍵登入 · 儲存並生成你的 3D 戶型",
      ja: "知乎ログイン · あなたの 3D 間取りを保存して開始",
    },
    subtitle: {
      en: "Your selected floorplan and settings are saved locally — right after sign-in we will launch your private 3D studio automatically.",
      "zh-Hans": "你刚才选好的户型与设置已为你自动暂存，知乎授权返回后立即进入专属 3D 工作台。",
      "zh-Hant": "你剛才選好的戶型與設定已為你自動暫存，知乎授權返回後立即進入專屬 3D 工作台。",
      ja: "選択した間取りと設定は自動保持されます。ログイン後すぐに専用 3D スタジオを開きます。",
    },
  },
  kids_room: {
    scenario: "kids_room",
    badge: {
      en: "Grow-With-Me Kids Room",
      "zh-Hans": "成长型儿童房",
      "zh-Hant": "成長型兒童房",
      ja: "成長対応キッズルーム",
    },
    title: {
      en: "Sign in with Zhihu · Customize your grow-with-me kids room",
      "zh-Hans": "知乎一键登录 · 定制成长型儿童房",
      "zh-Hant": "知乎一鍵登入 · 訂製成長型兒童房",
      ja: "知乎ログイン · 成長対応キッズルームをカスタマイズ",
    },
    subtitle: {
      en: "Save toddler-to-teen 3-stage layouts, safety checks (anti-tip, rounded corners, eco boards) & custom desk/bunk plans.",
      "zh-Hans": "保存 0–3 / 4–8 / 9–15 岁三阶段演进方案、圆角防倾倒安全体检与环保定制柜清单。",
      "zh-Hant": "儲存 0–3 / 4–8 / 9–15 歲三階段演進方案、圓角防傾倒安全體檢與環保訂造櫃清單。",
      ja: "幼児期から中高生までの3段階レイアウト、安全チェック、エコ収納プランを保存できます。",
    },
  },
  pet_home: {
    scenario: "pet_home",
    badge: {
      en: "3D Pet-Friendly Home",
      "zh-Hans": "3D 宠物友好型家装",
      "zh-Hant": "3D 寵物友好型家裝",
      ja: "3D ペット共生リフォーム",
    },
    title: {
      en: "Sign in with Zhihu · Save your 3D pet layout & MEP outlets",
      "zh-Hans": "知乎一键登录 · 保存你的 3D 宠物动线与专属水电方案",
      "zh-Hant": "知乎一鍵登入 · 儲存你的 3D 寵物動線與專屬水電方案",
      ja: "知乎ログイン · ペット3D配置＆専用コンセント計画を保存",
    },
    subtitle: {
      en: "Keep powered ⚡ / unpowered pet layouts, ≥1.5m feed-to-litter separation, IP44 splash outlets & kid-pet safety checks synced to your cloud home.",
      "zh-Hans": "永久保存插电⚡/非插电双模式落位、食水↔猫砂盆 ≥1.5m 分区、350mm 防溅插座与童宠共存体检清单。",
      "zh-Hant": "永久儲存插電⚡/非插電雙模式落位、食水↔貓砂盆 ≥1.5m 分區、防濺插座與童寵共存體檢。",
      ja: "電源あり⚡/なし切替・1.5m分離配置・防滴コンセント・子ども共存診断をクラウド保存します。",
    },
  },
  fengshui: {
    scenario: "fengshui",
    badge: {
      en: "Spatial Fengshui Harmony",
      "zh-Hans": "格局风水一键化煞",
      "zh-Hant": "格局風水一鍵化煞",
      ja: "空間風水ハーモニー",
    },
    title: {
      en: "Sign in with Zhihu · Apply 1-click Fengshui remedies in 3D",
      "zh-Hans": "知乎一键登录 · 一键格局风水化煞",
      "zh-Hant": "知乎一鍵登入 · 一鍵格局風水化煞",
      ja: "知乎ログイン · ワンクリックで空間風水レイアウト改善",
    },
    subtitle: {
      en: "Auto-place screens, rotate headboards & resolve cross-draft or beam conflicts directly in your private 3D plan.",
      "zh-Hans": "一键落位玄关屏风、调整床头朝向与化解穿堂煞/横梁压顶，实时同步 3D 与预算。",
      "zh-Hant": "一鍵落位玄關屏風、調整床頭朝向與化解穿堂煞/橫樑壓頂，即時同步 3D 與預算。",
      ja: "パーテーション配置やベッド向き調整をワンクリック適用し、3D空間と見積へ即時反映します。",
    },
  },
  style_swap: {
    scenario: "style_swap",
    badge: {
      en: "1-Click Style & Materials",
      "zh-Hans": "一键换装与材质搭配",
      "zh-Hant": "一鍵換裝與材質搭配",
      ja: "ワンクリック模様替え",
    },
    title: {
      en: "Sign in with Zhihu · Swap whole-home styles & materials",
      "zh-Hans": "知乎一键登录 · 一键换装与材质搭配",
      "zh-Hant": "知乎一鍵登入 · 一鍵換裝與材質搭配",
      ja: "知乎ログイン · 空間スタイル＆仕上げ材を一括切替",
    },
    subtitle: {
      en: "Try Cream Wood, Japandi Wabi-Sabi, or Modern Minimal with instant floor, wall, lighting & Foshan budget updates.",
      "zh-Hans": "免费切换原木奶油风、日式侘寂、现代极简等整屋主题，地板墙面与全屋预算实时联动。",
      "zh-Hant": "免費切換原木奶油風、日式侘寂、現代極簡等整屋主題，地板牆面與全屋預算即時聯動。",
      ja: "クリームウッド・ジャパンディ・モダンミニマルへ一括切替し、仕上げと総額を即時再計算。",
    },
  },
  general: {
    scenario: "general",
    badge: {
      en: "Free 3D Home Design",
      "zh-Hans": "免费 3D 全屋设计",
      "zh-Hant": "免費 3D 全屋設計",
      ja: "無料 3D ホーム設計",
    },
    title: {
      en: "Sign in with Zhihu · Design your 3D home for free",
      "zh-Hans": "知乎一键登录 · 免费设计你的 3D 新家",
      "zh-Hant": "知乎一鍵登入 · 免費設計你的 3D 新家",
      ja: "知乎ログイン · 無料で 3D 理想の住まいを設計",
    },
    subtitle: {
      en: "Clone showrooms, upload your own floorplan, edit furniture in 3D & export Foshan factory-direct quotes.",
      "zh-Hans": "解锁上传自家户型图、自由拖拽改方案、AI 对话设计与佛山工厂直采透明预算。",
      "zh-Hant": "解鎖上傳自家戶型圖、自由拖曳改方案、AI 對話設計與佛山工廠直採透明預算。",
      ja: "間取り図アップロード、3D家具編集、AI対話設計、仏山工場直結見積をすべて利用できます。",
    },
  },
};

export const AUTH_TRUST_BADGES: ReadonlyArray<{ id: string; icon: string; label: Record<Lang, string> }> = [
  {
    id: "fast",
    icon: "⚡",
    label: {
      en: "10s · No password",
      "zh-Hans": "10 秒直达 · 无需注册密码",
      "zh-Hant": "10 秒直達 · 無需註冊密碼",
      ja: "10秒直結・パスワード不要",
    },
  },
  {
    id: "privacy",
    icon: "🛡️",
    label: {
      en: "Profile basics only",
      "zh-Hans": "仅读取昵称头像",
      "zh-Hant": "僅讀取暱稱頭像",
      ja: "ニックネームとアイコンのみ",
    },
  },
  {
    id: "cloud",
    icon: "☁️",
    label: {
      en: "Cloud-saved forever",
      "zh-Hans": "方案云端永久保存",
      "zh-Hant": "方案雲端永久儲存",
      ja: "プランをクラウド永久保存",
    },
  },
];

export const WECHAT_OAUTH_TIP: Record<Lang, string> = {
  en: "Inside WeChat, Zhihu authorization supports quick SMS verification or Zhihu App QR scan; you can also tap ⋯ → Open in Browser to reuse your Zhihu session.",
  "zh-Hans": "微信内跳转知乎授权时支持手机号快捷验证或知乎 App 扫码；也可点右上角「在浏览器打开」复用知乎登录态",
  "zh-Hant": "微信內跳轉知乎授權時支援手機號快捷驗證或知乎 App 掃碼；也可點右上角「在瀏覽器開啟」復用知乎登入態",
  ja: "WeChat内での知乎認証はSMS確認や知乎アプリQRに対応。右上の「ブラウザで開く」で知乎のログイン状態をそのまま引き継ぐこともできます。",
};

const VALID_SCENARIOS = new Set<string>(Object.keys(AUTH_SCENARIO_COPY));

export function normalizeAuthScenario(intent?: string | null): AuthIntentScenario {
  if (!intent) return "general";
  const key = intent.trim().toLowerCase();
  if (VALID_SCENARIOS.has(key)) return key as AuthIntentScenario;
  if (key.includes("render") || key.includes("photo") || key.includes("panorama")) return "ai_render";
  if (key.includes("chat") || key.includes("copilot") || key.includes("ai")) return "ai_chat";
  if (key.includes("create") || key.includes("home") || key.includes("upload") || key.includes("clone")) return "create_home";
  if (key.includes("kid")) return "kids_room";
  if (key.includes("fengshui")) return "fengshui";
  if (key.includes("style") || key.includes("theme") || key.includes("finish")) return "style_swap";
  return "general";
}

export function resolveAuthScenario(intent?: string | null): AuthScenarioCopy {
  return AUTH_SCENARIO_COPY[normalizeAuthScenario(intent)];
}

/** Detect WeChat built-in browser (`MicroMessenger`) safely across SSR & browser. */
export function isWeChatBrowser(userAgent?: string | null): boolean {
  const ua =
    typeof userAgent === "string"
      ? userAgent
      : typeof navigator !== "undefined" && typeof navigator.userAgent === "string"
        ? navigator.userAgent
        : "";
  return /MicroMessenger/i.test(ua);
}

// ── Pending /homes/new Draft Persistence (survives Zhihu OAuth redirect) ──

export const PENDING_NEW_HOME_KEY = "kanshan_pending_new_home";
export const PENDING_NEW_HOME_TTL_MS = 10 * 60 * 1000;

export type PendingNewHomeDraft = {
  mode: "template" | "upload" | "villa";
  floorplanId?: string | null;
  villaTemplateId?: string | null;
  name?: string;
  market?: string;
  units?: Units;
  north?: number;
  renovationStatus?: RenovationStatus;
  climateZone?: ClimateZone;
  project?: string;
  moveIn?: string;
  estateId?: string | null;
  importedFloorplan?: ImportedFloorplan;
  autoSubmit?: boolean;
  autoOpenUpload?: boolean;
  ts: number;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultSessionStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function savePendingNewHomeDraft(
  draft: Omit<PendingNewHomeDraft, "ts"> & { ts?: number },
  storage: StorageLike | null = defaultSessionStorage(),
): PendingNewHomeDraft | null {
  if (!storage) return null;
  const record: PendingNewHomeDraft = {
    ...draft,
    ts: typeof draft.ts === "number" ? draft.ts : Date.now(),
  };
  try {
    const json = JSON.stringify(record);
    // Avoid exceeding sessionStorage quota if an imported plan is unusually large
    if (json.length > 400_000 && record.importedFloorplan) {
      const slim: PendingNewHomeDraft = { ...record, importedFloorplan: undefined, autoOpenUpload: true, autoSubmit: false };
      storage.setItem(PENDING_NEW_HOME_KEY, JSON.stringify(slim));
      return slim;
    }
    storage.setItem(PENDING_NEW_HOME_KEY, json);
    return record;
  } catch {
    return null;
  }
}

export function readPendingNewHomeDraft(
  now = Date.now(),
  storage: StorageLike | null = defaultSessionStorage(),
): PendingNewHomeDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_NEW_HOME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingNewHomeDraft>;
    if (
      typeof parsed.ts !== "number" ||
      !Number.isFinite(parsed.ts) ||
      now - parsed.ts > PENDING_NEW_HOME_TTL_MS ||
      now < parsed.ts - 60_000
    ) {
      storage.removeItem(PENDING_NEW_HOME_KEY);
      return null;
    }
    if (parsed.mode !== "template" && parsed.mode !== "upload" && parsed.mode !== "villa") {
      storage.removeItem(PENDING_NEW_HOME_KEY);
      return null;
    }
    return parsed as PendingNewHomeDraft;
  } catch {
    clearPendingNewHomeDraft(storage);
    return null;
  }
}

/** Infer default market, category tab, region filter & curated floorplan from UI language. */
export function defaultOnboardingConfigForLang(lang: Lang): {
  market: string;
  categoryTab: "cn" | "sg" | "community";
  regionFilter: "ALL" | "CN" | "SG" | "HK" | "JP";
  floorplanId: string;
} {
  if (lang === "zh-Hans") {
    return { market: "CN", categoryTab: "cn", regionFilter: "CN", floorplanId: "est-cn-105-3br2b" };
  }
  if (lang === "zh-Hant") {
    return { market: "HK", categoryTab: "community", regionFilter: "HK", floorplanId: "est-hk-68-3br" };
  }
  if (lang === "ja") {
    return { market: "JP", categoryTab: "community", regionFilter: "JP", floorplanId: "est-jp-74-3ldk" };
  }
  return { market: "SG", categoryTab: "sg", regionFilter: "SG", floorplanId: "est-sg-bto-4rm" };
}

export function clearPendingNewHomeDraft(storage: StorageLike | null = defaultSessionStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(PENDING_NEW_HOME_KEY);
  } catch {
    // ignore storage errors
  }
}
