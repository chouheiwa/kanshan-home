// Item #155 regression tests: End-to-end JPG / JPEG / WebP floorplan & image upload support.
// Covers format detection (uppercase .JPG/.JPEG/.JFIF, empty MIME, image/pjpeg),
// real FF D8 FF JPEG binary buffers, EXIF orientation auto-rotation, API routes, and 4-language i18n copy.
import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";
process.env.FLOORPLAN_VISION_BASE_URL = "";
process.env.FLOORPLAN_VISION_MODEL = "";

import { AUTH_COOKIE, createAuthSession, registerUser } from "../src/lib/auth";
import { T } from "../src/components/home/i18n";
import { LANGS } from "../src/lib/home/types";
import {
  FLOORPLAN_UPLOAD_ACCEPT,
  RASTER_IMAGE_ACCEPT,
  detectFloorplanFormat,
  detectImageFormatFromFile,
  detectRasterFormatFromBytes,
  normalizeImageDataUrl,
  normalizeImageMime,
  normalizePlanFormatParam,
} from "../src/lib/home/imageFormats";
import { readUploadedPlan } from "../src/lib/home/readPlan";
import { validateImportedPlan } from "../src/lib/home/importPlan";
import { sanitizeScaleProvenance } from "../src/lib/home/takeoff/scale";
import { validateTextureUpload } from "../src/lib/home/customAssets";
import { decodeImageDataUrl } from "../src/lib/home/aiRender/provider";
import { POST as postFloorplanImport } from "../src/app/api/floorplan/import/route";
import { POST as postHomes } from "../src/app/api/homes/route";

const FLOORPLAN_SVG = Buffer.from(
  '<svg width="410" height="220" xmlns="http://www.w3.org/2000/svg">' +
    '<rect width="410" height="220" fill="white"/>' +
    '<path d="M12 12 H398 V208 H12 Z M205 12 V85 M205 124 V208" stroke="black" stroke-width="12" fill="none"/>' +
  "</svg>",
);

function makeOwnerCookie(username: string) {
  const reg = registerUser(username, "pass1234", "JPG Test Owner");
  assert.ok(reg.ok, `registerUser(${username}) failed`);
  return `${AUTH_COOKIE}=${createAuthSession(reg.user.id).token}`;
}

