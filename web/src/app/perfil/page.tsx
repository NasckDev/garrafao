import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/states";
import { ProfileView } from "@/features/perfil/ProfileView";

export const metadata: Metadata = { title: "Perfil", robots: { index: false } };

export default function PerfilPage() {
  return (
    <Suspense fallback={<Skeleton label="Carregando seu perfil…" rows={3} />}>
      <ProfileView />
    </Suspense>
  );
}
