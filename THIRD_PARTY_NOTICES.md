# Third-Party Open-Source Notices, Visual Assets & Capability Disclosure

This repository (`kanshan-home`) maintains strict commercial and hackathon license compliance. All runtime and development dependencies use permissive open-source licenses (`MIT`, `Apache-2.0`, `ISC`, or `BSD-3-Clause`), and all domain-specific CAD, 3D interior layout, costing, numeric verification, and compliance engines are clean-room native TypeScript implementations. **Zero `GPL`, `AGPL`, `LGPL`, proprietary, or unlicensed source code is vendored.**

---

## 1. Core Permissive Open-Source Dependencies

| Package | Version | License | Purpose in Kanshan Home |
| --- | --- | --- | --- |
| `next` (Next.js) | `15.5.4` | MIT | Full-stack React App Router web framework, SSR, and API routes |
| `react` / `react-dom` | `19.1.0` | MIT | Declarative UI rendering |
| `three` (Three.js) | `0.187.0` | MIT | Real-time WebGL 3D interior & architecture rendering engine |
| `@react-three/fiber` | `9.8.2` | MIT | React renderer for Three.js 3D scene graph |
| `@react-three/drei` | `10.7.6` | MIT | Permissive 3D helpers (camera controls, environment lighting, GLTF loading) |
| `@react-three/postprocessing` / `postprocessing` | `3.2.2` / `6.39.6` | MIT / Zlib | Optional viewport post-processing effects |
| `sharp` | `0.34.5` | Apache-2.0 | High-performance server-side image processing and floorplan raster pre-processing |
| `pdfjs-dist` (Mozilla PDF.js) | `^6.5.438` | Apache-2.0 | Client-side multi-page PDF floorplan inspection, text scale detection, and canvas rendering (`src/lib/home/takeoff/pdfIngest.ts`, `public/pdf.worker.min.mjs`) |
| `pdf-lib` | `^1.17.1` | MIT | Pure JS/TS PDF inspection and annotated construction/takeoff sheet generation (`src/lib/home/takeoff/markedPdf.ts`) |
| `dxf-parser` | `1.1.2` | MIT | ASCII DXF CAD floorplan parsing (`src/lib/home/cad.ts`) |
| `jsonrepair` | `3.13.1` | ISC | Resilient JSON repair for LLM structured output parsing (`src/lib/json.ts`) |
| `@realsee/open-works` | `0.1.2` | MIT | Optional 3D real-estate scan floorplan coordinate adapter (`src/app/api/realsee/work/route.ts`) |
| `@playwright/test` (Playwright) | `^1.65.1` | Apache-2.0 | End-to-end automated browser verification (`e2e/`) and headless PDF pitch export |
| `typescript` / `tsx` | `^5` / `4.20.6` | Apache-2.0 / MIT | TypeScript compiler & test/script runner |
| `opencc-js` | `1.0.5` | MIT | Build-time Simplified-to-Traditional Chinese locale generation (`scripts/fill-hant.ts`) |
| Node.js built-in `node:sqlite` | Node `>=22.13` | MIT (Node.js) | Zero-dependency SQLite WAL persistence (`src/lib/db.ts`) |

---

## 2. 图片与视觉素材来源声明（Visual & Image Assets Provenance）

Per the Zhihu Hackathon S3 visual asset & IP compliance checklist:

1. **Homepage & Showroom Visuals (`public/showcase/*.jpg`)**:
   - `public/showcase/hero-living.jpg` (1376×768), `public/showcase/showroom-cream.jpg` (1264×848), `public/showcase/showroom-kitchen.jpg` (1264×848), and `public/showcase/showroom-bedroom.jpg` (1264×848) are **project-created synthetic architectural interior illustrations** generated specifically for the Kanshan Home UI showcase. They contain zero third-party watermarks, zero scraped stock photography, and zero real homeowner photographs.
2. **Social Share / Open Graph Image (`public/og-s3.png`)**:
   - `public/og-s3.png` (1200×630 PNG) is an **original programmatic graphic** created specifically for Kanshan Home's Zhihu Hackathon S3 metadata card.
3. **3D Models & HDRI Lighting (`public/models/*`, `public/hdri/*`)**:
   - Sample 3D furniture meshes and HDRI environment maps under `public/models/` and `public/hdri/` are sourced from **Poly Haven** under **CC0 1.0 Universal (Public Domain)**.
4. **UI Icons & Brand Emblem (`src/components/home/Kanshan.tsx`, `src/components/home/ui.tsx`)**:
   - All UI icons and the minimalist geometric AI advisor mark (`Kanshan.tsx`) are **original inline SVG components** (inspired by minimal stroke conventions such as Lucide, MIT). The project does **not** use, embed, or impersonate Zhihu's Liu Kanshan character artwork or trademarked mascots.
5. **Pitch Deck Screenshots (`docs/assets/s3/*.png`)**:
   - All screenshots in `docs/assets/s3/` are **live captures rendered directly from our own running Next.js + Three.js WebGL application** using synthetic demo fixtures (zero real user data).

---

## 3. Clean-Room Native TypeScript Implementations

