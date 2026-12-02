import type { Metadata } from "next";
import { AwardsView } from "@/features/tabela/AwardsView";

export const metadata: Metadata = { title: "Prêmios" };

export default function PremiosPage() {
  return <AwardsView param={null} />;
}
