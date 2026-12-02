import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/states";
import { GameView } from "@/features/jogos/GameView";

export const metadata: Metadata = { title: "Jogo" };

const GAME_ID = /^\d{1,14}$/;

async function Game({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!GAME_ID.test(id)) notFound();
  return <GameView eventId={id} />;
}

export default function JogoPage({ params }: PageProps<"/jogo/[id]">) {
  return (
    <Suspense fallback={<Skeleton label="Carregando o jogo…" rows={4} />}>
      <Game params={params} />
    </Suspense>
  );
}
