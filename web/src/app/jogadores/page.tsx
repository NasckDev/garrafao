import type { Metadata } from "next";
import { Suspense } from "react";
import { PlayersSkeleton } from "@/features/jogadores/PlayersSkeleton";
import { PlayersView } from "@/features/jogadores/PlayersView";

export const metadata: Metadata = { title: "Jogadores" };

export default function JogadoresPage() {
  return (
    <Suspense fallback={<PlayersSkeleton />}>
      <PlayersView />
    </Suspense>
  );
}
