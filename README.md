# 看山家裝 · Kanshan Home

**幫海外業主用中國大灣區工廠的家具配齊新家：AI 出方案，算清到岸價，用知乎上的真實經驗幫你避坑，最後直接生成發給工廠的詢價單。**

參賽方向：知乎黑客松 S3 · 賽道三「AI × 出海」。主打市場是新加坡（組屋、公寓），也支持馬來西亞、澳洲、日本、香港、美國、阿聯酋。界面語言：英語、簡體中文、繁體中文（粵語）、日語。

## 一條完整的流程

```
① 開始對話        「日系原木風，客廳加主人房，6000 新幣」
② 補充戶型        喺同一段對話上傳 PNG / DXF / DWG，或者選示意戶型
③ AI 出方案       看山師傅調用工具逐件擺放，3D 視圖實時更新（擺放由程式校驗）
④ 算清楚          到岸價：出廠價 + 海運（拼箱 / 整櫃自動選便宜的）+ 關稅 + 稅
                  電器合規：電壓、插頭、當地認證；送貨入屋：大件能否過大門和電梯
⑤ 方案對比        慳錢版 / 當前 / 品質版，同佈局、同風格，一鍵採用
⑥ 知乎經驗佐證    關鍵決策引用知乎過來人原話，引文逐字核對
⑦ 照片級效果圖    服務器上 Blender Cycles 渲染（預覽約 15 秒，高清約 70 秒）
⑧ 導出            給業主的採購清單（可分享、存 PDF）+ 給每間工廠的簡體中文詢價單
⑨ 落單流程        入住日倒排時間線 + 訂單進度；同項目（BTO）拼櫃；工廠在線回價 / 貼微信回覆 → 逐項審閱 → 採用報價後到岸價按實價計
                  驗貨清單、到貨驗收清單；一鍵生成「配家實錄」分享文章（知乎 / 小紅書）
```

到岸價除咗貨值、海運、關稅、銷售稅，仲計埋內地拖車 + 出口報關、貨運保險、上門安裝；整櫃喺 20 尺 / 40 尺高櫃之間揀最平嘅組合；
結果附可能區間（報價、運費、匯率波動）同本地中價零售對比（「約慳 48%」）。落單前檢查係一個規則庫（`src/lib/home/rules.ts`）：
電器、送貨入屋，加上當地床褥尺寸（例如新加坡 Queen 152×190，內地 1.5 米床按 150×200 做）、濕熱氣候、天然纖維檢疫、易碎件、組屋防空房。

對話可以揀「作用範圍」：全屋，或者一間 / 幾間房。揀咗房之後，看山師傅淨係改呢啲房嘅傢俬（工具層會拒絕改範圍外嘅傢俬），省錢版 / 品質版同按預算配都淨係喺呢啲房換款；3D 入面選中嘅房會高亮。

家庭成員（`src/lib/home/members.ts`）：每個人記年齡段（BB / 小朋友 / 青少年 / 成年 / 65 歲以上）、用唔用助行架或者輪椅、係唔係住家姐姐、瞓邊間房，另外記貓狗數目；有「三代同堂」「有小朋友」「三代同堂 + 姐姐」「長者夫婦」「兩人一貓」等快速範本。落單前檢查會核對：除 BB 外每人有冇床位（分咗房就逐間核對）、BB 有冇嬰兒床；長者嘅客廳座高（45 cm 以上、有扶手）同床高（45–55 cm）；助行架 / 輪椅喺床邊、座位前、櫃門前有冇 90 cm 通道，輪椅有冇 1.5 米迴轉空位；有小朋友時高櫃防傾倒、枱角圓角、碌架床、每人一張書枱；住家姐姐有冇自己嘅床同衣櫃，用防空房做姐姐房嘅限制；養貓時易抓爛嘅面料。美國市場另外檢查 STURDY 防傾倒（衣物收納櫃）、嬰兒床同碌架床嘅 CPC 證書，並寫入詢價單。目錄加咗高座梳化、高座扶手椅、加高床、單人床、碌架床、嬰兒床、兒童升降書枱、窄身衣櫃。

