# 看山家装 · Kanshan Home

**新加坡新房业主的大湾区配家助手：AI 出方案、算清到岸价、用知乎过来人的经验避坑，生成发给工厂的询价单，再和同楼盘的邻居一起拼单、一起走货。**

参赛方向：知乎黑客松 S3 · 赛道三「AI × 出海」。主打新加坡（BTO / 转售组屋、公寓），也支持马来西亚、澳洲、日本、香港、美国、阿联酋。界面语言：简体中文、英语、繁体中文（粤语）、日语。

> 商品目录、工厂、价格、汇率、运费、关税、楼盘和装修单价区间都是**示意数据**，界面和导出页都有标注。内置户型按常见格局手绘，示例楼盘不对应任何真实项目。

## 一条完整的流程

```
① 选楼盘和户型     「登加某期 BTO 四房式」→ 自动带出户型、拿钥匙日期、拼柜分组（也可以上传 PNG / DXF / DWG 户型图）
② 说需求           「日系原木风，客厅加主卧，6000 新币」
③ AI 出方案        看山师傅调用工具逐件摆放，3D 实时更新；摆放、价格、合规都由程序计算
④ 算清楚           到岸价 = 出厂价 + 国内拖车报关 + 海运（拼箱 / 整柜取便宜）+ 保险 + 关税 + 销售税 + 上门安装
                   附可能区间和本地零售对比（「约省 46%」）
⑤ 下单前检查       电器认证和插头、能否进门进电梯、床垫尺寸、湿热气候、天然纤维检疫、易碎件、组屋防空房
                   每类提示配知乎上的相关讨论和一句逐字核对过的过来人原话
⑥ 方案对比         省钱版 / 当前 / 品质版，或输入目标预算自动换款
⑦ 效果图           服务器上 Blender Cycles 渲染（M 系列 GPU 预览约 15 秒）
⑧ 导出             给自己的采购清单（可存 PDF、可发只读分享链接）+ 给每间工厂的简体中文询价单
⑨ 落单             入住日倒排时间线、订单进度；工厂在线回价 / 贴微信回复 → 逐项审阅 → 按实价算到岸价
                   验货清单、到货验收清单；「配家实录」一键复制并打开知乎写文章，附可以去回答的知乎问题
⑩ 同楼盘           社群页看邻居的匿名汇总（热门选款、预算中位数、全楼盘拼柜）；发起或加入拼单，
                   截单后自动合并成按工厂分组的询价单（匿名户号、按户分开包装、阶梯价）
⑪ 装修报价核对     贴装修公司（ID）的报价或上传截图：电工项目和按家具算出的点位比，
                   定制柜（按英尺）和户型里的可用墙长比；另查逐行算术、合计、单价区间、持牌电工、防空房
```

大模型只负责理解需求、做决定和调用工具；所有数字都由程序计算。对话模型接任意 OpenAI 兼容接口（默认 DeepSeek）。

## 快速开始
對話可以揀「作用範圍」：全屋，或者一間 / 幾間房。揀咗房之後，看山師傅淨係改呢啲房嘅傢俬（工具層會拒絕改範圍外嘅傢俬），省錢版 / 品質版同按預算配都淨係喺呢啲房換款；3D 入面選中嘅房會高亮。

家庭成員（`src/lib/home/members.ts`）：每個人記年齡段（BB / 小朋友 / 青少年 / 成年 / 65 歲以上）、用唔用助行架或者輪椅、係唔係住家姐姐、瞓邊間房，另外記貓狗數目；有「三代同堂」「有小朋友」「三代同堂 + 姐姐」「長者夫婦」「兩人一貓」等快速範本。落單前檢查會核對：除 BB 外每人有冇床位（分咗房就逐間核對）、BB 有冇嬰兒床；長者嘅客廳座高（45 cm 以上、有扶手）同床高（45–55 cm）；助行架 / 輪椅喺床邊、座位前、櫃門前有冇 90 cm 通道，輪椅有冇 1.5 米迴轉空位；有小朋友時高櫃防傾倒、枱角圓角、碌架床、每人一張書枱；住家姐姐有冇自己嘅床同衣櫃，用防空房做姐姐房嘅限制；養貓時易抓爛嘅面料。美國市場另外檢查 STURDY 防傾倒（衣物收納櫃）、嬰兒床同碌架床嘅 CPC 證書，並寫入詢價單。目錄加咗高座梳化、高座扶手椅、加高床、單人床、碌架床、嬰兒床、兒童升降書枱、窄身衣櫃。

