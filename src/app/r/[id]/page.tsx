import { notFound } from "next/navigation";
import { loadReview } from "@/lib/store";
import ReviewView from "@/components/ReviewView";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.ENABLE_LEGACY_QUOTE !== "1") notFound();
  const { id } = await params;
  const review = await loadReview(id);
  if (!review) notFound();
  return <ReviewView review={review} />;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.ENABLE_LEGACY_QUOTE !== "1") return { title: "404 · 看山家装" };
  const { id } = await params;
  const r = await loadReview(id);
  return { title: r ? `${r.meta.address || "報價單"} · 北上裝修通` : "北上裝修通" };
}
