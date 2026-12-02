import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/states";
import { GamesDay } from "@/features/jogos/GamesDay";
import { isDayKey } from "@/lib/format";

export const metadata: Metadata = { title: "Jogos" };

async function Day({ params }: { params: Promise<{ data: string }> }) {
  const { data } = await params;
  if (!isDayKey(data)) notFound();
  return <GamesDay date={data} />;
}

export default function JogosPage({ params }: PageProps<"/jogos/[data]">) {
  return (
    <Suspense fallback={<Skeleton label="Carregando placares…" rows={4} variant="cards" />}>
      <Day params={params} />
    </Suspense>
  );
}
