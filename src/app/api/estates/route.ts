// 楼盘列表（新建房屋时选）：户型、拿钥匙日、已有几户在用
import { suggestedMoveIn } from "@/lib/home/estates";
import { listEstates } from "@/lib/home/estateStore";
import { estateCounts } from "@/lib/home/store";

export async function GET() {
  const counts = estateCounts();
  // 导入户型数据量大，列表里不带，选中后由 /api/floorplan?id= 取
  return Response.json(listEstates().map((e) => ({ ...e, layouts: e.layouts.map(({ importedFloorplan: _p, ...l }) => l), moveIn: suggestedMoveIn(e), households: counts.get(e.id) ?? 0 })));
}
