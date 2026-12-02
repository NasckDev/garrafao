import type { Metadata } from "next";
import { PalpitesHome } from "@/features/palpites/PalpitesHome";

export const metadata: Metadata = { title: "Palpites", description: "Palpites da rodada da NBA com a galera. Vale ponto e zoeira, nunca dinheiro." };

export default function PalpitesPage() {
  return <PalpitesHome />;
}
