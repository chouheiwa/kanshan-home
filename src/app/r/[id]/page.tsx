import { notFound } from "next/navigation";
import { loadReview } from "@/lib/store";
import ReviewView from "@/components/ReviewView";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const review = await loadReview(id);
  if (!review) notFound();
  return <ReviewView review={review} />;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await loadReview(id);
  return { title: r ? `${r.meta.address || "報價單"} · 北上裝修通` : "北上裝修通" };
}
