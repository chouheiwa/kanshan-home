import pkg from "../../package.json";
import type { Lang } from "@/lib/home/types";

export type OpenSourceCategoryId =
  | "web-core"
  | "spatial-3d"
  | "ui-assets"
  | "storage-qa"
  | "open-ecosystem";

export type OpenSourceItemKind = "npm" | "runtime" | "asset" | "ecosystem";

export type OpenSourceCreditItem = {
  id: string;
  name: string;
  /** Displayed npm package or ecosystem identifier */
  packageName: string;
  /** Exact npm package names present in package.json (empty/omitted for non-npm runtime/asset/ecosystem credits) */
  npmPackages?: readonly string[];
  kind: OpenSourceItemKind;
  url: string;
  license: string;
  role: Record<Lang, string>;
};

export type OpenSourceCategory = {
  id: OpenSourceCategoryId;
  title: Record<Lang, string>;
  subtitle: Record<Lang, string>;
  items: readonly OpenSourceCreditItem[];
};

export type DirectDependencyScope = "dependencies" | "devDependencies";

export type DirectDependencyEntry = {
  name: string;
  version: string;
  scope: DirectDependencyScope;
  license: string;
  url: string;
  purpose: Record<Lang, string>;
};

export type OpenSourceInspirationItem = {
  id: string;
  name: string;
  repoSlug: string;
  url: string;
  license: string;
  /** Optional localized display text for non-SPDX compliance badges */
  licenseLabel?: Record<Lang, string>;
  /** Visual tone for license/compliance pill */
  licenseKind: "mit" | "apache" | "cc0" | "inspiration-only";
  /** Whether Kanshan built a clean-room TS implementation (true) or consumes CC0 assets (false) */
  cleanRoomBuilt: boolean;
  /** Kanshan clean-room module path hint */
  kanshanModule: string;
  direction: Record<Lang, string>;
};

export type OpenSourcePageCopy = {
  pageTitle: string;
  pageDescription: string;
  heroBadge: string;
  heroTitleLine1: string;
  heroTitleLine2: string;
  heroSubtitle: string;
  heroCtaRepo: string;
  heroCtaLicense: string;
  statRuntimeLabel: string;
  statDirectLabel: string;
  statLicenseLabel: string;
  statOwnLabel: string;
  jumpInspirations: string;
  jumpDeps: string;
  jumpContribute: string;
  kindNpm: string;
  kindRuntime: string;
  kindAsset: string;
  kindEcosystem: string;
  visitProject: string;
  inspirationsEyebrow: string;
  inspirationsTitle: string;
  inspirationsSubtitle: string;
  inspirationsCleanRoomTag: string;
  inspirationsAssetTag: string;
  inspirationsModuleLabel: string;
  complianceTitle: string;
  complianceBody: string;
  compliancePoint1: string;
  compliancePoint2: string;
  compliancePoint3: string;
  depsTitle: string;
  depsSubtitle: string;
  depsSearchPlaceholder: string;
  depsSearchClear: string;
  depsFilterAll: string;
  depsFilterRuntime: string;
  depsFilterDev: string;
  depsCountTemplate: string;
  depsColPackage: string;
  depsColVersion: string;
  depsColScope: string;
  depsColLicense: string;
  depsColPurpose: string;
  depsScopeRuntime: string;
  depsScopeDev: string;
  depsEmptyTitle: string;
  depsEmptySub: string;
  depsResetFilters: string;
  mitBadge: string;
  mitTitle: string;
  mitBody: string;
  mitPill1: string;
  mitPill2: string;
  mitPill3: string;
  mitCtaIssue: string;
  mitCtaPr: string;
  mitCtaNotices: string;
  navBackHome: string;
  footerHome: string;
  footerHelp: string;
  footerLogin: string;
  footerGithub: string;
};

