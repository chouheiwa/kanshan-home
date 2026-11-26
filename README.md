# 看山家装 · Kanshan Home

> **把新加坡新房业主的 3D 整屋设计，变成佛山工厂可直接开料报价的中文生产单。**
>
> 参赛赛道：**知乎黑客松 S3 · 湾区共创季（AI × 出海）** ｜ 核心架构原则：**「在涉及真金白银的场景，AI 只能决策，不能算账。」**

## 30 秒看懂我们做对了哪 4 件事（全部可验证）

1. **可信 AI 分工与实时工具流（AI 只能决策，不能算账）**：大模型只负责理解多代家庭画像、风格偏好与预算约束并调用工具；**所有 3D 零穿模校核、1220×2440 mm 板材二维排料、海运 LCL/FCL 比价、新加坡 9% IRAS GST 到岸账本**全由 TypeScript 确定性引擎计算。看山 AI 副驾内置 **3 枚一键场景胶囊**、**SSE 实时确定性步骤进度条**与气泡底「可信 AI 分工审计」条，**AI 零编造金额与尺寸**。
2. **知乎 4/4 官方开放能力 + 原话逐字核对信任层 + 双边 UGC 草稿回流**：全面接入知乎黑客松 S3 全部 4 项官方开放能力（**知乎热榜 `hot_list` · 知乎搜索 `zhihu_search` · 全网搜索 `global_search` · 直答 Agent `zhida`**），首页直出「知乎生态洞察」卡片（`GET /api/zhihu/insights`）与 **30 秒免登录极速体验**入口，并提供业主/佛山工厂**双边知乎 UGC 实录草稿生成器**与知乎 OAuth 2.0 适配层；每一条避坑引文强制通过 **`verifyQuoteDetailed()`（≥6 字逐字子串比对）+ `looksLikeAd()` 软广正则拦截**，界面顶部实时公示 **「已逐字核对通过 N 条 / 已拦截未核实或软广 M 条」**。
3. **出海双边实时履约闭环（新加坡业主 3D 设计 ⇄ 佛山工厂 `/factory` 车间）**：业主端支持 2D/3D/720° 漫游、4 语界面（简中 / 英文 / 繁中粤语 / 日语）、6 联施工图 PDF/DXF 与脱敏中文询价单；佛山工厂侧提供 `/factory` 独立 3 角色工作台，**不用学英文、不用开跨境店**即可收单、按阶梯回价并推进 6 道车间工序——工序推进后通过 `GET /api/designs/[id]/factory-progress` **秒级实时同步回业主 Studio「落单」抽屉与 `/d/[id]` 交付页**。
4. **公网多评委并发沙盒隔离 & 5 分钟 Docker 部署包**：支持 `SANDBOX_MODE=1` / `PUBLIC_ISOLATION=1`（SQLite WAL v15 `homes.user_id` + `owner_sid` 双通道隔离、官方示范屋只读防篡改 + 一键克隆），配套 `Dockerfile`、`docker-compose.yml`、`deploy/nginx.conf.example`、`GET /api/health`、`docs/DEPLOY_S3.md` 与 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) 开源合规披露；全部旧版无认证遗留路由与弃用资产已彻底清理（返回 404）。

---

## 出海双边架构一览

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  海外需求侧（新加坡 BTO/HDB、马/澳/日/港/美/阿）                             │
│  · 2D 户型/CAD/PNG 导入 + 3D 零穿模实景 + 720° 热点漫游 + AI 10 秒快渲       │
│  · 看山 AI 副驾（决策层） ──► TypeScript 确定性引擎（几何/排砖/开料/9% GST） │
│  · 知乎原话逐字核对信任层（≥6 字原话匹配 + 软广拦截遥测）                    │
│  · 同楼盘拼单（匿名户号）+ 导出 6 联施工图 / 只读分享页 /s/<token>           │
└──────────────────────────────────┬─────────────────────────────────────────┘
                                   │ 简体中文结构化 RFQ + 1220×2440mm 排料单
                                   │ （严格脱敏：不含方案 ID 与业主 PII）
                                   ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  大湾区供给侧（佛山家具与定制工厂 · /factory 工作台）                        │