All specialized architectural, renovation, cabinet, and spatial algorithms in `kanshan-home` were authored from scratch in clean-room TypeScript with zero vendored third-party code and zero GPL/AGPL contamination. In keeping with open-source transparency, the following permissive projects served as high-level architectural inspirations:

1. **PDF Takeoff & Scale Calibration (`src/lib/home/takeoff/`)** — Inspired by `HexNinja555/opentakeoff` (**Apache-2.0**): two-point scale calibration, dimension-check accuracy verification, room flood-fill polygon tracing, and annotated takeoff PDF export.
2. **2D Wall Graph & CAD Export (`src/lib/home/plan2d/`)** — Inspired by `laurent512/opencalque` (**MIT**): 2D wall-graph topology, planar room closure, wall-hosted openings, dimension chains, and pure-TS ASCII DXF export.
3. **14 Indoor Material Calculators (`src/lib/home/calculators/`)** — Inspired by `estimatorsuite/construction-calculators` (**MIT**): metric-first paint, drywall, tile, flooring, waterproofing, MEP, and remodel calculators.
4. **Underfloor Heating, MEP BOM & 3D Cutaway (`src/lib/home/heating/`, `src/lib/home/mepBom.ts`, `src/components/home/Scene3D.tsx`)** — Inspired by `egmalt/house-planner` (**MIT**): heating loop layout, priced MEP BOM CSV export, and Low-Wall Cutaway view.
5. **Renovation Engineering Rules & Contract Audit (`src/lib/home/contractAudit.ts`, `src/lib/home/renoQuote.ts`, `src/lib/home/rules.ts`)** — Inspired by `zx029w/zhuangxiu-skills` (**MIT**): zero prose copied; only standard numerical inspection thresholds distilled and authored across 4 languages.
6. **Custom Cabinet Studio & 2D Sheet Nesting (`src/lib/home/cabinet/`)** — Inspired by `RajwanYair/WoodworkingShop` (**MIT**): parametric cabinet decomposition, deterministic 2D MaxRects + Guillotine sheet nesting with saw kerf & grain constraints, and DXF/CSV/glTF export.
7. **Spatial Usage-Field Clearance Kernel & Local MCP Server (`src/lib/home/spatial/`, `scripts/mcp-server.ts`)** — Inspired by `pascalorg/editor` (**MIT**): continuous 2D clearance verification and lightweight JSON-RPC 2.0 local stdio MCP adapter.

---

## 4. Official Zhihu Hackathon S3 Open Capabilities, OAuth & Synthetic Data Disclosure

In full accordance with the Zhihu Hackathon S3 open-source and reference disclosure rules (「如实披露参考和引用情况」):

- **Zhihu Open Platform APIs (`src/lib/zhihu.ts`, `src/lib/zhihuSignals.ts`, `src/lib/evidence.ts`)**:
  - Integrates with official Zhihu Open Platform APIs (`hot_list`, `zhihu_search`, `global_search`, `zhida`), configured strictly via environment variables (`ZHIHU_ACCESS_SECRET`), backed by persistent SQLite `kv_cache` and daily quota guards (`ZHIHU_DAILY_ZHIDA_BUDGET`, `DAILY_LLM_BUDGET`).
  - Retrieved community answers are strictly audited through a deterministic verbatim-quote verifier (`verifyQuoteDetailed` / `auditQuoteCandidates`) and commercial-promotion filter before display, preserving original author attribution and source URLs. When credentials are absent, the UI transparently labels offline baseline mode without exposing environment variable names.
- **Zhihu OAuth 2.0 Adapter (`src/lib/zhihuOAuth.ts`, `src/app/api/auth/zhihu/*`)**:
  - Implements standard OAuth 2.0 Authorization Code flow with **HMAC-SHA256 signed, tamper-evident short-lived state cookies** (`kanshan_zhihu_state`, 10-minute TTL, `HttpOnly`, `SameSite=Lax`, verified via `crypto.timingSafeEqual` against an environment-derived HMAC key) and strict relative `next` path validation to block open redirects.
  - Zero credentials or tokens are hardcoded. Every failure or cancellation path (e.g., `?error=access_denied`, invalid state, unverified account, upstream token error) clears the state cookie and performs a clean `302` redirect to `/login?zhihu_oauth=error&reason=...` (or `/login?zhihu_oauth=unconfigured` when OAuth env vars are unset) with a friendly Chinese UI notice.
- **LLM & Optional Vision/Render Providers (`src/lib/agent/llm.ts`, `src/lib/home/aiRender/provider.ts`)**:
  - Uses standard OpenAI-compatible HTTP interfaces configured solely via environment variables (`LLM_*`, `FLOORPLAN_VISION_*`, `PRODUCT_VISION_*`, `AI_RENDER_*`), paired with deterministic fallback engines and code-enforced numerical verification (`src/lib/numericGuard.ts`).
- **No Real User Data Statement**:
  - All seeded demo homes, sample RFQs, group-buy records, and Foshan demo factories are 100% synthetic/anonymized test fixtures containing zero real personal data or proprietary commercial records.