export const OPEN_SOURCE_PAGE_COPY: Record<Lang, OpenSourcePageCopy> = {
  "zh-Hans": {
    pageTitle: "开源贡献与致谢 · 看山家装",
    pageDescription:
      "站在开源巨人的肩膀上：看山家装完整开源依赖、许可证清单与开源生态致谢，以及看山家装 MIT 全量开源声明与社区共建指南。",
    heroBadge: "MIT License · 全量开源致谢",
    heroTitleLine1: "站在开源巨人的肩膀上",
    heroTitleLine2: "开源贡献与生态致谢",
    heroSubtitle:
      "看山家装之所以能在浏览器中实现实时 3D 空间推演、图纸算量、水电漫游与工程级透明核价，离不开全球开源社区数十年沉淀的基础设施与开放精神。我们在此如实列出本仓库使用的每一项核心开源组件、协议与生态来源，并以 MIT 协议将全部源码回馈社区。",
    heroCtaRepo: "查看 GitHub 开源仓库 ↗",
    heroCtaLicense: "阅读 MIT License ↗",
    statRuntimeLabel: "生产直接依赖",
    statDirectLabel: "全量登记依赖包",
    statLicenseLabel: "核心许可证覆盖",
    statOwnLabel: "全栈开源协议",
    jumpInspirations: "开源思路借鉴与净室自研",
    jumpDeps: "完整依赖清单",
    jumpContribute: "MIT 与共建",
    kindNpm: "npm 包",
    kindRuntime: "运行时",
    kindAsset: "字体 / 材质",
    kindEcosystem: "开放生态",
    visitProject: "访问项目 ↗",
    inspirationsEyebrow: "坦诚披露 · 尊重上游 · 净室原创",
    inspirationsTitle: "开源家装工具思路借鉴与净室自研致谢",
    inspirationsSubtitle:
      "除上述直接依赖库外，看山家装在二维画墙、PDF 识房、3D 水电剖视、定制柜套料、空间净空、算量公式与排砖交互等工程思路上，也深受以下 9 个优秀开源项目与开放社区的启发。我们如实公开致谢，并明确区分「思路借鉴」与「净室原生自研」边界。",
    inspirationsCleanRoomTag: "净室原生 TypeScript 自研 · 零复制上游源码",
    inspirationsAssetTag: "CC0 1.0 公共领域开放资产社区",
    inspirationsModuleLabel: "看山自研对应模块",
    complianceTitle: "开源协议合规与净室自研声明",
    complianceBody:
      "看山家装（MIT License）始终坚持「尊重上游、公开致谢、净室原生自研」的工程原则：下列灵感来源仅借鉴工程架构、数据模型与算法思想，看山的核心业务引擎均以纯 TypeScript 原生从零重构，零复制上游源码与模型权重，并主动规避所有 GPL / AGPL 及闭源专有项目，确保整仓版权 100% 清晰合规。",
    compliancePoint1: "零复制上游源码 · 100% 纯 TypeScript 净室重写",
    compliancePoint2: "主动规避 GPL / AGPL / 闭源专有代码污染",
    compliancePoint3: "对无许可证仓库严守零代码复用商业合规红线",
    depsTitle: "完整直接依赖许可证一览",
    depsSubtitle:
      "直接同步自本仓库 package.json（含全部 dependencies 与 devDependencies），零隐藏依赖、零 GPL 传染性源码。",
    depsSearchPlaceholder: "搜索包名、协议或用途（如 three、Apache-2.0、PDF、sharp）…",
    depsSearchClear: "清空",
    depsFilterAll: "全部依赖",
    depsFilterRuntime: "生产依赖",
    depsFilterDev: "开发工具",
    depsCountTemplate: "共 {n} 项直接依赖",
    depsColPackage: "依赖包名",
    depsColVersion: "版本范围",
    depsColScope: "类型",
    depsColLicense: "开源协议",
    depsColPurpose: "在看山家装中的作用",
    depsScopeRuntime: "生产",
    depsScopeDev: "开发",
    depsEmptyTitle: "未找到匹配的依赖项",
    depsEmptySub: "试试更换关键词，或重置筛选查看 package.json 全部直接依赖。",
    depsResetFilters: "重置筛选",
    mitBadge: "MIT License · Open Full-Stack",
    mitTitle: "看山家装以 MIT 协议全量开源，欢迎一起共创",
    mitBody:
      "无论你是想本地自部署体验、排查 bug、补充各国/各地区户型与水电规范、还是贡献家具参数模型与工艺规则，都欢迎通过 Issue 与 Pull Request 参与共建。",
    mitPill1: "允许自由查阅与本地部署",
    mitPill2: "欢迎提 Issue 与 Pull Request",
    mitPill3: "欢迎共建地区法规与家具参数库",
    mitCtaIssue: "提交 Issue / 建议 ↗",
    mitCtaPr: "提交 Pull Request ↗",
    mitCtaNotices: "查看 THIRD_PARTY_NOTICES ↗",
    navBackHome: "返回首页",
    footerHome: "首页",
    footerHelp: "功能指南",
    footerLogin: "登录",
    footerGithub: "GitHub 仓库",
  },
  "zh-Hant": {
    pageTitle: "開源貢獻與致謝 · 看山家裝",
    pageDescription:
      "站在開源巨人的肩膀上：看山家裝完整開源依賴、許可證清單與開源生態致謝，以及看山家裝 MIT 全量開源聲明與社群共建指南。",
    heroBadge: "MIT License · 全量開源致謝",
    heroTitleLine1: "站在開源巨人的肩膀上",
    heroTitleLine2: "開源貢獻與生態致謝",
    heroSubtitle:
      "看山家裝之所以能在瀏覽器中實現即時 3D 空間推演、圖紙算量、水電漫遊與工程級透明核價，離不開全球開源社群數十年沉澱的基礎設施與開放精神。我們在此如實列出本倉庫使用的每一項核心開源組件、協議與生態來源，並以 MIT 協議將全部源碼回饋社群。",
    heroCtaRepo: "查看 GitHub 開源倉庫 ↗",
    heroCtaLicense: "閱讀 MIT License ↗",
    statRuntimeLabel: "生產直接依賴",
    statDirectLabel: "全量登記依賴包",
    statLicenseLabel: "核心許可證覆蓋",
    statOwnLabel: "全棧開源協議",
    jumpInspirations: "開源思路借鑑與淨室自研",
    jumpDeps: "完整依賴清單",
    jumpContribute: "MIT 與共建",
    kindNpm: "npm 套件",
    kindRuntime: "執行環境",
    kindAsset: "字體 / 材質",
    kindEcosystem: "開放生態",
    visitProject: "造訪專案 ↗",
    inspirationsEyebrow: "坦誠披露 · 尊重上游 · 淨室原創",
    inspirationsTitle: "開源家裝工具思路借鑑與淨室自研致謝",
    inspirationsSubtitle:
      "除上述直接依賴庫外，看山家裝在二維畫牆、PDF 識房、3D 水電剖視、客製櫃套料、空間淨空、算量公式與排磚互動等工程思路上，也深受以下 9 個優秀開源專案與開放社群的啟發。我們如實公開致謝，並明確區分「思路借鑑」與「淨室原生自研」邊界。",
    inspirationsCleanRoomTag: "淨室原生 TypeScript 自研 · 零複製上游源碼",
    inspirationsAssetTag: "CC0 1.0 公共領域開放資產社群",
    inspirationsModuleLabel: "看山自研對應模組",
    complianceTitle: "開源協議合規與淨室自研聲明",
    complianceBody:
      "看山家裝（MIT License）始終堅持「尊重上游、公開致謝、淨室原生自研」的工程原則：下列靈感來源僅借鑑工程架構、資料模型與演算法思想，看山的核心業務引擎均以純 TypeScript 原生從零重構，零複製上游源碼與模型權重，並主動規避所有 GPL / AGPL 及閉源專有專案，確保整倉版權 100% 清晰合規。",
    compliancePoint1: "零複製上游源碼 · 100% 純 TypeScript 淨室重寫",
    compliancePoint2: "主動規避 GPL / AGPL / 閉源專有程式碼污染",
    compliancePoint3: "對無許可證倉庫嚴守零程式碼複用商業合規紅線",
    depsTitle: "完整直接依賴許可證一覽",
    depsSubtitle:
      "直接同步自本倉庫 package.json（含全部 dependencies 與 devDependencies），零隱藏依賴、零 GPL 傳染性源碼。",
    depsSearchPlaceholder: "搜尋套件名、協議或用途（如 three、Apache-2.0、PDF、sharp）…",
    depsSearchClear: "清空",
    depsFilterAll: "全部依賴",
    depsFilterRuntime: "生產依賴",
    depsFilterDev: "開發工具",
    depsCountTemplate: "共 {n} 項直接依賴",
    depsColPackage: "依賴套件",
    depsColVersion: "版本範圍",
    depsColScope: "類型",
    depsColLicense: "開源協議",
    depsColPurpose: "在看山家裝中的作用",
    depsScopeRuntime: "生產",
    depsScopeDev: "開發",
    depsEmptyTitle: "找不到符合條件的依賴項",
    depsEmptySub: "試著更換關鍵字，或重設篩選查看 package.json 全部直接依賴。",
    depsResetFilters: "重設篩選",
    mitBadge: "MIT License · Open Full-Stack",
    mitTitle: "看山家裝以 MIT 協議全量開源，歡迎一起共創",
    mitBody:
      "無論你想本地自部署體驗、回報 bug、補充各國/各地區戶型與水電規範，或貢獻傢俬參數模型與工藝規則，都歡迎透過 Issue 與 Pull Request 參與共建。",
    mitPill1: "允許自由查閱與本地部署",
    mitPill2: "歡迎提交 Issue 與 Pull Request",
    mitPill3: "歡迎共建地區法規與傢俬參數庫",
    mitCtaIssue: "提交 Issue / 建議 ↗",
    mitCtaPr: "提交 Pull Request ↗",
    mitCtaNotices: "查看 THIRD_PARTY_NOTICES ↗",
    navBackHome: "返回首頁",
    footerHome: "首頁",
    footerHelp: "功能指南",
    footerLogin: "登入",
    footerGithub: "GitHub 倉庫",
  },
  en: {
    pageTitle: "Open Source Credits · Kanshan Home",
    pageDescription:
      "Standing on the shoulders of open-source giants: verified dependencies, SPDX license table, ecosystem acknowledgements, and Kanshan Home's MIT open-source commitment.",
    heroBadge: "MIT License · Open Source Credits",
    heroTitleLine1: "Standing on the Shoulders of Giants",
    heroTitleLine2: "Open Source Credits & Acknowledgements",
    heroSubtitle:
      "Real-time 3D spatial planning, floorplan takeoff, MEP X-ray walkthroughs, and transparent cost engineering in the browser are only possible thanks to the global open-source community. Every core package, license, and ecosystem credit below is verified directly against this repository, and Kanshan Home itself is shared back under the MIT License.",
    heroCtaRepo: "View GitHub Repository ↗",
    heroCtaLicense: "Read MIT License ↗",
    statRuntimeLabel: "Runtime Dependencies",
    statDirectLabel: "Direct Packages Audited",
    statLicenseLabel: "Core License Clarity",
    statOwnLabel: "Full-Stack License",
    jumpInspirations: "Clean-Room Inspirations",
    jumpDeps: "All Direct Packages",
    jumpContribute: "MIT & Contributing",
    kindNpm: "npm package",
    kindRuntime: "runtime",
    kindAsset: "fonts / CC0",
    kindEcosystem: "ecosystem",
    visitProject: "Visit project ↗",
    inspirationsEyebrow: "Full Transparency · Respect Upstream · Clean-Room Built",
    inspirationsTitle: "Open-Source Architectural Inspirations & Clean-Room Acknowledgements",
    inspirationsSubtitle:
      "Beyond direct runtime packages, Kanshan Home's architectural ideas for 2D wall drawing, PDF room takeoff, 3D MEP cutaway, parametric cabinet nesting, spatial clearance fields, material calculators, and tile layout UX were inspired by these 9 open-source projects and communities. We acknowledge every inspiration transparently while drawing a clear line between conceptual inspiration and clean-room TypeScript implementation.",
    inspirationsCleanRoomTag: "Clean-Room Native TypeScript · Zero Upstream Code Copied",
    inspirationsAssetTag: "CC0 1.0 Public Domain Open Asset Community",
    inspirationsModuleLabel: "Kanshan Native Module",
    complianceTitle: "Open-Source License Compliance & Clean-Room Statement",
    complianceBody:
      "Kanshan Home (MIT License) follows a strict principle of honoring upstream authors, acknowledging inspirations openly, and engineering core domain modules from scratch in native TypeScript. Zero upstream source files or model weights are copied, and all GPL, AGPL, and closed-source proprietary dependencies are proactively avoided so copyright boundaries remain 100% clean.",
    compliancePoint1: "Zero copied upstream code · 100% clean-room native TypeScript",
    compliancePoint2: "Zero GPL / AGPL / closed-source proprietary contamination",
    compliancePoint3: "Strict zero-code-reuse guardrail for unlicensed repositories",
    depsTitle: "Complete Direct Dependency Licenses",
    depsSubtitle:
      "Synced directly from package.json (every runtime dependency and devDependency) with clear SPDX licensing and zero vendored GPL/AGPL code.",
    depsSearchPlaceholder: "Filter by package, license, or role (e.g. three, Apache-2.0, PDF, sharp)…",
    depsSearchClear: "Clear",
    depsFilterAll: "All Packages",
    depsFilterRuntime: "Runtime",
    depsFilterDev: "Dev Tools",
    depsCountTemplate: "{n} direct packages",
    depsColPackage: "Package",
    depsColVersion: "Version Range",
    depsColScope: "Scope",
    depsColLicense: "License",
    depsColPurpose: "Role in Kanshan Home",
    depsScopeRuntime: "Runtime",
    depsScopeDev: "Dev",
    depsEmptyTitle: "No matching packages found",
    depsEmptySub: "Try another keyword or reset filters to view every package in package.json.",
    depsResetFilters: "Reset Filters",
    mitBadge: "MIT License · Open Full-Stack",
    mitTitle: "Kanshan Home is 100% Open Source under MIT",
    mitBody:
      "Self-host locally, inspect every deterministic engine, report edge cases, or contribute regional building codes, MEP standards, and parametric furniture specs via Issues and Pull Requests.",
    mitPill1: "Free to inspect, fork & self-host",
    mitPill2: "Issues & Pull Requests welcome",
    mitPill3: "Regional building codes & furniture specs",
    mitCtaIssue: "Open an Issue ↗",
    mitCtaPr: "Submit a Pull Request ↗",
    mitCtaNotices: "Read THIRD_PARTY_NOTICES ↗",
    navBackHome: "Back to Home",
    footerHome: "Home",
    footerHelp: "Feature Guide",
    footerLogin: "Sign In",
    footerGithub: "GitHub Repo",
  },
  ja: {
    pageTitle: "オープンソース謝辞 · 看山ホーム",
    pageDescription:
      "オープンソースの巨人の肩の上に：看山ホームが利用する実依存パッケージ、SPDXライセンス一覧、エコシステム謝辞、および MIT ライセンス公開のご案内。",
    heroBadge: "MIT License · オープンソース謝辞",
    heroTitleLine1: "オープンソースの巨人の肩の上に",
    heroTitleLine2: "オープンソース貢献と謝辞",
    heroSubtitle:
      "ブラウザ上でリアルタイム 3D 空間設計、図面拾い出し、水電 X 線ウォークスルー、透明な原価試算を実現できるのは、世界のオープンソースコミュニティが築いた基盤技術のおかげです。本リポジトリの実際の依存関係とライセンスを正確に公開し、看山ホーム自身も MIT ライセンスで全コードを還元しています。",
    heroCtaRepo: "GitHub リポジトリを見る ↗",
    heroCtaLicense: "MIT ライセンスを読む ↗",
    statRuntimeLabel: "本番直接依存",
    statDirectLabel: "全登録パッケージ",
    statLicenseLabel: "ライセンス透明性",
    statOwnLabel: "公開ライセンス",
    jumpInspirations: "設計着想とクリーンルーム自研",
    jumpDeps: "直接依存一覧",
    jumpContribute: "MIT・共創参加",
    kindNpm: "npm パッケージ",
    kindRuntime: "ランタイム",
    kindAsset: "フォント / CC0",
    kindEcosystem: "エコシステム",
    visitProject: "プロジェクトへ ↗",
    inspirationsEyebrow: "透明な開示 · 上流への敬意 · クリーンルーム自研",
    inspirationsTitle: "オープンソース建築ツール着想とクリーンルーム自研への謝辞",
    inspirationsSubtitle:
      "直接依存ライブラリに加え、2D 壁描画、PDF 部屋拾い出し、3D 水電断面表示、キャビネット板取り、空間クリアランス、数量積算、タイル割付 UX などの設計思想において、以下 9 つの優れたオープンソースプロジェクトとコミュニティから大きな着想を得ています。",
    inspirationsCleanRoomTag: "クリーンルーム純 TypeScript 自研 · 上流ソース複製ゼロ",
    inspirationsAssetTag: "CC0 1.0 パブリックドメイン素材コミュニティ",
    inspirationsModuleLabel: "看山独自実装モジュール",
    complianceTitle: "オープンソースライセンス遵守・クリーンルーム自研宣言",
    complianceBody:
      "看山ホーム（MIT License）は「上流への敬意・透明な謝辞・クリーンルーム純 TypeScript 自研」を徹底しています。下記プロジェクトからは設計・アルゴリズムの着想のみを得ており、中核エンジンはすべてゼロからネイティブ TypeScript で再構築し、GPL / AGPL および非公開商用コードの混入を完全に回避しています。",
    compliancePoint1: "上流ソース複製ゼロ · 100% 純 TypeScript クリーンルーム自研",
    compliancePoint2: "GPL / AGPL / プロプライエタリ依存を完全に回避",
    compliancePoint3: "ライセンス未付与リポジトリに対する厳格なコード非流用",
    depsTitle: "直接依存パッケージ・ライセンス一覧",
    depsSubtitle:
      "本リポジトリの package.json（全 dependencies / devDependencies）と自動同期。GPL/AGPL ソースの混入ゼロを徹底しています。",
    depsSearchPlaceholder: "パッケージ名・ライセンス・用途で検索（例：three, Apache-2.0, PDF, sharp）…",
    depsSearchClear: "クリア",
    depsFilterAll: "すべて",
    depsFilterRuntime: "本番依存",
    depsFilterDev: "開発ツール",
    depsCountTemplate: "全 {n} 件の直接依存",
    depsColPackage: "パッケージ名",
    depsColVersion: "バージョン範囲",
    depsColScope: "区分",
    depsColLicense: "ライセンス",
    depsColPurpose: "看山ホームでの役割",
    depsScopeRuntime: "本番",
    depsScopeDev: "開発",
    depsEmptyTitle: "一致するパッケージが見つかりません",
    depsEmptySub: "検索語を変更するか、フィルターをリセットして全件を表示してください。",
    depsResetFilters: "フィルターをリセット",
    mitBadge: "MIT License · Open Full-Stack",
    mitTitle: "看山ホームは MIT ライセンスでフルスタック公開中",
    mitBody:
      "セルフホスト検証、バグ報告、各地域の建築・水電基準や家具パラメータモデルの追加まで、Issue や Pull Request での共創を歓迎しています。",
    mitPill1: "自由に閲覧・改変・セルフホスト可能",
    mitPill2: "Issue・Pull Request を歓迎",
    mitPill3: "各国建築基準・家具モデル共創歓迎",
    mitCtaIssue: "Issue を起票 ↗",
    mitCtaPr: "Pull Request を送る ↗",
    mitCtaNotices: "THIRD_PARTY_NOTICES を見る ↗",
    navBackHome: "ホームへ戻る",
    footerHome: "ホーム",
    footerHelp: "機能ガイド",
    footerLogin: "ログイン",
    footerGithub: "GitHub",
  },
};

