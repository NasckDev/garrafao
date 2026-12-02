import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/states";
import { JoinView } from "@/features/palpites/JoinView";
import { isGroupCode } from "@/lib/groups";

export const metadata: Metadata = {
  title: "Convite para palpites",
  description: "Você foi chamado para um grupo de palpites da NBA no Garrafão. Vale ponto e zoeira, nunca dinheiro.",
  robots: { index: false },
};

async function Join({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!isGroupCode(code)) notFound();
  return <JoinView code={code} />;
}

export default function EntrarPage({ params }: PageProps<"/palpites/entrar/[code]">) {
  return (
    <Suspense fallback={<Skeleton label="Abrindo o convite…" rows={3} />}>
      <Join params={params} />
    </Suspense>
  );
}