指北針：新增房屋嘅「戶型預覽」同工作台「戶型和牆體」右上角都有指北針，拖動指針（或者用方向鍵）對準實際嘅北方，角度存喺房屋入面（換戶型會清走）。未設定時按上北畫成虛線；看山師傅同祈禱空位提示會用到呢個方向。

家庭畫像（`src/lib/home/household.ts`）：常住人數、請客最多幾人同枱、習慣坐地、要唔要祈禱空位或神枱 / 佛龕、全家幾多對鞋、煮飯油煙大唔大。淨係記生活習慣，唔記宗教或者民族。落單前檢查會核對餐枱同沙發座位、坐地要嘅空位、祈禱空位、鞋櫃容量、近廚房嘅布藝傢俬；目錄加咗 8–10 人餐枱、伸縮餐枱、L / U 形沙發、矮枱同地墊、大地氈、神枱 / 祈禱櫃、鞋櫃，同埋輕奢、熱帶兩種風格。

術語白話（`src/lib/home/glossary.ts`）：拼箱、整櫃、立方米、ISPM-15、起訂量、詢價單、到岸價、清關、訂金、驗貨、熏蒸、電器認證、漏電保護等 21 個詞，四種語言各有一句白話。界面同看山師傅嘅回覆入面第一次出現嘅術語會加虛線，撳一下或者滑鼠移上去就睇到解釋；導出頁文末列出用到嘅術語。

尺寸單位：每間屋可以揀公制（cm / m / m²）或者英制（in / ft / sq ft），美國默認英制。家具尺寸、房間面積、送貨尺寸、床褥提示、電路點位高度同導出頁都跟住換；海運體積照用立方米（運費按呢個計），英制時附立方呎。詢價單照用厘米寫俾工廠，美國用戶嘅床褥要求附英寸。

其他輔助：按目標預算自動換款（`fit_budget`）、貼本地商店貨品描述 / 截圖「搵工廠同款」並計加入方案後嘅到岸增量、知乎正反兩方原話（`zhihu_perspectives`）。

所有數字（價格、運費、關稅、合規、能否進門）都由程式計算；大模型只負責理解需求、做決定和調用工具。對話模型可以接任意 OpenAI 兼容接口（默認 DeepSeek），在 `.env.local` 裡設定 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`。

> 目錄、工廠、價格、匯率、運費、關稅均為**示意數據**，界面和導出頁都有標註。內置戶型是按常見格局手繪的示意戶型，不對應任何真實樓盤。

## 快速開始

```bash
npm install
cp .env.example .env.local      # 填 LLM_API_KEY；知乎經驗需要 ZHIHU_ACCESS_SECRET 或本機已登入的 zhihu-cli
npm run dev                     # http://localhost:3000
```

- 不經過大模型生成示範設計：`npx tsx scripts/seed-design.ts SG en sg-hdb-4rm`，然後打開 `/?d=<id>`（會自動跳到它所在嘅房屋）。
- 數據存喺 SQLite（`data/kanshan.db`，需要 Node 22.13 或以上）。第一次啟動會自動匯入舊版 `data/homes`、`data/designs` 下嘅 JSON 文件（原文件保留）；想重新匯入就刪咗 `data/kanshan.db*` 再啟動。
- 舊數據遷移：首頁會自動把有內容嘅舊方案遷移成「房屋 + 方案」；連空方案一齊遷移用 `npx tsx scripts/migrate-homes.ts --all`。
- 智能體回歸測試（需要 key）：`npx tsx --env-file=.env.local scripts/agent-eval.ts`。
- 沒有 key 時驗證整條鏈路：`npx tsx scripts/mock-llm.ts` 啟動模擬接口，再用 `LLM_BASE_URL=http://localhost:4010/v1 LLM_API_KEY=mock npm run dev` 啟動。
- 單元測試（唔使 key）：`npx tsx --test scripts/*.test.ts`（存儲層測試用內存數據庫，唔會掂 `data/kanshan.db`）；逐項驗收：開住 dev server 再跑 `bash scripts/verify-plan.sh http://localhost:3000`。
- 「搵同款」睇截圖要視覺模型：`.env.local` 設 `PRODUCT_VISION_BASE_URL / PRODUCT_VISION_API_KEY / PRODUCT_VISION_MODEL`（冇設就用戶型識別嗰套 `FLOORPLAN_VISION_*`；都冇就只讀文字描述）。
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
src/app/page.tsx            我的房屋（入口）：每間屋一張卡，最近嗰間放大，看山師傅提醒、最近方案
src/app/homes/new/page.tsx  新增房屋：戶型（匯入 / 示意 / 遲啲加）→ 送到邊度同送貨尺寸 → 第一句需求
src/app/h/[id]/page.tsx     房屋工作台：頂欄切方案，左邊對話，中間 3D / 平面 / 360° / 效果圖，右邊到岸價同清單；
                            「房屋資料」入面改戶型同牆體、水電走線、送貨尺寸