test("accept attributes & format detection support JPG / JPEG / JFIF / PNG / WebP including uppercase, empty MIME, and image/pjpeg", () => {
  for (const token of ["image/jpeg", ".jpg", ".jpeg", "image/png", ".png", "image/webp", ".webp"]) {
    assert.ok(RASTER_IMAGE_ACCEPT.includes(token), `RASTER_IMAGE_ACCEPT includes ${token}`);
    assert.ok(FLOORPLAN_UPLOAD_ACCEPT.includes(token), `FLOORPLAN_UPLOAD_ACCEPT includes ${token}`);
  }
  for (const token of [".pdf", ".dxf", ".dwg"]) {
    assert.ok(FLOORPLAN_UPLOAD_ACCEPT.includes(token), `FLOORPLAN_UPLOAD_ACCEPT includes ${token}`);
  }

  // Standard, uppercase, WeChat empty MIME, and legacy image/pjpeg cases
  assert.equal(detectFloorplanFormat({ name: "plan.jpg", type: "image/jpeg" }), "jpg");
  assert.equal(detectFloorplanFormat({ name: "IMG_001.JPG", type: "" }), "jpg");
  assert.equal(detectFloorplanFormat({ name: "FLOORPLAN.JPEG", type: "image/pjpeg" }), "jpg");
  assert.equal(detectFloorplanFormat({ name: "wechat_export.JFIF", type: "" }), "jpg");
  assert.equal(detectFloorplanFormat({ name: "no_ext_image", type: "image/pjpeg" }), "jpg");
  assert.equal(detectFloorplanFormat({ name: "no_ext_jpg", type: "image/jpg" }), "jpg");
  assert.equal(detectFloorplanFormat({ name: "PHOTO.WEBP", type: "" }), "webp");
  assert.equal(detectFloorplanFormat({ name: "PLAN.PNG", type: "" }), "png");
  assert.equal(detectFloorplanFormat({ name: "PLAN.PDF", type: "application/pdf" }), "pdf");
  assert.equal(detectFloorplanFormat({ name: "CAD.DXF", type: "" }), "dxf");
  assert.equal(detectFloorplanFormat({ name: "CAD.DWG", type: "" }), "dwg");

  // Unsupported / unsafe formats rejected
  assert.equal(detectFloorplanFormat({ name: "evil.svg", type: "image/svg+xml" }), null);
  assert.equal(detectFloorplanFormat({ name: "readme.txt", type: "text/plain" }), null);
  assert.equal(detectImageFormatFromFile({ name: "evil.svg", type: "image/svg+xml" }), null);
  assert.equal(detectImageFormatFromFile({ name: "IMG_999.JPG", type: "" }), "jpg");
  assert.equal(detectImageFormatFromFile({ name: "photo.jpeg", type: "image/pjpeg" }), "jpg");

  // MIME & query param normalization
  assert.equal(normalizeImageMime("image/pjpeg"), "image/jpeg");
  assert.equal(normalizeImageMime("IMAGE/JPG; charset=binary"), "image/jpeg");
  assert.equal(normalizePlanFormatParam("JPG"), "jpg");
  assert.equal(normalizePlanFormatParam("jpeg"), "jpg");
  assert.equal(normalizePlanFormatParam(".JFIF"), "jpg");
  assert.equal(normalizePlanFormatParam("webp"), "webp");
  assert.equal(normalizePlanFormatParam("svg"), null);

  // Data URL normalization for match / reno-quote / ai-render
  assert.equal(normalizeImageDataUrl("data:image/pjpeg;base64,/9j/4AAQ"), "data:image/jpeg;base64,/9j/4AAQ");
  assert.equal(normalizeImageDataUrl("data:image/JPG;base64,/9j/4AAQ"), "data:image/jpeg;base64,/9j/4AAQ");
  assert.equal(normalizeImageDataUrl("data:image/svg+xml;base64,PHN2Zz4="), null);
});

test("readUploadedPlan parses real FF D8 FF JPEG, EXIF-rotated JPEG, and WebP floorplans", async () => {
  const jpegBuf = await sharp(FLOORPLAN_SVG).jpeg({ quality: 85 }).toBuffer();
  assert.equal(jpegBuf[0], 0xff);
  assert.equal(jpegBuf[1], 0xd8);
  assert.equal(jpegBuf[2], 0xff);
  assert.equal(detectRasterFormatFromBytes(jpegBuf), "jpg");

  // Standard jpg / jpeg / uppercase JPG
  for (const fmt of ["jpg", "jpeg", "JPG", "jfif"]) {
    const plan = await readUploadedPlan(jpegBuf, fmt, 8);
    assert.equal(plan.format, "jpg", `format=${fmt} normalizes to jpg`);
    assert.equal(plan.source, "JPG");
    assert.equal(plan.rooms.length, 2, `format=${fmt} detects 2 enclosed rooms`);
    assert.ok(plan.rooms.every((r) => r.area > 12 && r.area < 16));
    assert.ok(plan.doors.length >= 1, `format=${fmt} detects partition door`);
    assert.ok(plan.wallClues.some((w) => w.reason === "solid_fill" || w.reason === "thick"), `format=${fmt} detects solid/thick wall clues`);
  }

  // Real-world WeChat/browser quirk: JPEG bytes with misnamed .png format param still parse cleanly via magic bytes
  const misnamed = await readUploadedPlan(jpegBuf, "png", 8);
  assert.equal(misnamed.format, "jpg");
  assert.equal(misnamed.rooms.length, 2);

  // EXIF Orientation=6 (stored rotated 270° with EXIF tag requesting 90° CW upright rotation -> landscape ~8m x 4.2m)
  const exifJpeg = await sharp(FLOORPLAN_SVG)
    .rotate(270)
    .withMetadata({ orientation: 6 })
    .jpeg({ quality: 85 })
    .toBuffer();
  assert.equal(exifJpeg[0], 0xff);
  assert.equal(exifJpeg[1], 0xd8);
  const rotatedPlan = await readUploadedPlan(exifJpeg, "jpg", 8);
  const planW = rotatedPlan.bounds.maxX - rotatedPlan.bounds.minX;
  const planH = rotatedPlan.bounds.maxZ - rotatedPlan.bounds.minZ;
  assert.ok(planW > planH * 1.4, `EXIF-rotated JPEG must auto-orient to landscape (got ${planW}m x ${planH}m)`);
  assert.equal(rotatedPlan.rooms.length, 2);

  // WebP floorplan support
  const webpBuf = await sharp(FLOORPLAN_SVG).webp({ quality: 90 }).toBuffer();
  assert.equal(detectRasterFormatFromBytes(webpBuf), "webp");
  const webpPlan = await readUploadedPlan(webpBuf, "webp", 8);
  assert.equal(webpPlan.format, "webp");
  assert.equal(webpPlan.rooms.length, 2);

  // Missing width or spoofed SVG payload rejected
  await assert.rejects(readUploadedPlan(jpegBuf, "jpg"), /width/i);
  await assert.rejects(readUploadedPlan(Buffer.from("<svg><script>alert(1)</script></svg>"), "jpg", 8), /JPG|PNG|WebP/i);
});

