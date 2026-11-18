# 看山家裝 · Kanshan Home

**幫海外業主用中國大灣區工廠的家具配齊新家：AI 出方案，算清到岸價，用知乎上的真實經驗幫你避坑，最後直接生成發給工廠的詢價單。**

參賽方向：知乎黑客松 S3 · 賽道三「AI × 出海」。主打市場是新加坡（組屋、公寓），也支持馬來西亞、澳洲、日本、香港、美國、阿聯酋。界面語言：英語、繁體中文（粵語）、日語。

## 一條完整的流程

```
① 選戶型          新加坡組屋四房式 / 新加坡公寓兩房 / 東京 2LDK / 如視實景掃描戶型
② 說需求          「日系原木風，客廳加主人房，6000 新幣」
③ AI 出方案       看山師傅調用工具逐件擺放，3D 視圖實時更新（擺放由程式校驗）
④ 算清楚          到岸價：出廠價 + 海運（拼箱 / 整櫃自動選便宜的）+ 關稅 + 稅
                  電器合規：電壓、插頭、當地認證；送貨入屋：大件能否過大門和電梯
⑤ 方案對比        慳錢版 / 當前 / 品質版，同佈局、同風格，一鍵採用
⑥ 知乎經驗佐證    關鍵決策引用知乎過來人原話，引文逐字核對
⑦ 照片級效果圖    服務器上 Blender Cycles 渲染（預覽約 15 秒，高清約 70 秒）
⑧ 導出            給業主的採購清單（可分享、存 PDF）+ 給每間工廠的簡體中文詢價單
```

所有數字（價格、運費、關稅、合規、能否進門）都由程式計算；大模型只負責理解需求、做決定和調用工具。對話模型可以接任意 OpenAI 兼容接口（默認 DeepSeek），在 `.env.local` 裡設定 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`。

> 目錄、工廠、價格、匯率、運費、關稅均為**示意數據**，界面和導出頁都有標註。內置戶型是按常見格局手繪的示意戶型，不對應任何真實樓盤。

## 快速開始

```bash
npm install
cp .env.example .env.local      # 填 LLM_API_KEY；知乎經驗需要 ZHIHU_ACCESS_SECRET 或本機已登入的 zhihu-cli
npm run dev                     # http://localhost:3000
```

- 不經過大模型生成示範設計：`npx tsx scripts/seed-design.ts SG en sg-hdb-4rm`，然後打開 `/?d=<id>`。
- 智能體回歸測試（需要 key）：`npx tsx --env-file=.env.local scripts/agent-eval.ts`。
- 沒有 key 時驗證整條鏈路：`npx tsx scripts/mock-llm.ts` 啟動模擬接口，再用 `LLM_BASE_URL=http://localhost:4010/v1 LLM_API_KEY=mock npm run dev` 啟動。
- 效果圖需要安裝 Blender，見下文「效果圖（後端渲染）」。
- 演示腳本見 `docs/demo.md`。

---

## 附：北上裝修通（報價單審閱，/quote）

> 這是項目早期方向留下的獨立工具，已從主界面導航移除，路由 `/quote` 仍可訪問。

香港業主在深圳、珠海、中山等地買樓裝修時，可以拍下內地裝修公司的報價單，交給「看山師傅」審閱。它會：

- **逐項用廣東話解釋**每一項是做甚麼，並給紅黃綠燈：有坑、要問清、合理。
- **核算金額**：由程式逐行計算數量 × 單價、管理費百分比和合計，**不靠 AI**。示例單裡藏了「管理費多收 180.5」和「合計多出 1,800」，都能抓出來。
- **列出最要留意的坑**，每個坑都附**知乎過來人的原話**。引文已在知乎原回答中逐字核對，點擊可跳到原文。
- **寫好普通話追問**，可以直接用微信發給內地裝修公司，也可以一鍵複製全部。
- **提示香港與內地的差異**：面積計法（建築面積 vs 實用面積、㎡ vs 呎）、付款節點、工期寫法、環保等級等。

參賽方向：知乎黑客松 S3 · 賽道三「AI × 出海」，對應「適配粵港澳雙城生活、跨境協同工作的 AI 解決方案」。

## 流程

```
報價單相片
  → macOS Vision 本機文字識別（相片不離開本機）
  → 知乎直答 zhida-thinking：整理成結構化項目，逐項打燈號，用粵語解釋，歸納風險、普通話追問、兩地差異
     （格式錯誤或質量不夠時自動重做一次，保留較好的結果）
  → 程式核算：逐行金額、管理費、合計
  → 每個風險點：知乎搜索過來人經驗 → 直答挑一句原話 → 逐字核對原文
```

## 運行

需要 macOS，因為文字識別使用系統自帶的 Vision 框架。

```bash
npm install
swiftc -O scripts/ocr/ocr.swift -o scripts/ocr/ocr   # 編譯本機文字識別工具
cp .env.example .env.local                            # 填入 ZHIHU_ACCESS_SECRET，或使用本機已登入的 zhihu-cli
npm run dev
```

首頁有「用示例試吓」按鈕，會使用 `public/samples/quote-sz-89.png`。這是一張虛構的示例報價單，公司並不存在。

生成隨倉庫提交的示例：

