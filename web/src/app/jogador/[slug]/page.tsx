import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlayersSkeleton } from "@/features/jogadores/PlayersSkeleton";
import { PlayersView } from "@/features/jogadores/PlayersView";
import { idFromSlug } from "@/lib/routes";
import { cardMetadata } from "@/lib/share";

export async function generateMetadata({ params }: PageProps<"/jogador/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const id = idFromSlug(slug);
  return id ? cardMetadata(`/api/card/jogador/${id}`, slug) : { title: "Jogador" };
}

async function Player({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!idFromSlug(slug)) notFound();
  return <PlayersView />;
}

export default function JogadorPage({ params }: PageProps<"/jogador/[slug]">) {
  return (
    <Suspense fallback={<PlayersSkeleton />}>
      <Player params={params} />
    </Suspense>
  );
}