test("POST /api/floorplan/import & POST /api/homes end-to-end with real JPEG binary (including image/pjpeg & per-floor multi-level)", async () => {
  const cookie = makeOwnerCookie("jpg_e2e_owner");
  const jpegBuf = await sharp(FLOORPLAN_SVG).jpeg({ quality: 85 }).toBuffer();

  // 1. Standard octet-stream with format=jpg
  const resJpg = await postFloorplanImport(
    new Request("http://localhost/api/floorplan/import?format=jpg&width=8", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", Cookie: cookie },
      body: new Uint8Array(jpegBuf),
    }),
  );
  assert.equal(resJpg.status, 200);
  const importedJpg = await resJpg.json();
  assert.equal(importedJpg.format, "jpg");
  assert.equal(importedJpg.rooms.length, 2);

  // 2. Legacy MIME image/pjpeg with format=JPEG
  const resPjpeg = await postFloorplanImport(
    new Request("http://localhost/api/floorplan/import?format=JPEG&width=8", {
      method: "POST",
      headers: { "Content-Type": "image/pjpeg", Cookie: cookie },
      body: new Uint8Array(jpegBuf),
    }),
  );
  assert.equal(resPjpeg.status, 200);
  const importedPjpeg = await resPjpeg.json();
  assert.equal(importedPjpeg.format, "jpg");
  assert.equal(importedPjpeg.rooms.length, 2);

  // 3. Reject invalid format param
  const resBad = await postFloorplanImport(
    new Request("http://localhost/api/floorplan/import?format=svg&width=8", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", Cookie: cookie },
      body: new Uint8Array(jpegBuf),
    }),
  );
  assert.equal(resBad.status, 415);

  // 4. Create home with JPG imported floorplan + multi-level initialLevels
  const resHome = await postHomes(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        name: "JPG Villa Home",
        market: "CN",
        lang: "zh-Hans",
        floorplanId: null,
        importedFloorplan: importedJpg,
        initialLevels: {
          enabled: true,
          activeLevelIndex: 0,
          showStacked3D: true,
          buildingType: "villa",
          viewMode: "stacked",
          showExteriorShell: true,
          levels: [
            {
              id: "lvl-0",
              levelIndex: 0,
              label: { en: "1F", "zh-Hans": "1F", "zh-Hant": "1F", ja: "1F" },
              elevationM: 0,
              ceilingHeightM: 3.0,
              slabThicknessM: 0.22,
              rooms: importedJpg.rooms,
              doors: importedJpg.doors,
              uploadedPlanName: "1F_PLAN.JPG",
            },
            {
              id: "lvl-1",
              levelIndex: 1,
              label: { en: "2F", "zh-Hans": "2F", "zh-Hant": "2F", ja: "2F" },
              elevationM: 3.22,
              ceilingHeightM: 2.8,
              slabThicknessM: 0.22,
              rooms: importedPjpeg.rooms,
              doors: importedPjpeg.doors,
              uploadedPlanName: "2F_PLAN.JPEG",
            },
          ],
        },
      }),
    }),
  );
  assert.equal(resHome.status, 200);
  const created = await resHome.json();
  assert.equal(created.home.importedFloorplan.format, "jpg");
  assert.equal(created.design.levels.levels.length, 2);
  assert.equal(created.design.levels.levels[0].uploadedPlanName, "1F_PLAN.JPG");
  assert.equal(created.design.levels.levels[1].uploadedPlanName, "2F_PLAN.JPEG");
});

