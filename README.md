# 看山家装 · Kanshan Home

**新加坡新房业主的大湾区配家助手：AI 出方案、算清到岸价、用知乎过来人的经验避坑，生成发给工厂的询价单，再和同楼盘的邻居一起拼单、一起走货。**

参赛方向：知乎黑客松 S3 · 赛道三「AI × 出海」。主打新加坡（BTO / 转售组屋、公寓），也支持马来西亚、澳洲、日本、香港、美国、阿联酋。界面语言：简体中文、英语、繁体中文（粤语）、日语。

> 商品目录、工厂、价格、汇率、运费、关税、楼盘和装修单价区间都是**示意数据**，界面和导出页都有标注。内置户型按常见格局手绘，示例楼盘不对应任何真实项目。

## 一条完整的流程

```
① 选楼盘和户型     「登加某期 BTO 四房式」→ 自动带出户型、拿钥匙日期、拼柜分组（也可以上传 PNG / DXF / DWG 户型图）
② 说需求           「日系原木风，客厅加主卧，6000 新币」
③ AI 出方案        看山师傅调用工具摆放家具，3D 实时更新；摆放、价格、合规都由程序计算
④ 算清楚           到岸价 = 出厂价 + 国内拖车报关 + 海运（拼箱 / 整柜取便宜）+ 保险 + 关税 + 销售税 + 上门安装
                   附可能区间和本地零售对比（「约省 46%」）
⑤ 下单前检查       电器认证和插头、能否进门进电梯、床垫尺寸、湿热气候、天然纤维检疫、易碎件、组屋防空房、家庭成员安全
                   每类提示配知乎上的相关讨论和一句逐字核对过的过来人原话
⑥ 方案对比         省钱版 / 当前 / 品质版，或输入目标预算自动换款（支持按选中房间局部换款）
⑦ 效果图           服务器上 Blender Cycles 渲染（M 系列 GPU 预览约 15 秒）
⑧ 导出             给自己的采购清单（可存 PDF、可发只读分享链接）+ 给每间工厂的简体中文询价单
⑨ 落单             入住日倒排时间线、订单进度；工厂在线回价 / 贴微信回复 → 逐项审阅 → 按实价算到岸价
                   验货清单、到货验收清单；「配家实录」一键复制并打开知乎写文章，附可以去回答的知乎问题
⑩ 同楼盘           社群页看邻居的匿名汇总（热门选款、预算中位数、全楼盘拼柜、匿名画廊）；发起或加入拼单，
                   截单后自动合并成按工厂分组的询价单（匿名户号、按户分开包装、阶梯价）
⑪ 装修报价核对     贴装修公司（ID）的报价或上传截图：电工项目和按家具算出的点位比，
                   定制柜（按英尺）和户型里的可用墙长比；另查逐行算术、合计、单价区间、持牌电工、防空房
```

大模型只负责理解需求、做决定和调用工具；所有数字都由程序计算。对话模型接任意 OpenAI 兼容接口（默认 DeepSeek）。一轮对话改了家具却没在最后算价格（模型忘了，或者步数用完）时，系统会自动补算，并在回复末尾附上程序生成的到岸价小结。

**两边都能用：** 海外业主这一侧是 AI 设计和算账；大湾区工厂这一侧是「工厂工作台」，集中收询价、看交期、看同楼盘拼单和海外需求，一键回价。中间是知乎过来人的经验和同楼盘社群。

## 快速开始

需要 **Node 22.13 或以上**（用到 Node 自带的 `node:sqlite`，`.nvmrc` 写的是 22.21.1）。

```bash
npm install
cp .env.example .env.local      # 填 LLM_API_KEY；知乎功能需要 ZHIHU_ACCESS_SECRET 或本机已登录的 zhihu-cli
npm run dev                     # http://localhost:3000
npm run check                   # TypeScript 类型检查 + 全部单元测试与隐私边界测试（不需要任何 key）
npm run test:e2e                # Playwright 端到端浏览器测试（自动起隔离库 + mock-llm，不需要任何 key）
```