│  · 3 角色权限隔离：厂长 owner / 报价员 estimator / 生产拆单 production       │
│  · 跨厂多租户硬隔离（A 厂绝不可见 B 厂询价单、报价与拼单数据）               │
│  · 收到中文尺寸、含水率、安全认证（Safety Mark / STURDY / CPC）与交期倒排    │
│  · 在线回价 / 阶梯拼单报价 → 自动回流业主端逐项审阅与实价重算                │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 真实法规 / 产业锚点 vs 示意参考边界

我们在产品界面、导出报告（`ExportView.tsx`）和代码中明确区分**已核实的真实法规/行业规则**与**示意参考数据**（见 [`src/lib/home/anchors.ts`](src/lib/home/anchors.ts)）：

| 维度 | 分类 | 锚定数值 / 规则 | 说明与数据边界 |
|---|---|---|---|
| **新加坡 IRAS 消费税（GST）** | `真实法规锚点` | **9%**（2024 年 1 月起现行法定税率） | 按 CIF 到岸完税价（货值 + 海运 + 保险 + 适用关税）由确定性引擎计税 |
| **新加坡 HDB 装修与结构规范** | `真实法规锚点` | 4-Room 典型套内 **~90–97 m²**；承重墙/防空壕（Bomb Shelter）严禁拆改；进场须申领 **Renovation Permit** | 规则库与 2D 墙体核对页自动标示禁改区与合规提醒 |
| **佛山板式定制开料标准** | `真实产业锚点` | 常规大板 **1220 × 2440 mm**、锯路损耗 **4 mm**、**MaxRects / Guillotine** 二维排料 | 精确计算用板张数、顺纹约束与利用率，直接导出工厂 DXF 排料图 |
| **跨境海运拼箱（LCL）计费规则** | `真实产业锚点` | 按 **CBM（立方米）或体积重取大** 计费，叠加起运港报关、目的港清关与本地派送 | 货量较大时自动对比 20GP / 40HQ 整柜（FCL）取更低方案 |
| **单品目录价与历史拼单折扣** | `示意参考边界` | 仅作前置预算区间估算基准 | **诚实声明**：目录出厂价、汇率与拼单折扣均为示意数据，**最终成交价以佛山工厂在 `/factory` 工作台确认报价为准** |

---

## 跨境合规与数据隐私隔离

1. **新加坡 PDPA 与零 PII 外泄设计**：
   - **只读分享页 `/s/<token>`**：发给家人朋友看方案、点赞投票，页面自动脱敏——不暴露内部方案 ID、工厂回价 Token、知乎发布入口或业主个人联系信息；支持一键重新生成 Token 使旧链接立即失效。
   - **同楼盘拼单与社群页 `/e/<id>`**：仅展示匿名聚合统计（少于 2 户不展示统计），合并询价单仅使用匿名户号（如 `Unit #1`），不泄露门牌号、姓名或联系方式。
2. **海外目标市场安全合规规则库（`src/lib/home/rules.ts`、`src/lib/home/members.ts`）**：
   - **新加坡**：230V / Type G 插头、带电产品 **Safety Mark (CPS)**、湿热气候实木含水率、HDB 防空壕禁钻孔、长者坐高/扶手与无障碍 90 cm 通道。
   - **美国**：高柜防倾倒 **STURDY Act（16 CFR 1261）** 与儿童家具 **CPC** 证书要求、120V UL/ETL 认证、英制尺寸（in / ft）自动换算。
   - **澳/日/马/港/阿**：对应电压插头、熏蒸检疫（ISPM-15 / 天然藤竹）与当地床垫内径校核。
