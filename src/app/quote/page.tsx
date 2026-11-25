// 早期「北上装修通」独立报价审阅工具已下线，默认返回 404；仅在显式设置 ENABLE_LEGACY_QUOTE=1 时开放。
import { notFound } from "next/navigation";
import LegacyQuoteClient from "@/components/LegacyQuoteClient";

export const dynamic = "force-dynamic";

export default function QuotePage() {
  if (process.env.ENABLE_LEGACY_QUOTE !== "1") notFound();
  return <LegacyQuoteClient />;
}