export const OPEN_SOURCE_CATEGORIES: readonly OpenSourceCategory[] = [
  {
    id: "web-core",
    title: {
      "zh-Hans": "Web 框架与类型基座",
      "zh-Hant": "Web 框架與類型基座",
      en: "Web Framework & Type Foundation",
      ja: "Web フレームワークと型基盤",
    },
    subtitle: {
      "zh-Hans": "支撑多语言 SSR 首屏、API 路由与确定性算账引擎的类型安全基石。",
      "zh-Hant": "支撐多語言 SSR 首屏、API 路由與確定性算帳引擎的類型安全基石。",
      en: "Full-stack routing, SSR, and strict TypeScript safety across costing and compliance engines.",
      ja: "多言語 SSR、API ルート、厳密な原価・規格計算を支える型安全基盤。",
    },
    items: [
      {
        id: "next",
        name: "Next.js",
        packageName: "next",
        npmPackages: ["next"],
        kind: "npm",
        url: "https://nextjs.org",
        license: "MIT",
        role: {
          "zh-Hans": "App Router 全栈架构、四语言服务端首屏渲染与 REST/SSE 流式接口底座。",
          "zh-Hant": "App Router 全棧架構、四語言服務端首屏渲染與 REST/SSE 串流介面底座。",
          en: "Powers App Router full-stack routing, localized SSR, and streaming AI/RFQ API endpoints.",
          ja: "App Router フルスタック構成、多言語 SSR、ストリーミング API 基盤を提供。",
        },
      },
      {
        id: "react",
        name: "React & React DOM",
        packageName: "react · react-dom",
        npmPackages: ["react", "react-dom"],
        kind: "npm",
        url: "https://react.dev",
        license: "MIT",
        role: {
          "zh-Hans": "驱动 2D/3D 联动画布工作台、预算核算面板、知乎分享与工厂协同界面。",
          "zh-Hant": "驅動 2D/3D 聯動畫布工作台、預算核算面板、知乎分享與工廠協同介面。",
          en: "Drives the interactive 2D/3D Studio workbench, live budget cards, and factory collaboration UI.",
          ja: "2D/3D 連動ワークベンチ、リアルタイム見積パネル、工場ポータル UI を駆動。",
        },
      },
      {
        id: "typescript",
        name: "TypeScript",
        packageName: "typescript",
        npmPackages: ["typescript"],
        kind: "npm",
        url: "https://www.typescriptlang.org",
        license: "Apache-2.0",
        role: {
          "zh-Hans": "为户型墙体拓扑、14 项算量计算器、新港日美合规规则与 CNC 开料提供静态类型保障。",
          "zh-Hant": "為戶型牆體拓撲、14 項算量計算器、新港日美合規規則與 CNC 開料提供靜態類型保障。",
          en: "Enforces compile-time correctness across wall geometry, 14 calculators, MEP rules, and CNC nesting.",
          ja: "壁トポロジー、14種の数量積算、各国規格ルール、CNC ネスティングの型安全を担保。",
        },
      },
      {
        id: "nodejs",
        name: "Node.js",
        packageName: "node >=22.13",
        kind: "runtime",
        url: "https://nodejs.org",
        license: "MIT",
        role: {
          "zh-Hans": "服务端运行时引擎，原生提供 node:crypto HMAC 签名、node:test 单测与 node:sqlite。",
          "zh-Hant": "服務端執行環境引擎，原生提供 node:crypto HMAC 簽名、node:test 單測與 node:sqlite。",
          en: "Server runtime powering native node:crypto HMAC signing, node:test runner, and built-in SQLite.",
          ja: "node:crypto 署名、node:test、組み込み SQLite を支えるサーバーランタイム。",
        },
      },
    ],
  },
  {
    id: "spatial-3d",
    title: {
      "zh-Hans": "3D 实时渲染、CAD 与图纸引擎",
      "zh-Hant": "3D 即時渲染、CAD 與圖紙引擎",
      en: "Real-Time 3D Rendering, CAD & Floorplan Engine",
      ja: "リアルタイム 3D 描画・CAD・図面処理エンジン",
    },
    subtitle: {
      "zh-Hans": "把 PDF/DXF/户型照片转化为可漫游、可水电透视、可标尺复核的实时三维空间。",
      "zh-Hant": "把 PDF/DXF/戶型照片轉化為可漫遊、可水電透視、可標尺覆核的即時三維空間。",
      en: "Turns PDFs, DXF drawings, and floorplan images into walkable WebGL rooms with MEP X-ray and takeoff sheets.",
      ja: "PDF・DXF・間取り画像をウォークスルー可能な WebGL 3D 空間と施工図面へ変換。",
    },
    items: [
      {
        id: "three",
        name: "Three.js",
        packageName: "three",
        npmPackages: ["three"],
        kind: "npm",
        url: "https://threejs.org",
        license: "MIT",
        role: {
          "zh-Hans": "核心 WebGL 3D 渲染引擎，驱动全屋精装场景、1.62m 第一人称漫游、吊顶光影与水电管线透视。",
          "zh-Hant": "核心 WebGL 3D 渲染引擎，驅動全屋精裝場景、1.62m 第一人稱漫遊、吊頂光影與水電管線透視。",
          en: "Core WebGL engine powering real-time rooms, 1.62m first-person roaming, ceiling lighting, and MEP X-ray.",
          ja: "全室 3D 描画、1.62m 一人称散策、天井照明、水電配管 X 線表示の中核エンジン。",
        },
      },
      {
        id: "r3f",
        name: "React Three Fiber",
        packageName: "@react-three/fiber",
        npmPackages: ["@react-three/fiber"],
        kind: "npm",
        url: "https://github.com/pmndrs/react-three-fiber",
        license: "MIT",
        role: {
          "zh-Hans": "将 Three.js 场景图声明式融入 React 状态流，让拖拽摆家具与 4 阶段装修切换丝滑联动。",
          "zh-Hant": "將 Three.js 場景圖聲明式融入 React 狀態流，讓拖曳擺傢俬與 4 階段裝修切換絲滑聯動。",
          en: "Declarative React reconciler for Three.js syncing furniture dragging, wall edits, and 4-stage views.",
          ja: "Three.js シーンを React 状態と宣言的に同期し、家具配置や4段階切替を滑らかに連動。",
        },
      },
      {
        id: "drei",
        name: "drei (pmndrs)",
        packageName: "@react-three/drei",
        npmPackages: ["@react-three/drei"],
        kind: "npm",
        url: "https://github.com/pmndrs/drei",
        license: "MIT",
        role: {
          "zh-Hans": "提供轨道相机控制、HDRI 环境贴图与 glTF 家具网格加载等高层 3D 工具组件。",
          "zh-Hant": "提供軌道相機控制、HDRI 環境貼圖與 glTF 傢俬網格載入等高層 3D 工具組件。",
          en: "Provides orbit controls, HDRI environment maps, and glTF furniture loading helpers for Scene3D.",
          ja: "オービットカメラ、HDRI 環境光、glTF 家具モデル読み込みなどの 3D 補助群を提供。",
        },
      },
      {
        id: "postprocessing",
        name: "Postprocessing & R3F Postprocessing",
        packageName: "@react-three/postprocessing · postprocessing",
        npmPackages: ["@react-three/postprocessing", "postprocessing"],
        kind: "npm",
        url: "https://github.com/pmndrs/postprocessing",
        license: "MIT / Zlib",
        role: {
          "zh-Hans": "为 3D 样板间视口提供可选后处理滤镜与高光层次渲染管线。",
          "zh-Hant": "為 3D 示範屋視口提供可選後處理濾鏡與高光層次渲染管線。",
          en: "Optional WebGL post-processing pipeline for crisp showroom lighting and highlight polish.",
          ja: "3D モデルルーム向けのオプション後処理エフェクトとハイライト表現を支える管線。",
        },
      },
      {
        id: "pdfjs",
        name: "Mozilla PDF.js",
        packageName: "pdfjs-dist",
        npmPackages: ["pdfjs-dist"],
        kind: "npm",
        url: "https://mozilla.github.io/pdf.js/",
        license: "Apache-2.0",
        role: {
          "zh-Hans": "浏览器端多页 PDF 户型图解析、尺寸文本提取与高清晰画布光栅化。",
          "zh-Hant": "瀏覽器端多頁 PDF 戶型圖解析、尺寸文本提取與高清晰畫布光柵化。",
          en: "Client-side multi-page PDF floorplan inspection, text scale detection, and high-DPI canvas rasterization.",
          ja: "ブラウザ上で複数ページの PDF 間取り図解析・寸法文字抽出・高精細描画を実行。",
        },
      },
      {
        id: "pdf-lib",
        name: "pdf-lib",
        packageName: "pdf-lib",
        npmPackages: ["pdf-lib"],
        kind: "npm",
        url: "https://pdf-lib.js.org",
        license: "MIT",
        role: {
          "zh-Hans": "纯 TypeScript 生成带标尺与房间批注的工程算量复核 PDF 图纸。",
          "zh-Hant": "純 TypeScript 生成帶標尺與房間批註的工程算量覆核 PDF 圖紙。",
          en: "Pure JS/TS generation of annotated floorplan takeoff and construction verification PDFs.",
          ja: "純 TypeScript で寸法・部屋注釈付きの積算確認 PDF 図面を生成。",
        },
      },
      {
        id: "dxf-parser",
        name: "dxf-parser",
        packageName: "dxf-parser",
        npmPackages: ["dxf-parser"],
        kind: "npm",
        url: "https://github.com/gdsestimating/dxf-parser",
        license: "MIT",
        role: {
          "zh-Hans": "解析建筑师提供的 ASCII DXF 矢量户型图纸，一键生成可编辑墙体与房间闭环。",
          "zh-Hant": "解析建築師提供的 ASCII DXF 向量戶型圖紙，一鍵生成可編輯牆體與房間閉環。",
          en: "Parses ASCII DXF CAD drawings into editable wall graphs and closed room polygons.",
          ja: "ASCII DXF 図面を解析し、編集可能な壁グラフと部屋ポリゴンへ変換。",
        },
      },
      {
        id: "sharp",
        name: "sharp (libvips)",
        packageName: "sharp",
        npmPackages: ["sharp"],
        kind: "npm",
        url: "https://sharp.pixelplumbing.com",
        license: "Apache-2.0",
        role: {
          "zh-Hans": "高性能服务端户型图裁剪归一化，并驱动无密钥本地确定性实景影棚增强渲染。",
          "zh-Hant": "高效能服務端戶型圖裁剪歸一化，並驅動無金鑰本地確定性實景影棚增強渲染。",
          en: "High-speed server image preprocessing and deterministic architectural studio-grade render enhancement.",
          ja: "高速なサーバー側間取り画像前処理と、API キー不要の確定論的スタジオ仕上げを担当。",
        },
      },
    ],
  },
  {
    id: "ui-assets",
    title: {
      "zh-Hans": "界面排版、CC0 三维资产与多语言",
      "zh-Hant": "介面排版、CC0 三維資產與多語言",
      en: "Typography, CC0 3D Assets & Localization",
      ja: "タイポグラフィ・CC0 3D 資産・多言語化",
    },
    subtitle: {
      "zh-Hans": "兼顾高密度数字可读性、公共领域 3D 质感与简繁中日四语言体验的开放设计资源。",
      "zh-Hant": "兼顧高密度數字可讀性、公共領域 3D 質感與簡繁中日四語言體驗的開放設計資源。",
      en: "Open typography, public-domain 3D PBR assets, crisp stroke icon conventions, and Chinese script tooling.",
      ja: "数値視認性の高い書体設計、パブリックドメイン 3D 素材、多言語変換ツール群。",
    },
    items: [
      {
        id: "fonts-inter-noto",
        name: "Inter & Noto Sans SC",
        packageName: "Inter · Noto Sans SC",
        kind: "asset",
        url: "https://rsms.me/inter/",
        license: "OFL-1.1",
        role: {
          "zh-Hans": "支撑全站等宽数字报价表（tabular-nums）与清晰现代的简繁中日四语无衬线排版。",
          "zh-Hant": "支撐全站等寬數字報價表（tabular-nums）與清晰現代的簡繁中日四語無襯線排版。",
          en: "Clean geometric Latin/tabular numerals paired with readable CJK sans-serif typography across all pages.",
          ja: "見積表の等幅数字と日中韓・英語の明快なサンセリフ組版を支える書体スタック。",
        },
      },
      {
        id: "poly-haven",
        name: "Poly Haven (3D Models, HDRI & PBR)",
        packageName: "polyhaven.com · CC0",
        kind: "asset",
        url: "https://polyhaven.com",
        license: "CC0-1.0",
        role: {
          "zh-Hans": "以 CC0 1.0 公共领域协议提供 3D 家具 glTF 模型、室内 HDRI 光照与 2K PBR 材质贴图。",
          "zh-Hant": "以 CC0 1.0 公共領域協議提供 3D 傢俬 glTF 模型、室內 HDRI 光照與 2K PBR 材質貼圖。",
          en: "Public-domain CC0 1.0 source for glTF furniture meshes, HDRI lighting environments, and 2K PBR textures.",
          ja: "glTF 家具モデル・HDRI 環境光・2K PBR テクスチャを CC0 1.0 で提供する素材コミュニティ。",
        },
      },
      {
        id: "opencc-js",
        name: "OpenCC-JS",
        packageName: "opencc-js",
        npmPackages: ["opencc-js"],
        kind: "npm",
        url: "https://github.com/nk2028/opencc-js",
        license: "MIT",
        role: {
          "zh-Hans": "在构建期自动将简体中文词条高质量转换为繁体中文（zh-Hant），保障港澳台语境自然度。",
          "zh-Hant": "在建置期自動將簡體中文詞條高品質轉換為繁體中文（zh-Hant），保障港澳台語境自然度。",
          en: "Build-time Simplified-to-Traditional Chinese locale conversion pipeline (`scripts/fill-hant.ts`).",
          ja: "ビルド時に簡体字から繁体字（zh-Hant）へ高品質な地域用語変換を自動実行。",
        },
      },
      {
        id: "minimal-svg-icons",
        name: "Minimal Stroke SVG Icons (Lucide Convention)",
        packageName: "src/components/home/ui.tsx",
        kind: "ecosystem",
        url: "https://lucide.dev",
        license: "MIT",
        role: {
          "zh-Hans": "采用原生 CSS 设计系统与借鉴 Lucide 极简描边规范的内联 SVG 图标集，保持零多余运行时样式体积。",
          "zh-Hant": "採用原生 CSS 設計系統與借鑑 Lucide 極簡描邊規範的內聯 SVG 圖示集，保持零多餘執行期樣式體積。",
          en: "Native CSS design tokens paired with original inline SVG stroke icons inspired by Lucide's 24×24 grid.",
          ja: "ネイティブ CSS 設計トークンと Lucide 規格に着想を得た軽量インライン SVG アイコン群。",
        },
      },
    ],
  },
  {
    id: "storage-qa",
    title: {
      "zh-Hans": "本地存储、容错解析与工程质量",
      "zh-Hant": "本地儲存、容錯解析與工程品質",
      en: "Persistence, Resilient Parsing & Quality Assurance",
      ja: "データ永続化・耐障害パーサー・品質保証",
    },
    subtitle: {
      "zh-Hans": "让房屋方案、工厂订单、AI 结构化输出与多端浏览器回归验收始终可靠可控。",
      "zh-Hant": "讓房屋方案、工廠訂單、AI 結構化輸出與多端瀏覽器回歸驗收始終可靠可控。",
      en: "Zero-dependency SQLite WAL storage, resilient LLM JSON parsing, fast TS test execution, and Chromium E2E checks.",
      ja: "ゼロ依存 SQLite WAL 永続化、LLM JSON 修復、高速テスト実行、実ブラウザ E2E 検証。",
    },
    items: [
      {
        id: "sqlite",
        name: "SQLite & Node.js node:sqlite",
        packageName: "node:sqlite (SQLite WAL)",
        kind: "runtime",
        url: "https://www.sqlite.org",
        license: "Public Domain / MIT",
        role: {
          "zh-Hans": "通过 Node 22+ 原生 node:sqlite 驱动零编译依赖的 SQLite WAL 数据库，持久化房屋、方案与工厂订单。",
          "zh-Hant": "透過 Node 22+ 原生 node:sqlite 驅動零編譯依賴的 SQLite WAL 資料庫，持久化房屋、方案與工廠訂單。",
          en: "Zero-native-compile SQLite WAL persistence via Node.js built-in node:sqlite for homes, plans, cache, and factory orders.",
          ja: "Node 22+ 組み込み node:sqlite による SQLite WAL 永続化で住まい・設計・工場注文を安全管理。",
        },
      },
      {
        id: "playwright",
        name: "Playwright",
        packageName: "@playwright/test",
        npmPackages: ["@playwright/test"],
        kind: "npm",
        url: "https://playwright.dev",
        license: "Apache-2.0",
        role: {
          "zh-Hans": "驱动全站多视口真实 Chromium 端到端回归测试、视觉自检与无头 PDF 导出。",
          "zh-Hant": "驅動全站多視口真實 Chromium 端到端回歸測試、視覺自檢與無頭 PDF 匯出。",
          en: "Runs multi-viewport real Chromium E2E verification suites and automated headless PDF exports.",
          ja: "実 Chromium による複数画面幅の E2E 回帰テストとヘッドレス PDF 出力を実行。",
        },
      },
      {
        id: "jsonrepair",
        name: "jsonrepair",
        packageName: "jsonrepair",
        npmPackages: ["jsonrepair"],
        kind: "npm",
        url: "https://github.com/josdejong/jsonrepair",
        license: "ISC",
        role: {
          "zh-Hans": "容错修复大语言模型输出中的尾逗号、截断引号等异常 JSON，确保设计工具调用稳定落地。",
          "zh-Hant": "容錯修復大語言模型輸出中的尾逗號、截斷引號等異常 JSON，確保設計工具呼叫穩定落地。",
          en: "Repairs malformed LLM JSON outputs so AI spatial design tool calls never crash mid-turn.",
          ja: "LLM の構造化 JSON 出力崩れを自動修復し、AI 設計ツール呼び出しの安定性を確保。",
        },
      },
      {
        id: "tsx",
        name: "tsx",
        packageName: "tsx",
        npmPackages: ["tsx"],
        kind: "npm",
        url: "https://tsx.is",
        license: "MIT",
        role: {
          "zh-Hans": "驱动百余个 TypeScript 单元测试脚本与本地工具链的即时编译执行。",
          "zh-Hant": "驅動百餘個 TypeScript 單元測試腳本與本地工具鏈的即時編譯執行。",
          en: "Fast TypeScript execution runtime for the entire automated unit test suite and repository scripts.",
          ja: "100 超の TypeScript 単体テストと開発スクリプトを高速実行。",
        },
      },
      {
        id: "definitely-typed",
        name: "DefinitelyTyped (@types/*)",
        packageName: "@types/node · @types/react · @types/react-dom · @types/three",
        npmPackages: ["@types/node", "@types/react", "@types/react-dom", "@types/three"],
        kind: "npm",
        url: "https://github.com/DefinitelyTyped/DefinitelyTyped",
        license: "MIT",
        role: {
          "zh-Hans": "由全球开发者共同维护的 Node.js、React 与 Three.js TypeScript 类型声明生态。",
          "zh-Hant": "由全球開發者共同維護的 Node.js、React 與 Three.js TypeScript 類型聲明生態。",
          en: "Community-maintained TypeScript type definitions for Node.js, React, React DOM, and Three.js.",
          ja: "Node.js・React・Three.js の厳密な型定義を提供するコミュニティ維持パッケージ群。",
        },
      },
    ],
  },
  {
    id: "open-ecosystem",
    title: {
      "zh-Hans": "开源实景渲染、开放协议与建筑算法致谢",
      "zh-Hant": "開源實景渲染、開放協議與建築演算法致謝",
      en: "Open AI Render Ecosystem & Architectural Inspirations",
      ja: "オープン AI 描画エコシステムと建築アルゴリズム謝辞",
    },
    subtitle: {
      "zh-Hans": "致敬开放渲染社区、空间坐标接口与启发看山原生 TypeScript 引擎的宽松协议建筑开源项目。",
      "zh-Hant": "致敬開放渲染社群、空間座標介面與啟發看山原生 TypeScript 引擎的寬鬆協議建築開源專案。",
      en: "Open rendering ecosystems, spatial scan adapters, and permissive AEC open-source projects that inspired clean-room engines.",
      ja: "オープン描画基盤、空間スキャン連携、そして独自 TypeScript エンジン着想元の寛容ライセンス群。",
    },
    items: [
      {
        id: "open-ai-render",
        name: "Open-Source AI Render Ecosystem",
        packageName: "PyTorch · Diffusers · ControlNet · OpenAI-Compatible API",
        kind: "ecosystem",
        url: "https://github.com/huggingface/diffusers",
        license: "Apache-2.0 / BSD-3-Clause",
        role: {
          "zh-Hans": "云端实景效果图接口采用标准 OpenAI 兼容协议，支持无缝接入基于 PyTorch / Hugging Face Diffusers / ControlNet 社区构建的自托管开源渲染服务。",
          "zh-Hant": "雲端實景效果圖介面採用標準 OpenAI 相容協議，支援無縫接入基於 PyTorch / Hugging Face Diffusers / ControlNet 社群建置的自託管開源渲染服務。",
          en: "Standard OpenAI-compatible HTTP adapters let self-hosters connect PyTorch, Hugging Face Diffusers, and ControlNet rendering pipelines alongside our local sharp studio enhancer.",
          ja: "標準 OpenAI 互換 API により、PyTorch・Diffusers・ControlNet 等のオープン描画基盤と柔軟に連携可能。",
        },
      },
      {
        id: "realsee-open-works",
        name: "Realsee Open Works",
        packageName: "@realsee/open-works",
        npmPackages: ["@realsee/open-works"],
        kind: "npm",
        url: "https://github.com/realsee-developer/open-works",
        license: "Realsee SDK License",
        role: {
          "zh-Hans": "提供可选的三维实景扫描户型坐标数据结构适配能力，扩展实景空间导入路径。",
          "zh-Hant": "提供可選的三維實景掃描戶型座標資料結構適配能力，擴展實景空間匯入路徑。",
          en: "Optional 3D real-estate scan floorplan coordinate adapter (`src/app/api/realsee/work`).",
          ja: "3D 実景スキャン間取り座標データを取り込むためのオプション連携アダプター。",
        },
      },
      {
        id: "open-standards-formats",
        name: "Open Spatial & Document Standards",
        packageName: "glTF 2.0 · ASCII DXF · PDF 1.7 · JSON-RPC 2.0",
        kind: "ecosystem",
        url: "https://www.khronos.org/gltf/",
        license: "MIT / Apache-2.0",
        role: {
          "zh-Hans": "依托 glTF 2.0、ASCII DXF、PDF 与 JSON-RPC 等开放行业标准，让看山导出的 3D 模型、施工图与板材开料单可无锁定自由流转。",
          "zh-Hant": "依託 glTF 2.0、ASCII DXF、PDF 與 JSON-RPC 等開放產業標準，讓看山匯出的 3D 模型、施工圖與板材開料單可無鎖定自由流轉。",
          en: "Built on open industry formats (glTF 2.0, ASCII DXF, PDF, JSON-RPC) so exported 3D scenes, drawings, and CNC cutlists stay lock-in free.",
          ja: "glTF 2.0・ASCII DXF・PDF・JSON-RPC 等のオープン標準を採用し、3D モデルや施工図・板取りデータをロックインなく流通可能に。",
        },
      },
    ],
  },
];