指北針：新增房屋嘅「戶型預覽」同工作台「戶型和牆體」右上角都有指北針，拖動指針（或者用方向鍵）對準實際嘅北方，角度存喺房屋入面（換戶型會清走）。未設定時按上北畫成虛線；看山師傅同祈禱空位提示會用到呢個方向。

家庭畫像（`src/lib/home/household.ts`）：常住人數、請客最多幾人同枱、習慣坐地、要唔要祈禱空位或神枱 / 佛龕、全家幾多對鞋、煮飯油煙大唔大。淨係記生活習慣，唔記宗教或者民族。落單前檢查會核對餐枱同沙發座位、坐地要嘅空位、祈禱空位、鞋櫃容量、近廚房嘅布藝傢俬；目錄加咗 8–10 人餐枱、伸縮餐枱、L / U 形沙發、矮枱同地墊、大地氈、神枱 / 祈禱櫃、鞋櫃，同埋輕奢、熱帶兩種風格。

術語白話（`src/lib/home/glossary.ts`）：拼箱、整櫃、立方米、ISPM-15、起訂量、詢價單、到岸價、清關、訂金、驗貨、熏蒸、電器認證、漏電保護等 21 個詞，四種語言各有一句白話。界面同看山師傅嘅回覆入面第一次出現嘅術語會加虛線，撳一下或者滑鼠移上去就睇到解釋；導出頁文末列出用到嘅術語。

尺寸單位：每間屋可以揀公制（cm / m / m²）或者英制（in / ft / sq ft），美國默認英制。家具尺寸、房間面積、送貨尺寸、床褥提示、電路點位高度同導出頁都跟住換；海運體積照用立方米（運費按呢個計），英制時附立方呎。詢價單照用厘米寫俾工廠，美國用戶嘅床褥要求附英寸。

其他輔助：按目標預算自動換款（`fit_budget`）、貼本地商店貨品描述 / 截圖「搵工廠同款」並計加入方案後嘅到岸增量、知乎正反兩方原話（`zhihu_perspectives`）。

需要 **Node 22.13 或以上**（用到 Node 自带的 `node:sqlite`，`.nvmrc` 写的是 22.21.1）。

```bash
npm install
cp .env.example .env.local      # 填 LLM_API_KEY；知乎功能需要 ZHIHU_ACCESS_SECRET 或本机已登录的 zhihu-cli
npm run dev                     # http://localhost:3000
npm test                        # 全部单元测试（不需要任何 key）
```

- **数据**：存在 SQLite（`data/kanshan.db`，`KANSHAN_DB` 可改路径）。第一次启动会自动导入旧版 `data/homes`、`data/designs` 下的 JSON 文件（原文件保留）。
- **智能体回归测试**（需要 key）：`KANSHAN_DB=/tmp/eval.db npx tsx --env-file=.env.local scripts/agent-eval.ts`，16 条典型指令（含整套对标、按房间限定、家庭画像），最近两轮 16/16；工具调用成功率 97–98%（失败均为摆放引擎「放不下」守卫，智能体自行换位置恢复）（`docs/eval/latest.txt`）。
- **没有 key 时验证整条链路**：`npx tsx scripts/mock-llm.ts` 启动模拟接口，再用 `LLM_BASE_URL=http://localhost:4010/v1 LLM_API_KEY=mock npm run dev` 启动。
- **逐项验收**：开着开发服务器跑 `bash scripts/verify-plan.sh http://localhost:3000`（建议开发服务器用 `RATE_LIMIT=0` 启动）。
- **示范设计**（不经过大模型）：`npx tsx scripts/seed-design.ts SG en sg-hdb-4rm`，然后打开 `/?d=<id>`。
- **录入真实楼盘**：`npx tsx scripts/import-estate.ts <estate.json>`，模板见 `docs/estate-example.json`。户型可以直接给 DXF / PNG 户型图，请在 `source` 写明出处。
- **截图识别**（找同款、装修报价截图）需要视觉模型：`.env.local` 设 `PRODUCT_VISION_BASE_URL / PRODUCT_VISION_API_KEY / PRODUCT_VISION_MODEL`；没设时只能贴文字。
- **接口限流**：大模型、知乎、渲染、新建数据等接口按 IP 和方案限流，`RATE_LIMIT=0` 关闭。
- **繁体文案**：新文案的繁体一栏写 `"@auto"`，运行 `npm run fill-hant` 从简体生成。
- 效果图需要安装 Blender，见下文「效果图」。演示脚本见 `docs/demo.md`，开发过程见 `docs/devlog.md`。

