"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { dayKey } from "@/lib/format";

export default function JogosHojePage() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/jogos/${dayKey(new Date())}`);
  }, [router]);
  return <section className="view-in" aria-busy="true" aria-label="Abrindo os jogos de hoje" />;
}
