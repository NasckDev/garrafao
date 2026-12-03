import type { Metadata } from "next";
import { LeagueLeaders } from "@/features/tabela/LeagueLeaders";

export const metadata: Metadata = { title: "Líderes" };

export default function LideresPage() {
  return <LeagueLeaders />;
}