src/lib/db.ts               SQLite 數據庫（Node 自帶 node:sqlite，唔使裝依賴），默認 data/kanshan.db，KANSHAN_DB 可改路徑
src/lib/home/store.ts       房屋表 homes + 方案表 designs；戶型、目的地、送貨尺寸、水電只存喺房屋，讀方案時合併入去；
                            樂觀鎖：一般修改衝突時重跑，智能體回合用三方合併，唔會阻住其他寫入
src/app/q/[token]/          工廠回價頁：每張詢價單一個 token，工廠只能睇同回覆嗰一張單
src/lib/home/estates.ts     樓盤註冊表（示例 BTO / 公寓項目）：揀樓盤即帶出戶型、拎鎖匙日期、拼櫃分組
src/lib/home/community.ts   同樓盤社群：戶數、全樓盤拼櫃、同戶型熱門款式、預算中位數（匿名，少過 2 戶唔顯示）
src/app/e/[id]/             同樓盤社群頁；智能體工具 estate_insights
src/lib/home/renoQuote.ts   核對本地裝修公司報價：按傢俬佈局計出嘅電路點位逐類比對（插座、燈位、開關、網口、專線、配電箱），
                            仲有逐行算術、合計、示意單價區間、LEW 持牌電工、防空房；智能體工具 review_reno_quote
src/lib/zhihuSignals.ts     知乎信號：每類「落單前要留意」配知乎相關討論（去軟廣、按讚好排序、緩存 7 日）；
                            按方案搵可以去答嘅知乎問題；導出頁「複製並打開知乎寫文章」
src/lib/home/summary.ts     房屋 / 方案摘要（卡片用嘅數字、戶型輪廓、效果圖封面）
src/app/api/homes/          房屋接口：列表、新增、改名、刪除、加方案
src/lib/home/floorplan.ts   戶型註冊表；如視戶型數據 → 3D 世界座標（與如視模型座標一致）
src/lib/home/presets.ts     內置示意戶型（新加坡組屋四房式、新加坡公寓兩房、東京 2LDK）
src/lib/home/variants.ts    方案對比：慳錢版 / 品質版（同品類、同風格換款，位置盡量不動）
src/lib/home/rfq.ts         給工廠的簡體中文詢價單（按工廠分組）
src/app/d/[id]/page.tsx     方案導出頁：採購清單 + 詢價單，可分享、可打印成 PDF
src/lib/home/catalog.ts     大灣區家居示意目錄
src/lib/home/markets.ts     目的地市場參數（示意）
src/lib/home/layout.ts      擺放引擎：校驗與自動佈置、搭配規則
src/lib/home/budget.ts      到岸預算（含內地段、保險、安裝、區間、本地零售對比）、電器合規、送貨入屋
src/lib/home/rules.ts       落單前規則庫：床褥尺寸、氣候、檢疫、易碎、當地規定
src/lib/home/household.ts   家庭畫像：校驗同規則（座位、坐地、祈禱空位、神枱、鞋櫃、油煙）
src/lib/home/members.ts     家庭成員：成員表、快速範本、床位 / 長者 / 輪椅通道 / 兒童安全 / 住家姐姐 / 貓狗規則
src/lib/home/north.ts       指北針：角度校驗、「北喺圖嘅邊個方向」嘅文字說明
src/lib/home/units.ts       尺寸單位：公制 / 英制格式化同輸入換算
src/lib/home/glossary.ts    術語白話：術語表、喺文字入面搵術語
src/lib/home/timeline.ts    入住日倒排時間線
src/lib/home/pool.ts        同項目拼櫃
src/lib/home/quotes.ts      工廠回價：校驗、規則解析、逐項審閱；quoteParse.ts 用對話模型整理微信回覆
src/lib/home/match.ts       搵工廠同款
src/lib/home/checklists.ts  驗貨清單、到貨驗收清單
src/lib/home/share.ts       配家實錄分享文章
src/app/q/[id]/[no]         工廠在線回價頁（簡體中文）
src/components/home/Flow.tsx  工作台右欄：區間 / 時間線 + 訂單進度 / 拼櫃 / 工廠回價 / 搵同款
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