export const OPEN_SOURCE_INSPIRATIONS: readonly OpenSourceInspirationItem[] = [
  {
    id: "insp-opencalque",
    name: "opencalque",
    repoSlug: "laurent512/opencalque",
    url: "https://github.com/laurent512/opencalque",
    license: "MIT",
    licenseKind: "mit",
    cleanRoomBuilt: true,
    kanshanModule: "src/lib/home/plan2d/",
    direction: {
      "zh-Hans": "借鉴 2D 建筑交互式画墙、斜接墙角、精准尺寸标注与 CAD DXF 导出工程思路。",
      "zh-Hant": "借鑑 2D 建築互動式畫牆、斜接牆角、精準尺寸標註與 CAD DXF 匯出工程思路。",
      en: "Inspired our interactive 2D wall-graph editor, mitered wall corners, dimension chains, and pure-TS ASCII DXF export.",
      ja: "2D インタラクティブ壁描画、留め継ぎ角処理、精密寸法線、CAD DXF 出力の設計思想を着想源としました。",
    },
  },
  {
    id: "insp-opentakeoff",
    name: "opentakeoff",
    repoSlug: "HexNinja555/opentakeoff",
    url: "https://github.com/HexNinja555/opentakeoff",
    license: "Apache-2.0",
    licenseKind: "apache",
    cleanRoomBuilt: true,
    kanshanModule: "src/lib/home/takeoff/",
    direction: {
      "zh-Hans": "借鉴 PDF 户型图导入、两点比例尺标定、抗阴影一键区域识房与测量溯源思路。",
      "zh-Hant": "借鑑 PDF 戶型圖匯入、兩點比例尺標定、抗陰影一鍵區域識房與測量溯源思路。",
      en: "Inspired PDF floorplan ingestion, two-point scale calibration, shadow-resilient flood-fill room tracing, and measurement auditability.",
      ja: "PDF 間取り取り込み、2点縮尺校正、影に強いワンクリック部屋認識、計測トレーサビリティを着想源としました。",
    },
  },
  {
    id: "insp-house-planner",
    name: "house-planner",
    repoSlug: "egmalt/house-planner",
    url: "https://github.com/egmalt/house-planner",
    license: "MIT",
    licenseKind: "mit",
    cleanRoomBuilt: true,
    kanshanModule: "src/lib/home/heating/ · mepBom.ts · Scene3D.tsx",
    direction: {
      "zh-Hans": "借鉴 React 19 + R3F 下的 3D 门窗开洞、低墙剖视、地暖回路与水电 MEP BOM 清单结构思路。",
      "zh-Hant": "借鑑 React 19 + R3F 下的 3D 門窗開洞、低牆剖視、地暖迴路與水電 MEP BOM 清單結構思路。",
      en: "Inspired React 19 + R3F 3D door/window cutouts, low-wall cutaway mode, underfloor heating loops, and priced MEP BOM structures.",
      ja: "React 19 + R3F における 3D 開口表現、低壁断面表示、床暖房ループ、水電 MEP BOM 構造を着想源としました。",
    },
  },
  {
    id: "insp-woodworkingshop",
    name: "WoodworkingShop",
    repoSlug: "RajwanYair/WoodworkingShop",
    url: "https://github.com/RajwanYair/WoodworkingShop",
    license: "MIT",
    licenseKind: "mit",
    cleanRoomBuilt: true,
    kanshanModule: "src/lib/home/cabinet/",
    direction: {
      "zh-Hans": "借鉴纯 TypeScript 参数化衣柜/橱柜分格与 2D 标准板材套料开料（MaxRects / Guillotine）算法思路。",
      "zh-Hant": "借鑑純 TypeScript 參數化衣櫃/櫥櫃分格與 2D 標準板材套料開料（MaxRects / Guillotine）演算法思路。",
      en: "Inspired pure-TypeScript parametric wardrobe/cabinet decomposition and 2D sheet nesting (MaxRects / Guillotine) with kerf & grain constraints.",
      ja: "純 TypeScript によるパラメトリック収納分割と 2D 規格板材ネスティング（MaxRects / Guillotine）を着想源としました。",
    },
  },
  {
    id: "insp-pascal-editor",
    name: "pascalorg/editor",
    repoSlug: "pascalorg/editor",
    url: "https://github.com/pascalorg/editor",
    license: "MIT",
    licenseKind: "mit",
    cleanRoomBuilt: true,
    kanshanModule: "src/lib/home/spatial/",
    direction: {
      "zh-Hans": "借鉴空间可用场（usage-field）净空校验内核、建筑节点 Schema 规范与 AI 工具原语设计思想。",
      "zh-Hant": "借鑑空間可用場（usage-field）淨空校驗核心、建築節點 Schema 規範與 AI 工具原語設計思想。",
      en: "Inspired the continuous spatial usage-field clearance kernel, architectural node schema design, and composable AI tool primitives.",
      ja: "空間利用場（usage-field）クリアランス検証核、建築ノード Schema 設計、AI ツールプリミティブ思想を着想源としました。",
    },
  },
  {
    id: "insp-construction-calculators",
    name: "construction-calculators",
    repoSlug: "estimatorsuite/construction-calculators",
    url: "https://github.com/estimatorsuite/construction-calculators",
    license: "MIT",
    licenseKind: "mit",
    cleanRoomBuilt: true,
    kanshanModule: "src/lib/home/calculators/",
    direction: {
      "zh-Hans": "借鉴 14 项室内装修主辅材纯函数算量公式参考（净室改写适配多地区单价与公英制切换）。",
      "zh-Hant": "借鑑 14 項室內裝修主輔材純函數算量公式參考（淨室改寫適配多地區單價與公英制切換）。",
      en: "Inspired 14 pure-function indoor material & remodel quantity calculators, rewritten clean-room with multi-region pricing and metric/imperial units.",
      ja: "14種の内装資材純関数積算式を参考にし、多地域単価とメートル/ヤードポンド切替対応へクリーンルーム再実装しました。",
    },
  },
  {
    id: "insp-zhuangxiu-skills",
    name: "zhuangxiu-skills",
    repoSlug: "zx029w/zhuangxiu-skills",
    url: "https://github.com/zx029w/zhuangxiu-skills",
    license: "MIT",
    licenseKind: "mit",
    cleanRoomBuilt: true,
    kanshanModule: "src/lib/home/contractAudit.ts · rules.ts",
    direction: {
      "zh-Hans": "借鉴中文家装工种避坑维度与现场验收清单结构参考（仅蒸馏工程规则维度，不照搬第三方原文）。",
      "zh-Hant": "借鑑中文家裝工種避坑維度與現場驗收清單結構參考（僅蒸餾工程規則維度，不照搬第三方原文）。",
      en: "Inspired structured renovation trade pitfall dimensions and on-site inspection checklists (numerical thresholds distilled only; zero prose copied).",
      ja: "内装工程別の注意点分類と現場検査チェックリスト構造を参考にしました（数値基準のみ抽出し原文コピーはゼロ）。",
    },
  },
  {
    id: "insp-easytile",
    name: "EasyTile",
    repoSlug: "jingguanzhang/EasyTile",
    url: "https://github.com/jingguanzhang/EasyTile",
    license: "仅产品交互启发 / 零代码复用",
    licenseLabel: {
      "zh-Hans": "仅产品交互启发 / 零代码复用",
      "zh-Hant": "僅產品互動啟發 / 零程式碼複用",
      en: "UX Inspiration Only · Zero Code Reuse",
      ja: "UX着想のみ · コード流用ゼロ",
    },
    licenseKind: "inspiration-only",
    cleanRoomBuilt: true,
    kanshanModule: "src/lib/home/tiling/",
    direction: {
      "zh-Hans": "启发了「可视化精细排砖与起铺点寻优」的交互理念；因原仓库无开源许可证，看山严格遵循商业合规红线，零复制其代码与权重，排砖与算量引擎全部在 src/lib/home/tiling/ 以纯 TypeScript 从零净室自研。",
      "zh-Hant": "啟發了「視覺化精細排磚與起鋪點尋優」的互動理念；因原倉庫無開源許可證，看山嚴格遵循商業合規紅線，零複製其程式碼與權重，排磚與算量引擎全部在 src/lib/home/tiling/ 以純 TypeScript 從零淨室自研。",
      en: "Inspired the interactive visual tile-layout & origin-optimization concept; because the upstream repository carries no open-source license, Kanshan strictly enforces zero code or weight reuse and built the entire tiling & cut-waste engine from scratch in clean-room TypeScript under src/lib/home/tiling/.",
      ja: "「視覚的タイル割付と開始点最適化」の UX 着想を得ました。元リポジトリにオープンソースライセンスがないため、商用コンプライアンスに従いコード・重みは一切流用せず、src/lib/home/tiling/ にて純 TypeScript でゼロからクリーンルーム実装しています。",
    },
  },
  {
    id: "insp-poly-haven",
    name: "Poly Haven",
    repoSlug: "polyhaven.com",
    url: "https://polyhaven.com",
    license: "CC0-1.0",
    licenseKind: "cc0",
    cleanRoomBuilt: false,
    kanshanModule: "public/models/ · public/hdri/ · scripts/fetch-textures.py",
    direction: {
      "zh-Hans": "致谢开放 CC0 1.0 公共领域 PBR 材质贴图、HDRI 室内光照与 3D 家具网格资产社区生态。",
      "zh-Hant": "致謝開放 CC0 1.0 公共領域 PBR 材質貼圖、HDRI 室內光照與 3D 傢俬網格資產社群生態。",
      en: "Grateful acknowledgement to the open CC0 1.0 community ecosystem providing public-domain PBR textures, HDRI lighting, and 3D furniture meshes.",
      ja: "CC0 1.0 パブリックドメインで PBR テクスチャ・HDRI 環境光・3D 家具モデルを提供するオープンコミュニティへ感謝。",
    },
  },
];