- **自动化测试与 CI**：
  - `docs/ci/ci.yml`（复制到 `.github/workflows/` 即可启用）：Push / PR 自动执行 `npm run check`、`npm run build` 和 Playwright E2E（桌面端 + 移动端视口）；
  - `docs/ci/agent-eval.yml`（复制到 `.github/workflows/` 即可启用）：每日定时 / 手动触发真实大模型回归（需配置仓库 Secret `LLM_API_KEY`）；
  - `scripts/security-privacy.test.ts`：集中巡检 `/f/[token]`、`/q/[token]`、`/s/[token]`、`/e/[id]` 与 `SANDBOX_MODE=1` 的隐私与 Token 隔离边界。

- **数据**：存在 SQLite（`data/kanshan.db`，`KANSHAN_DB` 可改路径）。第一次启动会自动导入旧版 `data/homes`、`data/designs` 下的 JSON 文件（原文件保留）。
- **智能体回归测试**（需要 key）：`KANSHAN_DB=/tmp/eval.db npx tsx --env-file=.env.local scripts/agent-eval.ts`，16 条典型指令（含整套对标、按房间限定、家庭画像），最近两轮 16/16；工具调用成功率 97–98%（失败均为摆放引擎「放不下」守卫，智能体自行换位置恢复）（`docs/eval/latest.txt`）。
- **没有 key 时验证整条链路**：`npx tsx scripts/mock-llm.ts` 启动模拟接口，再用 `LLM_BASE_URL=http://localhost:4010/v1 LLM_API_KEY=mock npm run dev` 启动。
- **逐项验收**：开着开发服务器跑 `bash scripts/verify-plan.sh http://localhost:3000`（建议开发服务器用 `RATE_LIMIT=0` 启动）。
- **示范设计**（不经过大模型）：`npx tsx scripts/seed-design.ts SG en sg-hdb-4rm`，然后打开 `/?d=<id>`。
- **工厂工作台演示数据**：`npx tsx scripts/seed-factory-demo.ts` 建 5 户演示房屋（新加坡三户同楼盘拼单、美国有娃家庭、赶入住的澳洲业主），签发询价单、回一份价、采用一份，最后打印各工厂的工作台链接；开发环境也可以打开 `/dev/factories` 找链接。再跑一次会先删掉上次的演示房屋（名称以「[工厂演示]」开头）。
- **录入真实楼盘**：`npx tsx scripts/import-estate.ts <estate.json>`，模板见 `docs/estate-example.json`。户型可以直接给 DXF / PNG 户型图，请在 `source` 写明出处。
- **截图识别**（找同款、装修报价截图）需要视觉模型：`.env.local` 设 `PRODUCT_VISION_BASE_URL / PRODUCT_VISION_API_KEY / PRODUCT_VISION_MODEL`；没设时只能贴文字。
- **接口限流**：大模型、知乎、渲染、新建数据等接口按 IP 和方案限流，`RATE_LIMIT=0` 关闭；直接公网暴露时可设 `TRUST_PROXY=0` 防止伪造 `X-Forwarded-For`。
- **繁体文案**：新文案的繁体一栏写 `"@auto"`，运行 `npm run fill-hant` 从简体生成。
- **可选本地 MCP 服务**：`npm run mcp -- --design <design_id>` 启动零依赖 JSON-RPC 2.0 stdio MCP 服务，供 Antigravity / Claude / Cursor 等外部 AI 工具安全调用确定性算量、排砖、定制柜、空间净空与到岸价引擎，详见 [docs/mcp.md](docs/mcp.md)。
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

## 工厂工作台（大湾区工厂这一侧）

`/f/<token>`，简体中文，每家工厂一个专用链接，由平台发给入驻工厂；业主那边任何页面都不出现这个链接。

