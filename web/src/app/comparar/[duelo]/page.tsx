import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlayersSkeleton } from "@/features/jogadores/PlayersSkeleton";
import { PlayersView } from "@/features/jogadores/PlayersView";
import { idFromSlug } from "@/lib/routes";
import { cardMetadata } from "@/lib/share";

export async function generateMetadata({ params }: PageProps<"/comparar/[duelo]">): Promise<Metadata> {
  const { duelo } = await params;
  const [a = "", b = ""] = duelo.split("-vs-");
  const ida = idFromSlug(a);
  const idb = idFromSlug(b);
  return ida && idb ? cardMetadata(`/api/card/duelo/${ida}/${idb}`, `${a}-vs-${b}`) : { title: "Frente a frente" };
}

async function Duel({ params }: { params: Promise<{ duelo: string }> }) {
  const { duelo } = await params;
  const [a = "", b = ""] = duelo.split("-vs-");
  if (!idFromSlug(a) || !idFromSlug(b)) notFound();
  return <PlayersView />;
}

export default function CompararPage({ params }: PageProps<"/comparar/[duelo]">) {
  return (
    <Suspense fallback={<PlayersSkeleton />}>
      <Duel params={params} />
    </Suspense>
  );
}