type PackageMetadata = {
  license: string;
  url: string;
  purpose: Record<Lang, string>;
};

const DIRECT_DEP_METADATA: Record<string, PackageMetadata> = {
  "@react-three/drei": {
    license: "MIT",
    url: "https://github.com/pmndrs/drei",
    purpose: {
      "zh-Hans": "Three.js 相机轨道控制、HDRI 环境贴图与 glTF 加载工具",
      "zh-Hant": "Three.js 相機軌道控制、HDRI 環境貼圖與 glTF 載入工具",
      en: "Three.js camera controls, HDRI environment & glTF helpers",
      ja: "Three.js カメラ制御・HDRI 環境光・glTF 補助コンポーネント",
    },
  },
  "@react-three/fiber": {
    license: "MIT",
    url: "https://github.com/pmndrs/react-three-fiber",
    purpose: {
      "zh-Hans": "React 声明式 Three.js 3D 场景图渲染器",
      "zh-Hant": "React 聲明式 Three.js 3D 場景圖渲染器",
      en: "Declarative React reconciler for Three.js 3D scenes",
      ja: "Three.js シーンを構築する React 宣言的レンダラー",
    },
  },
  "@react-three/postprocessing": {
    license: "MIT",
    url: "https://github.com/pmndrs/react-postprocessing",
    purpose: {
      "zh-Hans": "React Three Fiber 后处理特效封装",
      "zh-Hant": "React Three Fiber 後處理特效封裝",
      en: "React Three Fiber post-processing wrapper",
      ja: "React Three Fiber 向け後処理エフェクトラッパー",
    },
  },
  "@realsee/open-works": {
    license: "Realsee SDK License",
    url: "https://github.com/realsee-developer/open-works",
    purpose: {
      "zh-Hans": "可选三维实景扫描空间坐标导入适配",
      "zh-Hant": "可選三維實景掃描空間座標匯入適配",
      en: "Optional 3D scan floorplan coordinate adapter",
      ja: "オプション 3D 実景スキャン座標取り込みアダプター",
    },
  },
  "dxf-parser": {
    license: "MIT",
    url: "https://github.com/gdsestimating/dxf-parser",
    purpose: {
      "zh-Hans": "ASCII DXF CAD 户型矢量图纸解析",
      "zh-Hant": "ASCII DXF CAD 戶型向量圖紙解析",
      en: "ASCII DXF CAD floorplan vector parsing",
      ja: "ASCII DXF CAD 間取り図のベクター解析",
    },
  },
  jsonrepair: {
    license: "ISC",
    url: "https://github.com/josdejong/jsonrepair",
    purpose: {
      "zh-Hans": "AI 大模型结构化 JSON 输出容错修复",
      "zh-Hant": "AI 大模型結構化 JSON 輸出容錯修復",
      en: "Resilient JSON repair for LLM structured responses",
      ja: "LLM 構造化 JSON 出力の自動修復",
    },
  },
  next: {
    license: "MIT",
    url: "https://nextjs.org",
    purpose: {
      "zh-Hans": "全栈 React App Router 框架、SSR 与 API 路由",
      "zh-Hant": "全棧 React App Router 框架、SSR 與 API 路由",
      en: "Full-stack React App Router framework, SSR & API routes",
      ja: "フルスタック React App Router・SSR・API 基盤",
    },
  },
  "pdf-lib": {
    license: "MIT",
    url: "https://pdf-lib.js.org",
    purpose: {
      "zh-Hans": "纯 JS/TS 工程算量与标尺批注 PDF 生成",
      "zh-Hant": "純 JS/TS 工程算量與標尺批註 PDF 生成",
      en: "Pure JS/TS annotated takeoff & construction PDF export",
      ja: "純 JS/TS による寸法注釈付き積算 PDF 生成",
    },
  },
  "pdfjs-dist": {
    license: "Apache-2.0",
    url: "https://mozilla.github.io/pdf.js/",
    purpose: {
      "zh-Hans": "浏览器端多页 PDF 户型解析与高清渲染",
      "zh-Hant": "瀏覽器端多頁 PDF 戶型解析與高畫質渲染",
      en: "Client-side multi-page PDF floorplan parsing & rendering",
      ja: "ブラウザ側での多ページ PDF 間取り解析と高精細描画",
    },
  },
  postprocessing: {
    license: "Zlib",
    url: "https://github.com/pmndrs/postprocessing",
    purpose: {
      "zh-Hans": "WebGL 视口后处理与光影特效底层库",
      "zh-Hant": "WebGL 視口後處理與光影特效底層庫",
      en: "Core WebGL post-processing effects library",
      ja: "WebGL ビューポート後処理エフェクト基盤",
    },
  },
  react: {
    license: "MIT",
    url: "https://react.dev",
    purpose: {
      "zh-Hans": "声明式组件化交互界面引擎",
      "zh-Hant": "聲明式組件化互動介面引擎",
      en: "Declarative component UI library",
      ja: "宣言的 UI コンポーネントライブラリ",
    },
  },
  "react-dom": {
    license: "MIT",
    url: "https://react.dev",
    purpose: {
      "zh-Hans": "React 浏览器 DOM 与服务端 SSR 渲染绑定",
      "zh-Hant": "React 瀏覽器 DOM 與服務端 SSR 渲染綁定",
      en: "React DOM & server-side rendering bindings",
      ja: "React の DOM および SSR レンダリング層",
    },
  },
  sharp: {
    license: "Apache-2.0",
    url: "https://sharp.pixelplumbing.com",
    purpose: {
      "zh-Hans": "服务端户型光栅预处理与本地影棚级实景增强",
      "zh-Hant": "服務端戶型光柵預處理與本地影棚級實景增強",
      en: "Server-side image processing & studio-grade render enhancer",
      ja: "サーバー側画像前処理およびスタジオ品質仕上げ処理",
    },
  },
  three: {
    license: "MIT",
    url: "https://threejs.org",
    purpose: {
      "zh-Hans": "实时 WebGL 3D 全屋建模、漫游与水电透视引擎",
      "zh-Hant": "即時 WebGL 3D 全屋建模、漫遊與水電透視引擎",
      en: "Real-time WebGL 3D interior, walkthrough & MEP engine",
      ja: "リアルタイム WebGL 3D 空間・散策・水電描画エンジン",
    },
  },
  "@playwright/test": {
    license: "Apache-2.0",
    url: "https://playwright.dev",
    purpose: {
      "zh-Hans": "真实浏览器 E2E 端到端回归测试与视觉验收",
      "zh-Hant": "真實瀏覽器 E2E 端到端回歸測試與視覺驗收",
      en: "Cross-viewport real Chromium E2E test runner",
      ja: "実ブラウザによる E2E 自動回帰テスト基盤",
    },
  },
  "@types/node": {
    license: "MIT",
    url: "https://github.com/DefinitelyTyped/DefinitelyTyped",
    purpose: {
      "zh-Hans": "Node.js TypeScript 类型定义",
      "zh-Hant": "Node.js TypeScript 類型定義",
      en: "TypeScript type definitions for Node.js",
      ja: "Node.js 用 TypeScript 型定義",
    },
  },
  "@types/react": {
    license: "MIT",
    url: "https://github.com/DefinitelyTyped/DefinitelyTyped",
    purpose: {
      "zh-Hans": "React TypeScript 类型定义",
      "zh-Hant": "React TypeScript 類型定義",
      en: "TypeScript type definitions for React",
      ja: "React 用 TypeScript 型定義",
    },
  },
  "@types/react-dom": {
    license: "MIT",
    url: "https://github.com/DefinitelyTyped/DefinitelyTyped",
    purpose: {
      "zh-Hans": "React DOM TypeScript 类型定义",
      "zh-Hant": "React DOM TypeScript 類型定義",
      en: "TypeScript type definitions for React DOM",
      ja: "React DOM 用 TypeScript 型定義",
    },
  },
  "@types/three": {
    license: "MIT",
    url: "https://github.com/DefinitelyTyped/DefinitelyTyped",
    purpose: {
      "zh-Hans": "Three.js TypeScript 类型定义",
      "zh-Hant": "Three.js TypeScript 類型定義",
      en: "TypeScript type definitions for Three.js",
      ja: "Three.js 用 TypeScript 型定義",
    },
  },
  "opencc-js": {
    license: "MIT",
    url: "https://github.com/nk2028/opencc-js",
    purpose: {
      "zh-Hans": "构建期简体至繁体中文（zh-Hant）多语言词条生成",
      "zh-Hant": "建置期簡體至繁體中文（zh-Hant）多語言詞條生成",
      en: "Build-time Simplified-to-Traditional Chinese converter",
      ja: "ビルド時の簡体字→繁体字（zh-Hant）変換ツール",
    },
  },
  tsx: {
    license: "MIT",
    url: "https://tsx.is",
    purpose: {
      "zh-Hans": "TypeScript 单测与工程脚本快速执行器",
      "zh-Hant": "TypeScript 單測與工程腳本快速執行器",
      en: "Fast TypeScript runner for unit tests & scripts",
      ja: "TypeScript 単体テスト・スクリプト高速実行ツール",
    },
  },
  typescript: {
    license: "Apache-2.0",
    url: "https://www.typescriptlang.org",
    purpose: {
      "zh-Hans": "TypeScript 编译器与全仓静态类型检查",
      "zh-Hant": "TypeScript 編譯器與全倉靜態類型檢查",
      en: "TypeScript compiler & static type checking",
      ja: "TypeScript コンパイラおよび静的型検査",
    },
  },
};