3. **佛山工厂端 `/factory` 3 角色 RBAC 与跨厂多租户隔离**：
   - 工厂账号按 `owner`（厂长：全部权限 + 成员/档案管理）、`estimator`（报价员：RFQ 与拼单阶梯报价提交）、`production`（生产拆单员：开料单下载与 6 阶段排产推进，不可修改报价）细分权限。
   - 所有工厂 API 强制校验会话归属厂区（Tenant ID），**跨厂越权访问一律拦截（403/404）**；对外临时回价链接 `/q/<token>` 均做单据级隔离，旧版无认证临时工厂链接与演示路由已彻底移除（返回 404）。
4. **认证安全、限流与多评委并发沙盒隔离**：
   - SQLite WAL（Schema v15，`busy_timeout=5000`）服务端会话（`users` / `auth_sessions`），密码采用 Node 原生 `crypto.scryptSync` 加盐哈希与 `timingSafeEqual` 比对，签发 `HttpOnly` + `SameSite=Lax` Cookie。
   - 全站关键写接口与外部调用配备 IP + 方案级限流（`src/lib/rateLimit.ts`）；公网开启 `SANDBOX_MODE=1` 后按登录 `user_id` + 匿名 `owner_sid` 强制隔离私有房屋与拼单操作，官方示范屋只读可克隆。
   - 开源依赖与能力如实披露见 **[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)**（全量 MIT / Apache-2.0 / ISC 许可，零 GPL/AGPL 污染）。

---

## 评委测试账号与快速体验

> 完整 5 分钟路演脚本、评分对齐矩阵与 3 分钟评委 Q&A 见 **[`docs/HACKATHON_S3_PITCH.md`](docs/HACKATHON_S3_PITCH.md)**。

### 1. 一键免登录体验（推荐先看）
- **30 秒极速体验 & 5 分钟双边出海引导演示（只读零计费）**：打开首页查看「**知乎生态洞察（4/4 知乎开放能力已接入）**」，点击 **「⚡ 30 秒极速体验（免登录 3D + 工厂闭环）」** 或「观看全流程演示」直达 `/h/<demoHomeId>?demo=1`，8 步串联 2D HDB 户型 → 3D 零穿模换装 → 精细排砖 → 顶墙 → 佛山 1220×2440mm 定制拆单 → 光影水电剖视 → 720° & 可信 AI 副驾 → 9% GST 账本 / 知乎逐字核对信任层，末步一键直跳 **`/factory`** 佛山工厂视角。

### 2. 评委测试账号表

| 角色 / 视角 | 账号 | 密码 | 登录入口 | 可验证的核心能力 |
|---|---|---|---|---|
| **平台管理员 / 业主视角** | `admin` | `123456` | `/login` | 新建/编辑新加坡户型、3D/AI 对话、可信 AI 审计、知乎核对、导出 6 联施工图与询价单 |
| **佛山 A 厂 · 厂长（Owner）** | `foshan_boss` | `Foshan2026!` | `/factory` | 查看 A 厂全部中文询价单、同楼盘拼单、报价审核与生产排期 |
| **佛山 A 厂 · 报价员（Estimator）** | `foshan_quote` | `Foshan2026!` | `/factory` | 填写单品与拼单阶梯报价、套用常用贸易/包装条款模板 |
| **佛山 A 厂 · 生产跟单（Production）** | `foshan_prod` | `Foshan2026!` | `/factory` | 查看 1220×2440mm 开料单、含水率/认证要求与交货倒排（只读报价，RBAC 隔离） |
| **佛山 B 厂 · 厂长（跨厂隔离校验）** | `foshan_b_boss` | `Foshan2026!` | `/factory` | 验证**跨厂租户硬隔离**：仅见 B 厂询价单，绝不可见 A 厂订单与报价 |

### 3. 知乎 OAuth 2.0 适配层配置（环境变量驱动）

已完整内置标准 OAuth 2.0 适配层（[`src/lib/zhihuOAuth.ts`](src/lib/zhihuOAuth.ts) 及 `/api/auth/zhihu/{status,start,callback}`）：

