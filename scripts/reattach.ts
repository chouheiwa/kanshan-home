// 對已有示例重新搜索知乎佐證：npx tsx scripts/reattach.ts <review.json>
import fs from "node:fs";
import { attachEvidence } from "../src/lib/evidence";
import type { Review } from "../src/lib/types";

const file = process.argv[2];
const r: Review = JSON.parse(fs.readFileSync(file, "utf8"));
r.risks.forEach((x) => delete x.evidence);
attachEvidence(r.risks).then(() => {
  for (const x of r.risks) console.log(x.id, x.title, "→", x.evidence ? `${x.evidence.verified ? "✓" : "✗"} ${x.evidence.source.author}：${x.evidence.quote}` : "（无）");
  fs.writeFileSync(file, JSON.stringify(r, null, 2));
});
