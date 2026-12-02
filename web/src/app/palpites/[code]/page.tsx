import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/states";
import { GroupPage } from "@/features/palpites/GroupPage";
import { isGroupCode } from "@/lib/groups";

export const metadata: Metadata = { title: "Grupo de palpites", robots: { index: false } };

async function Group({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!isGroupCode(code)) notFound();
  return <GroupPage code={code} />;
}

export default function GrupoPage({ params }: PageProps<"/palpites/[code]">) {
  return (
    <Suspense fallback={<Skeleton label="Carregando o grupo…" rows={4} variant="cards" />}>
      <Group params={params} />
    </Suspense>
  );
}
