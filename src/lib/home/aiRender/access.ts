// 渲染任务与渲染图的访问权限校验：
// 1. 合法只读分享链接 ?share=<token> 且匹配该 designId -> 放行（保障 /s/[token] 正常展示渲染图）；
// 2. 该方案已开启同楼盘匿名晒图（design.gallery） -> 放行（保障 /e/[id] 匿名画廊正常展示）；
// 3. 官方示范屋（home.isDemo） -> 放行；
// 4. 其余私有方案走 assertDesignAccess(req, designId, "read") 严格校验归属。
import { loadDesign, loadHome, resolveShareToken } from "@/lib/home/store";
import { assertDesignAccess } from "@/lib/session";

export async function checkRenderAccess(
  req: Request,
  designId: string,
): Promise<{ allowed: true; isPublic: boolean } | { allowed: false }> {
  // 1. Share token query param (/s/[token])
  try {
    const shareParam = new URL(req.url).searchParams.get("share");
    if (shareParam && resolveShareToken(shareParam) === designId) {
      return { allowed: true, isPublic: true };
    }
  } catch {
    // ignore malformed URL
  }

  // 2. Check design & home metadata for gallery / demo
  const design = await loadDesign(designId);
  if (!design) return { allowed: false };
  if (design.gallery) {
    return { allowed: true, isPublic: true };
  }
  if (design.homeId) {
    const home = await loadHome(design.homeId);
    if (home?.isDemo) {
      return { allowed: true, isPublic: true };
    }
  }

  // 3. Private design access check (user_id / owner_sid)
  const denied = await assertDesignAccess(req, designId, "read");
  if (denied) return { allowed: false };
  return { allowed: true, isPublic: false };
}
