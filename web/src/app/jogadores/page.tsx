import type { Metadata } from "next";
import { PlayersHub } from "@/features/jogadores/PlayersHub";

export const metadata: Metadata = { title: "Jogadores" };

export default function JogadoresPage() {
  return <PlayersHub />;
}