## 匯入自己的戶型

1. 喺對話輸入欄點「戶型圖」，上傳不超過 5 MB 的 PNG、ASCII DXF 或 DWG。PNG 請裁到單一住戶並填寫實際闊度。CAD 優先讀取圖紙單位，無單位時可手動填寫闊度。
2. 核對房間輪廓、面積及門位，確認後會加到同一段對話。可修正房間用途、補上或移除門位。牆體核對頁用橙色列出圖紙結構標註和粗牆線索。要拆改時需由合資格專業人士核對原結構圖。
3. 在對話描述風格、材質和傢俬需求。看山師傅可以套用牆色、牆紙、地板並按匯入的房間擺放傢俬。工作室也可以手動改材質。
4. 可以同看山師傅講「睇客廳全景」。對話會顯示可打開嘅結果，工作區可逐個房間拖曳查看。需要可下載的等距柱狀全景時，點「輸出 360° 全景圖」，由 Blender 生成 2048×1024 PNG。
5. 可以喺對話叫看山師傅出水電走線，再喺工作區標示現有配電箱、進水口、排水立管及預計使用的插座與設備。工作室按房間及確認門位產生可保存的概念路線。現場核對範圍包括標高、排水坡度、保護措施與現有管線。

- **PNG**：本機先具備清晰平面線稿的輪廓和門洞識別。若要從複雜掃描讀取房間標籤或結構註記，可設定 `FLOORPLAN_VISION_BASE_URL`、`FLOORPLAN_VISION_API_KEY`、`FLOORPLAN_VISION_MODEL`。設定後 PNG 會送往該模型識別，本服務只將確認後的戶型幾何存入方案。
- **CAD**：2D 封閉房間多段線或可圍合的牆線最適合。原生 DWG 由 GNU LibreDWG 的 `dwg2dxf` 轉換，服務器可透過 `DWG2DXF_BIN` 指向可執行檔。若圖紙主要依賴未展開的塊或外部參照，先在 CAD 中展開相關圖層，再匯出 2D ASCII DXF 或 PNG。
- 自動回歸測試：`npx tsx --test scripts/home-import.test.ts`。
- 電路設計（插座、開關、分迴路、走線）單元測試：`npx tsx --test scripts/electrical.test.ts`，設計稿見 `docs/electrical.md`。

## 如視數據說明

- 首次進入工作室即可開始對話。已有方案繼續使用各自的戶型；工作室底部可為當前方案加入自己的如視 VR 分享連結。連結按方案保存在當前瀏覽器，打開時會前往如視。
- 如視掃描示意戶型使用 `@realsee/open-works` 的 `81gmMq5a7zbF9leWMk`。獨立的調試頁 `vr.html?work=<id>` 需要明確指定公開作品 ID。
- 設計擺放使用工作室選定的戶型。若要從如視匯入真實戶型並將家具疊加到 VR，需要用如視 OpenAPI 取得同一房源的戶型與 Work 數據。
- 如視 SDK 和數據集受 Realsee SDK License 約束，僅限開發和測試，公開部署前需聯繫如視。

## 3D 素材

- 写實家具模型：[Poly Haven](https://polyhaven.com)（CC0），包括 `modern_wooden_cabinet`、`coffee_table_round_01`、`dining_chair_02`、`modern_arm_chair_01`、`Shelf_01`。用 `python3 scripts/fetch-models.py <id>` 下載到 `public/models/`。
- 環境光貼圖：Poly Haven `lebombo` 1k HDRI（CC0），放在 `public/hdri/`。
- 其他家具（沙發、床、衣櫃、地毯、燈具等）和地板、瓷磚、木紋紋理都由程式生成。