```bash
npx tsx scripts/make-demo.ts <圖片> <id>
```

## 用量

每審一張報價單大約調用知乎直答 7–10 次：審閱 1–2 次，每個風險點挑原話 1–2 次。開放平台的直答額度默認是每天 100 次。

## 結構

```
scripts/ocr/ocr.swift   本機文字識別（macOS Vision），輸出帶座標的 JSON
src/lib/review.ts       識別結果按行還原表格 → 直答審閱 → 質量檢查 → 程式核算
src/lib/evidence.ts     知乎搜索 + 挑原話 + 逐字核對
src/lib/zhihu.ts        知乎開放平台（HTTP 或 zhihu-cli），限流退避、空回覆重試
src/components/ReviewView.tsx  審閱報告頁
```

## 參考與引用披露

- 知乎開放平台：知乎搜索、知乎直答。
- 劉看山官方 IP 素材包：賽事開放。
- macOS Vision：系統自帶的文字識別。
- Next.js、React、jsonrepair：開源組件。
- 開發過程借助 AI 編碼助手完成，過程記錄見 `docs/devlog.md`。
- 本工具只提供參考，不構成法律或工程意見。


## 家裝智能體：結構

```
src/lib/home/floorplan.ts   戶型註冊表；如視戶型數據 → 3D 世界座標（與如視模型座標一致）
src/lib/home/presets.ts     內置示意戶型（新加坡組屋四房式、新加坡公寓兩房、東京 2LDK）
src/lib/home/variants.ts    方案對比：慳錢版 / 品質版（同品類、同風格換款，位置盡量不動）
src/lib/home/rfq.ts         給工廠的簡體中文詢價單（按工廠分組）
src/app/d/[id]/page.tsx     方案導出頁：採購清單 + 詢價單，可分享、可打印成 PDF
src/lib/home/catalog.ts     大灣區家居示意目錄
src/lib/home/markets.ts     目的地市場參數（示意）
src/lib/home/layout.ts      擺放引擎：校驗與自動佈置、搭配規則
src/lib/home/budget.ts      到岸預算、電器合規
src/lib/agent/llm.ts        OpenAI 兼容客戶端（工具調用）
src/lib/agent/tools.ts      智能體工具
src/lib/agent/agent.ts      智能體主循環
src/components/home/        工作室界面、3D 視圖（react-three-fiber）
public/vr.html              如視 Five SDK 實景頁（獨立頁面，使用 three@0.117）
scripts/seed-design.ts      不經過大模型，直接用工具生成示範設計
src/lib/home/geometry.ts    牆段 / 門洞 / 開窗 / 效果圖機位（前後端共用）
src/lib/render/scene.ts     設計 → Blender 場景描述
src/lib/render/jobs.ts      後端效果圖任務隊列（單併發、按場景哈希緩存）
render/render_scene.py      Blender Cycles 渲染腳本
```

## 效果圖（後端渲染）

效果圖由服務器上的 Blender 渲染，瀏覽器只負責提交任務和等圖。

- 安裝 [Blender](https://www.blender.org/download/)。已在 5.2 LTS 上測試。macOS 默認路徑是 `/Applications/Blender.app/Contents/MacOS/Blender`，其他位置可以用環境變量 `BLENDER_BIN` 指定。
- 下載渲染素材（Poly Haven，CC0，不入庫）：`python3 scripts/fetch-render-assets.py`，會下載地板、瓷磚、橡木飾面三套貼圖和天空 HDRI（`kloofendal_48d_partly_cloudy_puresky`）。
- 單獨測試：`Blender -b --factory-startup -P render/render_scene.py -- scene.json`。
- Apple M5 實測：預覽約 15 秒，高清約 70 秒。首次運行要編譯 GPU 內核，約 4 分鐘。

## 如視數據說明

- 主流程用的是內置示意戶型或如視掃描戶型；如視 VR 樣板間降級為頁面底部的外鏈示例，不在主流程裡。

- 戶型使用 `@realsee/open-works` 公開調試數據集裡的 `81gmMq5a7zbF9leWMk`。它的 VR 素材已經從 CDN 下線（實測 404），所以 VR 頁改為加載另一套仍在線的公開樣板間 `80o024DE2xyva3j5BE`，兩者不是同一套房子，頁面上已經註明。
- 要讓 AI 擺的家具疊加進用戶自己家的 VR，需要接入如視 OpenAPI，取得同一套房子的 Work 數據和戶型數據。疊加代碼已就緒（`vr.html?overlay=1`），但還沒有用真實 API 驗證。
- 如視 SDK 和數據集受 Realsee SDK License 約束，僅限開發和測試，公開部署前需聯繫如視。

## 3D 素材

- 写實家具模型：[Poly Haven](https://polyhaven.com)（CC0），包括 `modern_wooden_cabinet`、`coffee_table_round_01`、`dining_chair_02`、`modern_arm_chair_01`、`Shelf_01`。用 `python3 scripts/fetch-models.py <id>` 下載到 `public/models/`。
- 環境光貼圖：Poly Haven `lebombo` 1k HDRI（CC0），放在 `public/hdri/`。
- 其他家具（沙發、床、衣櫃、地毯、燈具等）和地板、瓷磚、木紋紋理都由程式生成。