- **看山师傅帮你整理**：几张单等回价、合计货值多少；最急的一张最晚哪天要下定金；同楼盘拼单几户、合计几件、哪天截单；哪些单要写明认证（带电产品、美国 STURDY、CPC）。
- **询价单列表**：待回价在前，按交期紧迫排序。每张写明目的地和楼盘、件数、目标货值、要求交期、最晚交到集货仓的日期（按业主入住日倒排），以及程序从方案推出的需求要点：插头和认证、实木含水率、家有长者（坐高、扶手）、助行器、小孩（防倾倒、圆角）、养猫（防抓面料）、美国儿童安全、同楼盘拼单。点「去回价」进入原来的在线回价页。
- **同楼盘拼单**：户数、截单日、每款合并数量和涉及几户，方便报阶梯价。
- **海外需求洞察**：热门款、风格偏好、家庭特征；业主口碑（采用过报价的业主评的分和标签）。
- **隐私**：只给询价需要的信息，不含方案 id、户型、业主姓名和联系方式。需求要点、交期和统计都由程序算，不经过大模型。

## 刘看山

看山师傅用的是赛事开放的刘看山官方 IP 素材（待机、忙碌、挥手三段动图）。`scripts/kanshan-assets.ts` 把原始 GIF（约 1 MB 一段）转成 WebP（150–310 KB）和静态首帧；系统开启「减少动态效果」时只显示静态图。出现在对话头像、对话欢迎区（自我介绍）、等待回复时（显示正在做的那一步和已用时间）、我的房屋空状态和提醒卡片、新增房屋的户型预览空状态、加载页、导出页和分享页、工厂工作台、效果图渲染中、404 页。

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

## 覆盖更多家庭结构与出海市场

- **按房间对话**：对话区可选「作用范围」（全屋，或一个 / 多个房间）。选中房间后，看山师傅只改动所选房间的家具（工具层拒绝改动范围外的家具），右侧方案对比 / 按预算配也仅在选中房间内换款，3D 视图同步高亮所选房间。
- **家庭成员与安全规则**（`src/lib/home/members.ts`）：按年龄段（婴儿 / 儿童 / 青少年 / 成年 / 65+）、助行器或轮椅、住家帮佣、睡眠房间和猫狗数量建档，支持「三代同堂」「有娃家庭」「三代同堂 + 住家阿姨」「长者夫妇」「两人一猫」等快速模板。下单前检查自动核对床位、长者座高（≥45 cm 带扶手）与床高（45–55 cm）、轮椅/助行器 90 cm 通道与 1.5 m 回转空地、儿童高柜防倾倒 / 圆角 / 上下铺 / 书桌、帮佣房合规、防猫抓面料，以及美国市场 STURDY（16 CFR 1261）与 CPC 证书要求。
- **家庭生活习惯**（`src/lib/home/household.ts`）：记录常住人数、宴客同桌人数、席地而坐、礼拜空地 / 神台、鞋柜容量、重油烟烹饪（只记习惯，不记姓名、宗教或民族），目录补齐 8–10 人餐桌、可延伸餐桌、L / U 形沙发、矮桌地垫、鞋柜与神台柜。
- **户型指北针**（`src/lib/home/north.ts`）：新增房屋「户型预览」与工作台「户型和墙体」右上角可拖动指针（或方向键）校准实际北方，供看山师傅与礼拜空地提示参考。
- **术语白话**（`src/lib/home/glossary.ts`）：21 个跨境家居与海运术语（拼箱、整柜、立方米、ISPM-15、起订量、到岸价、防倾倒、CPC 等）提供四语白话解释；首次出现时加虚线下划线，点击/悬停即看，导出页文末自动汇总。
- **公制 / 英制切换**（`src/lib/home/units.ts`）：每套房屋可选公制（cm / m / m²）或英制（in / ft / sq ft，美国默认英制）；发给工厂的询价单保持厘米，美国床垫要求同步附英寸。

## 安全与隐私

- 方案 id 相当于编辑权限，不对外暴露：
  - 发给家人朋友的是只读分享链接 `/s/<token>`，可以重新生成让旧链接失效；
  - 发给工厂的是每张询价单专用的回价链接 `/q/<token>`，询价单号也只用方案 id 的摘要。
  - 工厂工作台 `/f/<token>` 每家工厂一个 token，由平台单独发给入驻工厂，业主那边不出现；里面只有询价需要的信息。没有账号体系前，拿到链接的人都能看到这家工厂的收件箱，所以要提醒工厂不要转发。
