// 从数据库取同楼盘的房屋和各自最近的方案（纯计算在 community.ts）
import { homeDesigns, homesInEstate } from "./store";
import { latestPlan, type EstateMember } from "./community";

export async function estateMembers(estateId: string): Promise<EstateMember[]> {
  const homes = await homesInEstate(estateId);
  return Promise.all(homes.map(async (home) => ({ home, plan: latestPlan(await homeDesigns(home.id)) })));
}