## 知乎在产品里做什么

知乎出现在业主做决定的地方，业主的结果也回到知乎：

| 位置 | 做法 |
|---|---|
| 出方案时 | 智能体在选材、海运、工厂等关键决策时检索知乎过来人经验，引用原话并逐字核对；系统保证每个方案至少 2 条引用，其中 1 条讲海运 / 货代 |
| 权衡取舍时 | `zhihu_perspectives` 为一个取舍（实木还是板材、拼箱还是整柜）各找一句支持、一句反对的原话 |
| 下单前检查 | 每类风险提示配知乎相关讨论（去软广、按赞同排序）和一句由直答挑选、程序逐字核对的原话，核对不通过就不展示 |
| 导出页 | 配家实录（清单、到岸价拆分、时间线、踩坑、知乎引用）一键复制并打开知乎写文章；列出可以去回答的知乎问题 |

额度：搜索结果缓存 7 天、可回答的问题缓存 1 天、挑原话的结果缓存 7 天。开放平台直答默认每天 100 次。英文 / 日文界面下，知乎原话下面会附一行译文（懒加载、缓存 7 天、标注「译文」）；逐字核对仍以中文原文为准。

## 和家人一起定、对工厂放心

- **家人反馈**：只读分享页上每件家具可以 👍/👎、留一句话（匿名、每台设备一票）；业主工作台有「家人反馈」卡片汇总。配家是两个人一起定的。
- **社群画廊**：业主自愿把效果图匿名分享进同楼盘社群页——只出现效果图、户型和取整预算，没有名字和方案链接；没出过效果图不能分享，取消分享立即下架。「邻居 85㎡ 装出来什么样」比预算中位数更动人。
- **整套对标**：贴本地商店的购物车或报价单（每行一件带价格），逐件匹配工厂款，算整套到岸价比本地省多少，一键全加进方案。智能体工具 `match_set`。
- **冷启动三问**：新建房屋时「不知道要什么风格？」→ 谁住 / 风格色板 / 总预算 → 不调大模型直接生成起步方案（五种风格程序），预算给了就自动换款压进去。
- **发货前照片确认**：订单进度的验货节点附「索要照片模板」（简体中文，微信直接粘贴）：工厂按验货清单拍实拍 → 业主远程书面确认 → 再付尾款。不用飞佛山。
- **工厂匿名评价**：采用过某厂报价后才能评该厂（每方案每厂一条），评分 + 标签 + 一句话；询价单卡片和同楼盘社群页显示聚合口碑。
- **钥匙延期推演**：时间线里选延期月数 → 重排节点；没下单就整单推迟（零仓储），已下单就比工厂仓 / 货代仓的仓储费（示意费率）。
- **诚实建议**：方案对比里逐件比「到岸增量 vs 本地零售中位价」，标出「这件本地买更值」；另有品类级「哪些适合从国内买」（定制柜本地、活动家具进口、灯具要认证和持牌电工、家电本地……）。
- **直接操作**：3D / 俯视图里拖动家具直接改位置（摆放引擎校验，不合法自动回弹）；「撤销上一步」回退最近一次改动。
- **下一步提醒**：时间线一键复制第一个未完成节点的提醒文案（含计划日期和要做的事），粘贴到 WhatsApp / 微信。

## 安全与隐私

- 方案 id 相当于编辑权限，不对外暴露：
  - 发给家人朋友的是只读分享链接 `/s/<token>`，可以重新生成让旧链接失效；
  - 发给工厂的是每张询价单专用的回价链接 `/q/<token>`，询价单号也只用方案 id 的摘要。
