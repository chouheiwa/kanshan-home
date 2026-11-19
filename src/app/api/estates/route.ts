// 楼盘列表（新建房屋时选）：户型、拿钥匙日、已有几户在用
import { ESTATES, suggestedMoveIn } from "@/lib/home/estates";
import { estateCounts } from "@/lib/home/store";

export async function GET() {
  const counts = estateCounts();
  return Response.json(ESTATES.map((e) => ({ ...e, moveIn: suggestedMoveIn(e), households: counts.get(e.id) ?? 0 })));
}
