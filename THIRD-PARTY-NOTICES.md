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