- 同楼盘社群只显示匿名汇总，少于 2 户的统计不显示；合并询价单只用匿名户号。
- 接口按 IP 和方案限流（`src/lib/rateLimit.ts`）。
- 没有账号体系：知道方案 id 的人可以编辑方案。正式上线前需要加登录。

## 代码结构

```
src/lib/db.ts               SQLite（node:sqlite）：建表和迁移、键值缓存
src/lib/home/store.ts       房屋 / 方案存储：户型等房屋字段只存在房屋里，读方案时合并；乐观并发
                            （一般修改冲突时重跑，智能体回合三方合并）；回价 token、分享 token、拼单
src/lib/agent/              智能体：llm.ts（OpenAI 兼容客户端）、tools.ts（工具）、agent.ts（主循环）
src/lib/home/catalog.ts     大湾区家居示意目录
src/lib/home/layout.ts      摆放引擎：校验、自动布置、搭配规则
src/lib/home/budget.ts      到岸价、电器合规、送货入屋；budgetExplain.ts 每项算法说明
src/lib/home/rules.ts       下单前规则库：床垫尺寸、气候、检疫、易碎、当地规定
src/lib/home/variants.ts    方案对比、按预算自动配
src/lib/home/rfq.ts         给工厂的简体中文询价单；quotes.ts / quoteParse.ts / quoteSubmit.ts 工厂回价
src/lib/home/timeline.ts    入住日倒排时间线；pool.ts 同项目拼柜估算
src/lib/home/estates.ts     楼盘类型和示例楼盘；estateStore.ts 数据库里的真实楼盘
src/lib/home/community.ts   同楼盘社群统计；groupOrder.ts 拼单汇总和合并询价单
src/lib/home/renoQuote.ts   装修报价核对（电工点位、定制柜墙长）；renoQuoteParse.ts 文字 / 截图解析
src/lib/home/starter.ts     冷启动三问 → 五种风格起步方案（纯规则摆放）
src/lib/home/advisory.ts    品类级「本地做 vs 国内运」建议
src/lib/home/factoryReviews.ts 工厂匿名评价（采用报价才能评）；reviewTags.ts 标签
src/lib/gloss.ts            知乎原话英 / 日译文（缓存 7 天）
src/lib/home/electric/      电路设计：点位、分回路、沿墙走线、电压降（设计稿 docs/electrical.md）
src/lib/zhihu.ts            知乎开放平台（HTTP 或 zhihu-cli）；evidence.ts 挑原话和逐字核对
src/lib/zhihuSignals.ts     风险提示的知乎讨论、可以回答的问题
src/lib/rateLimit.ts        接口限流
src/lib/render/             效果图：scene.ts（设计 → Blender 场景）、jobs.ts（任务队列和缓存）
src/app/                    页面：/（我的房屋）、/homes/new、/h/[id]（工作台）、/d/[id]（导出）、
                            /s/[token]（只读分享）、/q/[token]（工厂回价）、/e/[id]（同楼盘社群）
src/components/home/        工作台界面、3D 视图（react-three-fiber）、各卡片和面板
scripts/                    单元测试（*.test.ts）、智能体回归、逐项验收、楼盘录入、繁体生成等
render/render_scene.py      Blender Cycles 渲染脚本
```

## 效果图（后端渲染）

效果图由服务器上的 Blender 渲染，浏览器只负责提交任务和等图。