```bash
# .env.local（参考 .env.example）
ZHIHU_OAUTH_APP_ID=your_app_id
ZHIHU_OAUTH_APP_SECRET=your_app_secret
ZHIHU_OAUTH_REDIRECT_URI=https://your-domain.com/api/auth/zhihu/callback
# 以下为默认值，可按需覆盖：
ZHIHU_OAUTH_AUTHORIZE_URL=https://www.zhihu.com/oauth/authorize
ZHIHU_OAUTH_TOKEN_URL=https://www.zhihu.com/oauth/token
ZHIHU_OAUTH_USERINFO_URL=https://www.zhihu.com/api/v4/me
ZHIHU_OAUTH_SCOPE=read
```

- `GET /api/auth/zhihu/status`：返回 `{ configured, missingEnv, authorizeBase, redirectUriConfigured }`（**绝不泄露密钥**）。
- `GET /api/auth/zhihu/start`：未配置时优雅重定向 `/login?zhihu_oauth=unconfigured`（`Accept: application/json` 返回 `503` 及缺失项提示）；配置后签发加密随机 `state`（10 分钟 `HttpOnly` `SameSite=Lax` Cookie）并校验相对 `next` 路径阻断开放重定向。
- `GET /api/auth/zhihu/callback`：`timingSafeEqual` 校验 `state` → 换取 Access Token → 拉取知乎用户资料 → 幂等写入 `users` 表（自动兼容有无 `zhihu_uid` 列）→ 签发 `kanshan_auth` 会话 Cookie 并清理临时 `state` Cookie。

---

## 快速开始与验证命令

需要 **Node 22.13+**（使用 Node 内置 `node:sqlite`，`.nvmrc` 为 `22.21.1`）。

```bash
npm install
cp .env.example .env.local      # 配置 LLM_API_KEY；知乎检索填 ZHIHU_ACCESS_SECRET；OAuth 填 ZHIHU_OAUTH_*
npm run dev                     # 启动本地开发服务：http://localhost:3000
```

### 5 分钟公网 Docker 部署（内置多评委隔离与健康检查）

```bash
cp .env.example .env            # 配置 LLM_API_KEY、ZHIHU_ACCESS_SECRET 等（SANDBOX_MODE=1 默认开启）
docker compose up -d --build    # 自动执行 SQLite WAL v15 迁移与幂等演示数据预热
curl -s http://127.0.0.1:3000/api/health
```

完整云服务器 / 腾讯云云托管（CloudRun）部署与 Nginx SSE 反代指南见 **[`docs/DEPLOY_S3.md`](docs/DEPLOY_S3.md)**（反代模板见 [`deploy/nginx.conf.example`](deploy/nginx.conf.example)）。

### 完整自动化验证（零外部 Key 即可跑通）

```bash
npm run check                   # TypeScript 严格类型检查 + 全部单元/回归/安全隔离测试
npm run build                   # Next.js 生产构建校验（Turbopack）
npm run test:e2e                # Playwright 全流程 E2E 测试（桌面 1440/1280 + 移动 390，内置隔离库与 mock-llm）
```

其他常用工具命令：
- **工厂演示数据初始化**：`npx tsx scripts/seed-factory-demo.ts`
- **智能体真实模型回归**（需 `LLM_API_KEY`）：`KANSHAN_DB=/tmp/eval.db npx tsx --env-file=.env.local scripts/agent-eval.ts`
- **本地 JSON-RPC 2.0 MCP 服务**：`npm run mcp -- --design <design_id>`（详见 [docs/mcp.md](docs/mcp.md)）
- **逐项验收脚本**：`bash scripts/verify-plan.sh http://localhost:3000`

---

## 代码结构速览

