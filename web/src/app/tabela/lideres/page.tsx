import type { Metadata } from "next";
import { FeaturedLeaders } from "@/features/tabela/FeaturedLeaders";

export const metadata: Metadata = { title: "Líderes" };

export default function LideresPage() {
  return <FeaturedLeaders />;
}
