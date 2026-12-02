import type { Metadata } from "next";
import { StandingsView } from "@/features/tabela/StandingsView";

export const metadata: Metadata = { title: "Classificação" };

export default function ClassificacaoPage() {
  return <StandingsView />;
}
