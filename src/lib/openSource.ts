import type { Lang } from "@/lib/home/types";

export const GITHUB_REPO_URL = "https://github.com/chouheiwa/kanshan-home";
export const GITHUB_REPO_SHORT = "github.com/chouheiwa/kanshan-home";
export const GITHUB_LICENSE_URL = `${GITHUB_REPO_URL}/blob/main/LICENSE`;
export const GITHUB_NOTICES_URL = `${GITHUB_REPO_URL}/blob/main/THIRD_PARTY_NOTICES.md`;
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;
export const GITHUB_PULLS_URL = `${GITHUB_REPO_URL}/pulls`;
export const OPEN_SOURCE_PAGE_PATH = "/open-source";
export const OSS_LICENSE_NAME = "MIT";

export type OpenSourceCopy = {
  heroBadge: string;
  heroBadgeTitle: string;
  navLabel: string;
  navTitle: string;
  creditsNavLabel: string;
  creditsLinkLabel: string;
  creditsCardCta: string;
  footerBadge: string;
  footerTitle: string;
  footerSub: string;
  footerLinkText: string;
  footerPlazaLabel: string;
  compactLinkText: string;
};

export const OSS_COPY: Record<Lang, OpenSourceCopy> = {
  "zh-Hans": {
    heroBadge: "MIT 开源 · GitHub ↗",
    heroBadgeTitle: "看山家装 MIT 开源仓库 · 前往 GitHub 查看源码与 Star",
    navLabel: "开源源码",
    navTitle: "MIT 开源 · GitHub 仓库 (github.com/chouheiwa/kanshan-home)",
    creditsNavLabel: "开源致谢",
    creditsLinkLabel: "开源贡献与致谢",
    creditsCardCta: "开源致谢清单 →",
    footerBadge: "MIT License 开源",
    footerTitle: "开放全栈源码 · 欢迎 Star 与共创",
    footerSub: "基于 MIT 开源协议发布，支持自由查阅架构、二次开发与本地部署",
    footerLinkText: "MIT License 开源 · github.com/chouheiwa/kanshan-home ↗",
    footerPlazaLabel: "知乎黑客松 S3 参赛作品页 ↗",
    compactLinkText: "MIT 开源 · GitHub ↗",
  },
  "zh-Hant": {
    heroBadge: "MIT 開源 · GitHub ↗",
    heroBadgeTitle: "看山家裝 MIT 開源倉庫 · 前往 GitHub 查看源碼與 Star",
    navLabel: "開源碼",
    navTitle: "MIT 開源 · GitHub 倉庫 (github.com/chouheiwa/kanshan-home)",
    creditsNavLabel: "開源致謝",
    creditsLinkLabel: "開源貢獻與致謝",
    creditsCardCta: "開源致謝清單 →",
    footerBadge: "MIT License 開源",
    footerTitle: "開放全棧源碼 · 歡迎 Star 與共創",
    footerSub: "基於 MIT 開源協議發布，支援自由查閱架構、二次開發與本地部署",
    footerLinkText: "MIT License 開源 · github.com/chouheiwa/kanshan-home ↗",
    footerPlazaLabel: "知乎黑客松 S3 參賽作品頁 ↗",
    compactLinkText: "MIT 開源 · GitHub ↗",
  },
  en: {
    heroBadge: "MIT Open Source · GitHub ↗",
    heroBadgeTitle: "Kanshan Home MIT Open Source Repository · View Source & Star on GitHub",
    navLabel: "GitHub",
    navTitle: "MIT Open Source · GitHub Repository (github.com/chouheiwa/kanshan-home)",
    creditsNavLabel: "Open Source",
    creditsLinkLabel: "Open Source Credits",
    creditsCardCta: "Open Source Credits →",
    footerBadge: "MIT Open Source",
    footerTitle: "Open Full-Stack Codebase · Star & Contribute",
    footerSub: "Released under the MIT License — explore the architecture, fork, or self-host freely",
    footerLinkText: "MIT License Open Source · github.com/chouheiwa/kanshan-home ↗",
    footerPlazaLabel: "Zhihu Hackathon S3 Project ↗",
    compactLinkText: "MIT Open Source · GitHub ↗",
  },
  ja: {
    heroBadge: "MIT オープンソース · GitHub ↗",
    heroBadgeTitle: "看山ホーム MIT オープンソースリポジトリ · GitHub でソースを見る",
    navLabel: "GitHub",
    navTitle: "MIT オープンソース · GitHub リポジトリ (github.com/chouheiwa/kanshan-home)",
    creditsNavLabel: "OSS謝辞",
    creditsLinkLabel: "オープンソース謝辞",
    creditsCardCta: "OSS謝辞一覧 →",
    footerBadge: "MIT License オープンソース",
    footerTitle: "フルスタックソース公開中 · Star・共創歓迎",
    footerSub: "MIT ライセンスで公開 — アーキテクチャ閲覧・二次開発・セルフホスト可能",
    footerLinkText: "MIT License オープンソース · github.com/chouheiwa/kanshan-home ↗",
    footerPlazaLabel: "知乎ハッカソン S3 応募作品ページ ↗",
    compactLinkText: "MIT オープンソース · GitHub ↗",
  },
};
