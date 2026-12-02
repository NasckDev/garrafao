import type { Metadata } from "next";
import { NoticiasView } from "@/features/mais/NoticiasView";

export const metadata: Metadata = { title: "Notícias" };

export default function NoticiasPage() {
  return <NoticiasView />;
}