- 安装 [Blender](https://www.blender.org/download/)，已在 5.2 LTS 上测试。macOS 默认路径是 `/Applications/Blender.app/Contents/MacOS/Blender`，其他位置用环境变量 `BLENDER_BIN` 指定。
- 下载渲染素材（Poly Haven，CC0，不入库）：`python3 scripts/fetch-render-assets.py`，包括地板、瓷砖、橡木饰面三套贴图和天空 HDRI。
- 单独测试：`Blender -b --factory-startup -P render/render_scene.py -- scene.json`。
- Apple M5 实测：预览约 15 秒，高清约 70 秒。首次运行要编译 GPU 内核，约 4 分钟。Intel 版 Blender 用 CPU 渲染，一张预览约 7 分钟。

## 导入自己的户型

1. 在对话输入栏点「户型图」，上传 5 MB 以内的 PNG、ASCII DXF 或 DWG。PNG 请裁到单一住户并填写实际宽度；CAD 优先读取图纸单位。
2. 核对房间轮廓、面积和门的位置，可以修正房间用途、补上或移除门。墙体核对页用橙色列出图纸里的结构标注和粗墙线索；拆改前须由有资质的专业人士核对原结构图。
3. 在对话里描述风格、材质和家具需求，看山师傅会套用墙色、墙纸、地板，并按导入的房间摆放家具。
4. 可以让看山师傅出水电走线和电路设计，再在工作区标出现有配电箱、进水口、排水立管。走线是概念方案，施工须由当地持牌人员核实。

- **PNG**：本机能识别清晰平面线稿的轮廓和门洞。要从复杂扫描件读取房间标签或结构注记，可设置 `FLOORPLAN_VISION_BASE_URL`、`FLOORPLAN_VISION_API_KEY`、`FLOORPLAN_VISION_MODEL`。
- **CAD**：2D 封闭房间多段线或可围合的墙线效果最好。DWG 由 GNU LibreDWG 的 `dwg2dxf` 转换（`DWG2DXF_BIN` 可指定路径）。

## 如视数据说明

- 工作室底部可以为当前方案加入自己的如视 VR 分享链接，链接按方案保存在当前浏览器。
- 如视扫描示意户型使用 `@realsee/open-works` 的 `81gmMq5a7zbF9leWMk`；调试页 `vr.html?work=<id>` 需要指定公开作品 ID。
- 如视 SDK 和数据集受 Realsee SDK License 约束，仅限开发和测试，公开部署前需联系如视。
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

- 写实家具模型：[Poly Haven](https://polyhaven.com)（CC0），包括 `modern_wooden_cabinet`、`coffee_table_round_01`、`dining_chair_02`、`modern_arm_chair_01`、`Shelf_01`，用 `python3 scripts/fetch-models.py <id>` 下载到 `public/models/`。
- 环境光贴图：Poly Haven `lebombo` 1k HDRI（CC0），放在 `public/hdri/`。
- 其他家具（沙发、床、衣柜、地毯、灯具等）和地板、瓷砖、木纹纹理由程序生成。

## 参考与引用披露

- 知乎开放平台：知乎搜索、知乎直答、问题推荐。
- 刘看山官方 IP 素材包：赛事开放。
- Poly Haven（CC0）、如视 Open Works（开发测试用）、OpenCC（繁体生成，开发依赖）。
- Next.js、React、three.js / react-three-fiber、dxf-parser、jsonrepair、sharp：开源组件。
- 开发过程借助 AI 编码助手完成，过程记录见 `docs/devlog.md`。
- 本工具只提供参考，不构成法律、工程或电气施工意见。

---

## 附录：北上装修通（报价单审阅，/quote）

> 项目早期方向留下的独立工具，已从主界面导航移除，路由 `/quote` 仍可访问。思路后来用到了工厂回价审阅和本地装修报价核对上。

香港业主在深圳、珠海、中山等地买楼装修时，可以拍下内地装修公司的报价单交给看山师傅审阅：逐项用粤语解释并标红黄绿灯；由程序逐行核算数量 × 单价、管理费和合计（示例单里藏的「管理费多收 180.5」「合计多出 1,800」都能抓出来）；每个风险点附逐字核对过的知乎过来人原话；写好普通话追问；提示两地在面积计法、付款节点、工期写法上的差异。

```
报价单照片 → macOS Vision 本机文字识别（照片不离开本机）
          → 知乎直答整理成结构化项目、打灯号、写解释和追问
          → 程序核算逐行金额、管理费、合计
          → 每个风险点：知乎搜索 → 直答挑原话 → 逐字核对
```

运行需要 macOS（文字识别用系统自带的 Vision）：先编译 `swiftc -O scripts/ocr/ocr.swift -o scripts/ocr/ocr`，再 `npm run dev`。首页「用示例试吓」使用 `public/samples/quote-sz-89.png`（虚构的示例报价单）。每审一张大约调用知乎直答 7–10 次。生成随仓库提交的示例：`npx tsx scripts/make-demo.ts <图片> <id>`。

相关代码：`scripts/ocr/ocr.swift`（本机文字识别）、`src/lib/review.ts`（还原表格、审阅、核算）、`src/components/ReviewView.tsx`（审阅报告页）。
