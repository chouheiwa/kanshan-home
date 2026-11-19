import Studio from "@/components/home/Studio";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Studio homeId={(await params).id} />;
}
