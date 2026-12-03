import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/states";
import { TeamView } from "@/features/time/TeamView";
import { isTeamAbbr, TEAMS } from "@/lib/teams";

export async function generateMetadata({ params }: PageProps<"/time/[sigla]">): Promise<Metadata> {
  const { sigla } = await params;
  const abbr = sigla.toUpperCase();
  return { title: isTeamAbbr(abbr) ? TEAMS[abbr][0] : "Time" };
}

async function Team({ params }: { params: Promise<{ sigla: string }> }) {
  const { sigla } = await params;
  const abbr = sigla.toUpperCase();
  if (!/^[a-z]{2,4}$/i.test(sigla) || !isTeamAbbr(abbr)) notFound();
  return <TeamView abbr={abbr} />;
}

export default function TimePage({ params }: PageProps<"/time/[sigla]">) {
  return (
    <Suspense fallback={<Skeleton label="Carregando o time…" rows={4} />}>
      <Team params={params} />
    </Suspense>
  );
}