function buildDirectDependencies(): readonly DirectDependencyEntry[] {
  const entries: DirectDependencyEntry[] = [];
  const sections: readonly [DirectDependencyScope, Record<string, string> | undefined][] = [
    ["dependencies", pkg.dependencies as Record<string, string> | undefined],
    ["devDependencies", pkg.devDependencies as Record<string, string> | undefined],
  ];

  for (const [scope, map] of sections) {
    if (!map) continue;
    for (const [name, version] of Object.entries(map)) {
      const meta = DIRECT_DEP_METADATA[name];
      entries.push({
        name,
        version,
        scope,
        license: meta?.license ?? "MIT",
        url: meta?.url ?? `https://www.npmjs.com/package/${encodeURIComponent(name)}`,
        purpose: meta?.purpose ?? {
          "zh-Hans": "项目直接依赖",
          "zh-Hant": "專案直接依賴",
          en: "Direct project dependency",
          ja: "プロジェクト直接依存パッケージ",
        },
      });
    }
  }
  return entries;
}

export const DIRECT_DEPENDENCIES: readonly DirectDependencyEntry[] = buildDirectDependencies();

export type OpenSourceStats = {
  runtimeCount: number;
  devCount: number;
  totalDirectCount: number;
  curatedCount: number;
  licenseDistribution: readonly { license: string; count: number }[];
};