- 同楼盘社群只显示匿名汇总，少于 2 户的统计不显示；合并询价单只用匿名户号。
- 接口按 IP 和方案限流（`src/lib/rateLimit.ts`）。
- 没有账号体系：知道方案 id 的人可以编辑方案。正式上线前需要加登录。

## 代码结构

```
src/lib/db.ts                  SQLite（node:sqlite）：建表和迁移、键值缓存
src/lib/home/store.ts          房屋 / 方案存储：户型等房屋字段只存在房屋里，读方案时合并；乐观并发
                               （一般修改冲突时重跑，智能体回合三方合并）；回价 token、分享 token、拼单
src/lib/agent/                 智能体：llm.ts（OpenAI 兼容客户端）、tools.ts（工具含批量摆放）、agent.ts（主循环）
src/lib/home/catalog.ts        大湾区家居示意目录
src/lib/home/layout.ts         摆放引擎：校验、自动布置、搭配规则
src/lib/home/budget.ts         到岸价、电器合规、送货入屋；budgetExplain.ts 每项算法说明
src/lib/home/rules.ts          下单前规则库：床垫尺寸、气候、检疫、易碎、当地规定
src/lib/home/household.ts      家庭生活习惯校验与规则
src/lib/home/members.ts        家庭成员表、快速模板、床位 / 长者 / 轮椅通道 / 儿童安全 / 帮佣 / 宠物规则
src/lib/home/north.ts          户型指北针角度校验与文字说明
src/lib/home/units.ts          公制 / 英制格式化与换算
src/lib/home/glossary.ts       21 个跨境术语四语白话词表
src/lib/home/variants.ts       方案对比（省钱 / 品质 / 按预算自动配，支持按房间范围）
src/lib/home/rfq.ts            给工厂的简体中文询价单；quotes.ts / quoteParse.ts / quoteSubmit.ts 工厂回价
src/lib/home/timeline.ts       入住日倒排时间线；pool.ts 同项目拼柜估算
src/lib/home/estates.ts        楼盘类型和示例楼盘；estateStore.ts 数据库里的真实楼盘
src/lib/home/community.ts      同楼盘社群统计；groupOrder.ts 拼单汇总和合并询价单
src/lib/home/factoryInbox.ts   工厂工作台（纯计算）：收件箱、需求要点、统计、需求洞察、拼单、看山师傅的提醒；factoryDesk.ts 取数
src/lib/agent/priceCheck.ts    回合结束时强制算价格：是否要补算、四种语言的价格小结
src/components/home/Kanshan.tsx 刘看山形象（待机 / 忙碌 / 挥手，WebP + 静态图）
src/lib/home/renoQuote.ts      装修报价核对（电工点位、定制柜墙长）；renoQuoteParse.ts 文字 / 截图解析
src/lib/home/starter.ts        冷启动三问 → 五种风格起步方案（纯规则摆放）
src/lib/home/advisory.ts       品类级「本地做 vs 国内运」建议
src/lib/home/factoryReviews.ts 工厂匿名评价（采用报价才能评）；reviewTags.ts 标签
src/lib/home/electric/         电路设计：点位、分回路、沿墙走线、电压降（设计稿 docs/electrical.md）
src/lib/home/geometry.ts       墙段 / 门洞 / 开窗 / 效果图机位（前后端共用）
src/lib/gloss.ts               知乎原话英 / 日译文（缓存 7 天）
src/lib/zhihu.ts               知乎开放平台（HTTP 或 zhihu-cli）；evidence.ts 挑原话和逐字核对
src/lib/zhihuSignals.ts        风险提示的知乎讨论、可以回答的问题
src/lib/rateLimit.ts           接口限流
src/lib/render/                效果图：scene.ts（设计 → Blender 场景）、jobs.ts（任务队列和缓存）
src/app/                       页面：/（我的房屋）、/homes/new、/h/[id]（工作台）、/d/[id]（导出）、
                               /s/[token]（只读分享）、/q/[token]（工厂回价）、/f/[token]（工厂工作台）、/e/[id]（同楼盘社群）、
                               /dev/factories（演示入口，只在开发环境或 KANSHAN_DEMO=1 时开放）
src/components/home/           工作台界面、3D 视图（react-three-fiber）、各卡片和面板
scripts/                       单元测试（*.test.ts）、智能体回归、逐项验收、楼盘录入、繁体生成等
render/render_scene.py         Blender Cycles 渲染脚本（自动探测 Metal / OptiX / CUDA / HIP / CPU）
```