```text
src/lib/zhihu.ts                  知乎 S3 4/4 官方开放能力适配层（hot_list / zhihu_search / global_search / zhida）+ 缓存与离线基准兜底
src/app/api/zhihu/insights/       GET /api/zhihu/insights 首页知乎生态洞察（热榜 + 全网跨境法规锚点核验）
src/components/home/ZhihuInsightsCard.tsx 首页「知乎生态洞察 · 4/4 知乎开放能力已接入」纯白卡片
src/lib/home/zhihuDraft.ts        双边知乎 UGC 实录草稿生成器（业主配家实录 + 佛山源头厂交付复盘，严格零 PII 脱敏）
src/lib/zhihuOAuth.ts             知乎 OAuth 2.0 适配层（配置检测、防开放重定向、state 校验、token/profile 交换与用户同步）
src/app/api/auth/zhihu/           /api/auth/zhihu/{status,start,callback} OAuth 路由
src/app/api/designs/[id]/factory-progress/route.ts 双边实时履约同步接口（脱敏回传佛山车间 6 阶段工序与审计流水）
src/components/home/FactoryFulfillmentCard.tsx 业主端佛山工厂实时履约进度卡片（Studio 落单抽屉 + /d/[id]）
src/app/api/health/route.ts       GET /api/health 零密钥健康检查端点（Schema 版本、沙盒状态、库计数）
src/lib/evidence.ts               知乎原话逐字核对（verifyQuoteDetailed）与 CitationAuditSummary 审计统计
src/lib/zhihuSignals.ts           知乎讨论检索、软广过滤、在线遥测与离线核对闸门自检（runCitationGateSelfCheck）
src/lib/home/anchors.ts           真实法规/产业锚点（IRAS 9% GST、HDB、佛山 1220×2440mm、LCL）与可信 AI 分工策略
src/components/home/ZhihuBits.tsx 知乎信任层审计条（通过/拦截计数 + 规则展开）与双边 UGC 草稿预览弹窗（ZhihuDraftModal）
src/components/home/ChatBubble.tsx 对话气泡与「可信 AI 分工审计」条（AI 决策 vs 确定性引擎核定）
src/components/home/Kanshan.tsx   现代极简几何 SVG 徽标组件（ks-ai-emblem，支持 idle / working / wave 状态，零外部图片依赖）
src/lib/home/demoScript.ts        ?demo=1 8 步只读双边出海演示脚本与非破坏性 3D 预览增强
src/components/home/DemoDirector.tsx 沉浸式演示导播条（末步双 CTA：新建户型 /homes/new + 佛山工厂视角 /factory）
src/lib/home/cabinet/             参数化定制柜 + 1220×2440mm MaxRects/Guillotine 二维开料排料 + DXF 导出
src/lib/home/budget.ts            确定性到岸价引擎（出厂 + 拖车报关 + LCL/FCL 比价 + 保险 + 关税 + 9% GST + 安装）
src/lib/home/layout.ts            3D 零穿模几何摆放引擎与通道净空校验
src/lib/home/aiRender/            纯 Web/TS AI 10 秒快渲、局部重绘与毛坯照翻新（零本地渲染器依赖）
Dockerfile / docker-compose.yml   5 分钟公网 Docker 部署包 + scripts/docker-entrypoint.sh + deploy/nginx.conf.example
docs/DEPLOY_S3.md                 S3 公网云服务器 / 云托管部署与多评委并发验收清单
docs/HACKATHON_S3_PITCH.md        知乎黑客松 S3 产品说明计划书、评分对齐表、5 分钟路演脚本与 3 分钟 Q&A 题库（含 .html 打印版）
THIRD_PARTY_NOTICES.md            第三方开源依赖许可证清单与知乎 S3 开放能力如实披露声明
scripts/*-test.ts                 全套自动化单测（含 zhihu-4apis / bilateral-sync / isolation-deploy-cleanup / security-privacy）
```

---

## 结语

> **这套系统让一个佛山小厂不需要懂英文、不需要开跨境店，就能接到新加坡整屋定制订单。**
