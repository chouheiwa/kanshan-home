// 把旧方案（没有 homeId）迁移成「房屋 + 方案」。打开首页时也会自动迁移有内容的方案；
// 这个脚本加 --all 可以连空方案一起迁移。用法：npx tsx scripts/migrate-homes.ts [--all]
import { migrateDesigns } from "../src/lib/home/store";

migrateDesigns({ includeEmpty: process.argv.includes("--all") }).then((n) => console.log(`migrated ${n} design(s) into homes`));