test("texture upload, scale provenance, imported plan validator, AI render decoder, and 4-language i18n all support JPG/JPEG/WebP", async () => {
  const jpegBuf = await sharp(FLOORPLAN_SVG).jpeg({ quality: 80 }).toBuffer();

  // validateTextureUpload accepts image/jpeg, image/jpg, image/pjpeg, uppercase, empty MIME
  for (const mime of ["image/jpeg", "image/jpg", "image/pjpeg", "IMAGE/JPEG", "", "application/octet-stream"]) {
    const check = validateTextureUpload(new Uint8Array(jpegBuf), mime, 800, 800);
    assert.equal(check.ok, true, `validateTextureUpload should accept mime="${mime}"`);
    if (check.ok) assert.equal(check.mime, "image/jpeg");
  }

  // decodeImageDataUrl accepts image/pjpeg and image/jpg
  const decodedPjpeg = decodeImageDataUrl(`data:image/pjpeg;base64,${jpegBuf.toString("base64")}`);
  assert.ok(decodedPjpeg, "decodeImageDataUrl accepts image/pjpeg");
  assert.equal(decodedPjpeg.mime, "image/jpeg");

  // validateImportedPlan & sanitizeScaleProvenance accept jpg, jpeg (normalized), webp
  const prov = sanitizeScaleProvenance({
    calibration: { metresPerPixel: 0.02, pixelsPerMetre: 50, method: "two_point", createdAt: 1000 },
    checks: [],
    sourceFormat: "jpeg",
    sourceName: "ROOM.JPG",
    verified: false,
  });
  assert.ok(prov);
  assert.equal(prov.sourceFormat, "jpg");

  const valid = validateImportedPlan({
    format: "jpeg",
    rooms: [{ kind: "living", polygon: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }] }],
    doors: [],
    wallClues: [],
    scaleProvenance: prov,
  });
  assert.equal(valid.format, "jpg");
  assert.equal(valid.scaleProvenance?.sourceFormat, "jpg");

  // All 4 languages explicitly list JPG / JPEG / PNG / WebP / PDF / DXF / DWG
  for (const lang of LANGS) {
    assert.match(T.dropPlanHint[lang], /JPG/, `dropPlanHint[${lang}] includes JPG`);
    assert.match(T.dropPlanHint[lang], /JPEG/, `dropPlanHint[${lang}] includes JPEG`);
    assert.match(T.dropPlanHint[lang], /PNG/, `dropPlanHint[${lang}] includes PNG`);
    assert.match(T.dropPlanHint[lang], /WebP/, `dropPlanHint[${lang}] includes WebP`);
    assert.match(T.dropPlanHint[lang], /PDF/, `dropPlanHint[${lang}] includes PDF`);
    assert.match(T.dropPlanHint[lang], /DXF/, `dropPlanHint[${lang}] includes DXF`);
    assert.match(T.dropPlanHint[lang], /DWG/, `dropPlanHint[${lang}] includes DWG`);
  }
});
