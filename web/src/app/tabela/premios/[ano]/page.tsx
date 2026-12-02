import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/states";
import { AwardsView } from "@/features/tabela/AwardsView";

export const metadata: Metadata = { title: "Prêmios" };

async function Season({ params }: { params: Promise<{ ano: string }> }) {
  const { ano } = await params;
  if (!/^\d{4}$/.test(ano)) notFound();
  return <AwardsView param={ano} />;
}

export default function PremiosAnoPage({ params }: PageProps<"/tabela/premios/[ano]">) {
  return (
    <Suspense fallback={<Skeleton label="Carregando os prêmios…" rows={4} variant="cards" />}>
      <Season params={params} />
    </Suspense>
  );
}