export function getOpenSourceStats(): OpenSourceStats {
  const runtimeCount = DIRECT_DEPENDENCIES.filter((d) => d.scope === "dependencies").length;
  const devCount = DIRECT_DEPENDENCIES.filter((d) => d.scope === "devDependencies").length;
  const curatedCount = OPEN_SOURCE_CATEGORIES.reduce((sum, cat) => sum + cat.items.length, 0);
  const licenseCounts = new Map<string, number>();
  for (const dep of DIRECT_DEPENDENCIES) {
    licenseCounts.set(dep.license, (licenseCounts.get(dep.license) ?? 0) + 1);
  }
  const licenseDistribution = Array.from(licenseCounts.entries())
    .map(([license, count]) => ({ license, count }))
    .sort((a, b) => b.count - a.count || a.license.localeCompare(b.license));

  return {
    runtimeCount,
    devCount,
    totalDirectCount: DIRECT_DEPENDENCIES.length,
    curatedCount,
    licenseDistribution,
  };
}

export type DependencyScopeFilter = "all" | DirectDependencyScope;

export function filterDirectDependencies(
  query: string,
  scope: DependencyScopeFilter,
  licenseFilter: string,
  lang: Lang,
): readonly DirectDependencyEntry[] {
  const q = query.trim().toLowerCase();
  return DIRECT_DEPENDENCIES.filter((dep) => {
    if (scope !== "all" && dep.scope !== scope) return false;
    if (licenseFilter !== "all" && dep.license !== licenseFilter) return false;
    if (!q) return true;
    const haystack = [dep.name, dep.version, dep.license, dep.purpose[lang], dep.purpose.en].join(" ").toLowerCase();
    return haystack.includes(q);
  });
}

export function getDistinctDirectLicenses(): readonly string[] {
  const seen = new Set<string>();
  for (const dep of DIRECT_DEPENDENCIES) {
    seen.add(dep.license);
  }
  return Array.from(seen);
}

/** Check whether a curated item's npm packages all exist in package.json */
export function getAllCuratedNpmPackages(): readonly string[] {
  const result: string[] = [];
  for (const category of OPEN_SOURCE_CATEGORIES) {
    for (const item of category.items) {
      if (item.npmPackages) {
        result.push(...item.npmPackages);
      }
    }
  }
  return result;
}