## 效果图（后端渲染）

效果图由服务器上的 Blender 渲染，浏览器只负责提交任务和等图。

- 安装 [Blender](https://www.blender.org/download/)，已在 5.2 LTS 上测试。macOS 默认路径是 `/Applications/Blender.app/Contents/MacOS/Blender`，其他位置用环境变量 `BLENDER_BIN` 指定。
- 下载渲染素材（Poly Haven，CC0，不入库）：`python3 scripts/fetch-render-assets.py`，包括地板、瓷砖、橡木饰面三套贴图和天空 HDRI（`kloofendal_48d_partly_cloudy_puresky`）。
- 单独测试：`Blender -b --factory-startup -P render/render_scene.py -- scene.json`。
- Apple M5 实测：预览约 15 秒，高清约 70 秒。首次运行要编译 GPU 内核，约 4 分钟。Intel 版 Blender 用 CPU 渲染，一张预览约 7 分钟。

## 导入自己的户型

1. 在对话输入栏点「+」或工作区「导入户型图」，上传 5 MB 以内的 PNG、ASCII DXF 或 DWG。PNG 请裁到单一住户并填写实际宽度；CAD 优先读取图纸单位。
2. 核对房间轮廓、面积和门的位置，可以修正房间用途、补上或移除门。墙体核对页用橙色列出图纸里的结构标注和粗墙线索；拆改前须由有资质的专业人士核对原结构图。
3. 在对话里描述风格、材质和家具需求，看山师傅会套用墙色、墙纸、地板，并按导入的房间摆放家具。
4. 可以让看山师傅查看房间 360° 全景或导出 2048×1024 等距柱状全景图，也可以生成水电走线和电路设计（需先在工作区标出现有配电箱、进水口、排水立管；走线与电路均为概念方案，施工须由当地持牌人员核实）。

- **PNG**：本机能识别清晰平面线稿的轮廓和门洞。要从复杂扫描件读取房间标签或结构注记，可设置 `FLOORPLAN_VISION_BASE_URL`、`FLOORPLAN_VISION_API_KEY`、`FLOORPLAN_VISION_MODEL`。
- **CAD**：2D 封闭房间多段线或可围合的墙线效果最好。DWG 由 GNU LibreDWG 的 `dwg2dxf` 转换（`DWG2DXF_BIN` 可指定路径）。若图纸主要依赖未展开的块或外部参照，请先在 CAD 中展开相关图层再导出。

## 如视数据说明

- 房屋设置里可以为当前房屋加入自己的如视 VR 分享链接，链接按房屋保存在当前浏览器。
- 如视扫描示意户型使用 `@realsee/open-works` 的 `81gmMq5a7zbF9leWMk`；独立调试页 `vr.html?work=<id>` 需要指定公开作品 ID。
- 如视 SDK 和数据集受 Realsee SDK License 约束，仅限开发和测试，公开部署前需联系如视。

## 3D 素材

- 写实家具模型：[Poly Haven](https://polyhaven.com)（CC0），包括 `modern_wooden_cabinet`、`coffee_table_round_01`、`dining_chair_02`、`modern_arm_chair_01`、`Shelf_01`，用 `python3 scripts/fetch-models.py <id>` 下载到 `public/models/`。
- 环境光贴图：Poly Haven `lebombo` 1k HDRI（CC0），放在 `public/hdri/`。
- 其他家具（沙发、床、衣柜、地毯、灯具等）和地板、瓷砖、木纹纹理由程序生成。

## 参考与引用披露

- 知乎开放平台：知乎搜索、知乎直答、问题推荐。
- 刘看山官方 IP 素材包：赛事开放（`public/kanshan/`，看山师傅的形象；WebP 和静态图由原始 GIF 转换）。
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
