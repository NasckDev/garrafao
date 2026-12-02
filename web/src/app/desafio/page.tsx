import type { Metadata } from "next";
import { ChallengeView } from "@/features/desafio/ChallengeView";

export const metadata: Metadata = { title: "Quem é o cara?", description: "Um jogador da NBA por dia e oito tentativas para acertar." };

export default function DesafioPage() {
  return <ChallengeView />;
}
