# Third-Party Open-Source Notices & Capability Disclosure

This repository (`kanshan-home`) maintains strict commercial and hackathon license compliance. All runtime and development dependencies use permissive open-source licenses (`MIT`, `Apache-2.0`, `ISC`, or `BSD-3-Clause`), and all domain-specific CAD, 3D interior layout, costing, and compliance engines are clean-room native TypeScript implementations. **Zero `GPL`, `AGPL`, `LGPL`, proprietary, or unlicensed source code is vendored.**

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
| `@playwright/test` (Playwright) | `^1.65.1` | Apache-2.0 | End-to-end automated browser verification (`e2e/`) |
| `typescript` / `tsx` | `^5` / `4.20.6` | Apache-2.0 / MIT | TypeScript compiler & test/script runner |
| `opencc-js` | `1.0.5` | MIT | Build-time Simplified-to-Traditional Chinese locale generation (`scripts/fill-hant.ts`) |
| Node.js built-in `node:sqlite` | Node `>=22.13` | MIT (Node.js) | Zero-dependency SQLite WAL persistence (`src/lib/db.ts`) |

> Note: UI icons in Kanshan Home are rendered via inline lightweight SVG components (inspired by standard minimal stroke icon sets such as Lucide, MIT) with zero icon-font bloat. Sample 3D furniture models and HDRI environments under `public/models/` and `public/hdri/` are sourced from **Poly Haven** under **CC0 1.0 Universal (Public Domain)**.

---

## 2. Clean-Room Native TypeScript Implementations

All specialized architectural, renovation, cabinet, and spatial algorithms in `kanshan-home` were authored from scratch in clean-room TypeScript with zero vendored third-party code and zero GPL/AGPL contamination. In keeping with open-source transparency, the following permissive projects served as high-level architectural inspirations:

1. **PDF Takeoff & Scale Calibration (`src/lib/home/takeoff/`)**
   - Inspired by **`HexNinja555/opentakeoff`** — License: **Apache-2.0** (https://github.com/HexNinja555/opentakeoff)
   - Concepts re-implemented natively: two-point scale calibration, dimension-check accuracy verification, measurement provenance tracking, hatch/grid-resistant one-click room flood-fill & polygon tracing, and annotated takeoff PDF generation.

2. **2D Wall Graph & CAD Export (`src/lib/home/plan2d/`)**
   - Inspired by **`laurent512/opencalque`** — License: **MIT** (https://github.com/laurent512/opencalque)
   - Concepts re-implemented natively: 2D wall-graph topology with thickness and mitre joints, planar room closure detection, wall-hosted doors and windows, exterior/interior dimension chains, room quantity schedules, and pure-TS ASCII DXF export.

3. **14 Indoor Material Calculators (`src/lib/home/calculators/`)**
   - Inspired by **`estimatorsuite/construction-calculators`** — License: **MIT** (https://github.com/estimatorsuite/construction-calculators)
   - Concepts re-implemented natively in metric-first TypeScript: paint, wallpaper, drywall/ceiling, fast tile, flooring, wet-zone waterproofing, fast MEP, kitchen/bathroom remodel tiers, and multi-market contingency pricing.

4. **Underfloor Heating, MEP BOM & 3D Cutaway (`src/lib/home/heating/`, `src/lib/home/mepBom.ts`, `src/components/home/Scene3D.tsx`)**
   - Inspired by **`egmalt/house-planner`** — License: **MIT** (https://github.com/egmalt/house-planner)
   - Concepts re-implemented natively: spiral/serpentine heating loop layout, manifold placement, hydraulic length balance, unified priced MEP BOM with CSV export, parametric wall openings, and Low-Wall Cutaway dollhouse view.

5. **Renovation Engineering Rules & Contract Audit (`src/lib/home/contractAudit.ts`, `src/lib/home/renoQuote.ts`, `src/lib/home/checklists.ts`, `src/lib/home/rules.ts`)**
   - Inspired by **`zx029w/zhuangxiu-skills`** — License: **MIT** (https://github.com/zx029w/zhuangxiu-skills)
   - Strict compliance boundary: zero third-party prose or reference articles copied. Only numerical renovation inspection thresholds (water pressure test, flood test duration, waterproofing height, tile hollowness tolerance, payment milestone ratios) were distilled and originally authored across 4 languages (`en`, `zh-Hans`, `zh-Hant`, `ja`).

6. **Custom Cabinet Studio & 2D Sheet Nesting (`src/lib/home/cabinet/`, `src/components/home/CabinetStudio.tsx`, `src/components/home/CabinetMeshes.tsx`)**
   - Inspired by **`RajwanYair/WoodworkingShop`** — License: **MIT** (https://github.com/RajwanYair/WoodworkingShop)
   - Concepts re-implemented natively: parametric cabinet decomposition, deterministic 2D MaxRects + Guillotine sheet nesting with saw kerf & grain constraints, reusable offcut tracking, transparent projection vs expanded-area costing, and ASCII DXF / CSV / glTF 2.0 factory export.

7. **Spatial Usage-Field Clearance Kernel & Local MCP Server (`src/lib/home/spatial/`, `src/lib/agent/mcp.ts`, `scripts/mcp-server.ts`)**
   - Inspired by **`pascalorg/editor`** — License: **MIT** (https://github.com/pascalorg/editor)
   - Concepts re-implemented natively: continuous 2D spatial usage-field and clearance verification extended for angled walls, furniture/cabinet footprints, swept door-swing arcs, wheelchair corridor reachability, and a lightweight JSON-RPC 2.0 local stdio MCP adapter.

---

## 3. Official Zhihu Hackathon S3 Open Capabilities & OAuth Disclosure

In full accordance with the Zhihu Hackathon S3 open-source and reference disclosure rules (「如实披露参考和引用情况」):

- **Zhihu Open Platform Search & Zhida APIs (`src/lib/zhihu.ts`, `src/lib/zhihuSignals.ts`, `src/lib/evidence.ts`)**:
  - Integrates with official Zhihu Open Platform APIs (configured via `ZHIHU_ACCESS_SECRET`, with local development fallback to the official `zhihu-cli` credential store).
  - Retrieved community answers are strictly audited through a deterministic verbatim-quote verifier (`verifyQuoteDetailed` / `auditQuoteCandidates`) and commercial-promotion filter before being presented to homeowners, preserving original author attribution and source URLs.
- **Zhihu OAuth 2.0 Adapter (`src/lib/zhihuOAuth.ts`, `src/app/api/auth/zhihu/*`)**:
  - Implements standard OAuth 2.0 Authorization Code flow with HMAC-signed short-lived state cookies (`kanshan_zhihu_state`) and environment-driven endpoints (`ZHIHU_OAUTH_APP_ID`, `ZHIHU_OAUTH_APP_SECRET`, `ZHIHU_OAUTH_REDIRECT_URI`).
  - Zero credentials or tokens are hardcoded in the repository; when unconfigured, `/api/auth/zhihu/start` degrades gracefully to `/login?zhihu_oauth=unconfigured`.
- **LLM & Optional Vision/Render Providers (`src/lib/agent/llm.ts`, `src/lib/home/aiRender/provider.ts`)**:
  - Uses standard OpenAI-compatible Chat Completions / Images HTTP interfaces configured solely via environment variables (`LLM_*`, `FLOORPLAN_VISION_*`, `PRODUCT_VISION_*`, `AI_RENDER_*`), with built-in offline deterministic fallbacks so the application remains fully functional without paid external keys.
