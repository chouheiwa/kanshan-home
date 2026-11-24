# Third-Party Notices

This repository (`kanshan-home`) maintains strict commercial license compliance: only permissive open-source packages (`MIT` / `Apache-2.0`) and clean-room native TypeScript implementations are included. No `GPL`, `AGPL`, `LGPL`, proprietary, or unlicensed source code is vendored.

## Runtime Dependencies Added for Stage 1 (PDF Takeoff, 2D Plan Core & Exports)

### `pdfjs-dist` (PDF.js)
- **License**: Apache-2.0
- **Copyright**: Mozilla Foundation and contributors
- **Source**: https://github.com/mozilla/pdf.js
- **Usage**: Client-side multi-page PDF floorplan inspection, text scale detection, and canvas rendering (`src/lib/home/takeoff/pdfIngest.ts`, `public/pdf.worker.min.mjs`).

### `pdf-lib`
- **License**: MIT
- **Copyright**: Andrew Dillon
- **Source**: https://github.com/Hopding/pdf-lib
- **Usage**: Pure TypeScript/JavaScript PDF inspection and annotated construction/takeoff PDF sheet generation (`src/lib/home/takeoff/pdfIngest.ts`, `src/lib/home/takeoff/markedPdf.ts`).

### `dxf-parser`
- **License**: MIT
- **Copyright**: Matt McFarland
- **Source**: https://github.com/gdsestimating/dxf-parser
- **Usage**: ASCII DXF parsing (`src/lib/home/cad.ts`) and DXF export roundtrip verification (`scripts/takeoff-plan2d.test.ts`).

## Clean-Room Architectural & Algorithmic Inspirations

The following clean-room TypeScript modules in `kanshan-home` were written from scratch in native TypeScript, inspired by the architectural patterns of permissive open-source projects:

1. **`src/lib/home/takeoff/`** (`scale.ts`, `oneclick.ts`, `pdfIngest.ts`, `markedPdf.ts`)
   - Inspired by **`HexNinja555/opentakeoff`** — License: **Apache-2.0** (https://github.com/HexNinja555/opentakeoff)
   - Concepts adapted in clean-room TypeScript: two-point scale calibration, dimension-check accuracy verification with percentage error feedback, measurement provenance tracking, hatch/grid-resistant one-click room flood-fill & polygon tracing, and annotated takeoff PDF output.

2. **`src/lib/home/plan2d/`** (`walls.ts`, `dimensions.ts`, `dxfExport.ts`)
   - Inspired by **`laurent512/opencalque`** — License: **MIT** (https://github.com/laurent512/opencalque)
   - Concepts adapted in clean-room TypeScript: 2D wall-graph topology with thickness and mitre joints, planar room closure detection, wall-hosted doors and windows, deterministic exterior/interior dimension chains, room quantity schedules, and pure-TS ASCII DXF export.

## Clean-Room Stage 2 Inspirations (3D Cutaway, Heating/MEP BOM, 14 Calculators & Renovation Audit)

All Stage 2 modules were written from scratch in pure clean-room TypeScript with zero GPL/AGPL/unlicensed code and zero third-party prose copied:

3. **`src/lib/home/calculators/`** (14 indoor material calculators + automatic floorplan metrics + 7-market pricing)
   - Inspired by **`estimatorsuite/construction-calculators`** — License: **MIT** (https://github.com/estimatorsuite/construction-calculators)
   - Concepts adapted in clean-room metric-native TypeScript: paint, wallpaper (pattern-repeat waste), drywall/ceiling, fast tile, laminate/hardwood/epoxy/carpet flooring, wet-zone waterproofing, fast MEP, kitchen/bathroom remodel tiers, and markup/tax/contingency summaries integrated with `Floorplan`, `units.ts`, and `markets.ts`.

4. **`src/lib/home/heating/`**, **`src/lib/home/mepBom.ts`**, & **`src/components/home/Scene3D.tsx`** (true parametric wall openings + Low-Wall Cutaway / Dollhouse view)
   - Inspired by **`egmalt/house-planner`** — License: **MIT** (https://github.com/egmalt/house-planner)
   - Concepts adapted in clean-room TypeScript: spiral/serpentine underfloor heating loop layout, manifold placement, hydraulic length balance & heat load calculation, unified priced MEP engineering BOM with CSV export, true door/window wall cutouts with frames/sills, and one-click Low-Wall Cutaway view.

5. **`src/lib/home/contractAudit.ts`**, **`src/lib/home/renoQuote.ts`**, **`src/lib/home/checklists.ts`**, & **`src/lib/home/rules.ts`**
   - Inspired by **`zx029w/zhuangxiu-skills`** — License: **MIT** (https://github.com/zx029w/zhuangxiu-skills)
   - Compliance boundary strictly enforced: ZERO third-party reference articles or verbatim prose were copied. Only structured renovation engineering rules, numerical inspection thresholds (e.g., 0.8 MPa water pressure test, 24–48h waterproofing flood test, 1.8 m shower wall waterproofing, ≤ 5% tile hollowness, 30–35% deposit / 5–10% retention / ≤ 5–8% variation caps, elderly/child safety & appliance clearance thresholds) were distilled and rewritten originally in `kanshan-home`'s 4 languages (`en`, `zh-Hans`, `zh-Hant`, `ja`).

## Clean-Room Stage 3 Inspirations (Custom Cabinet Studio, 2D Sheet Cutlist & Factory Exports)

All Stage 3 modules were written from scratch in pure clean-room TypeScript with zero third-party source code vendored:

6. **`src/lib/home/cabinet/`** (`types.ts`, `presets.ts`, `geometry.ts`, `optimizer.ts`, `costing.ts`, `export.ts`, `agentTools.ts`) & **`src/components/home/CabinetStudio.tsx`**, **`src/components/home/CabinetMeshes.tsx`**
   - Inspired by **`RajwanYair/WoodworkingShop`** — License: **MIT** (https://github.com/RajwanYair/WoodworkingShop)
   - Concepts adapted in clean-room TypeScript: parametric 6-kind custom cabinet carcass/door/drawer decomposition, deterministic 2D MaxRects + Guillotine sheet nesting with saw kerf and wood-grain rotation constraints, reusable offcut tracking, transparent projection-area vs expanded-area vs factory-direct costing with anti-pitfall checks, 3D parametric cabinet meshes, and pure-TS ASCII DXF / CSV / glTF 2.0 factory export.

## Clean-Room Stage 4 Inspirations (Spatial Usage-Field Clearance Kernel & Optional Local MCP Server)

All Stage 4 modules were written from scratch in pure zero-dependency TypeScript with zero third-party source code vendored and zero heavy runtime dependencies (no Bun/WebGPU rewrite or external MCP SDK bloat):

7. **`src/lib/home/spatial/`** (`usageField.ts`, `index.ts`), **`src/lib/agent/mcp.ts`**, & **`scripts/mcp-server.ts`**
   - Inspired by **`pascalorg/editor`** — License: **MIT** (https://github.com/pascalorg/editor)
   - Concepts adapted in clean-room TypeScript: 2D spatial usage-field and continuous clearance kernel (`packages/core/src/spatial/usage-field` pattern) extended for arbitrary angled/non-axis-aligned walls, oriented furniture & custom cabinet footprints, swept door-swing arcs, widest-path 60 cm / 90 cm wheelchair corridor reachability, and a lightweight JSON-RPC 2.0 local stdio MCP adapter (`packages/mcp` pattern) exposing deterministic tools and read-only design summary resources with strict local design-ID scoping.
