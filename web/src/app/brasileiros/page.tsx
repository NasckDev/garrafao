import type { Metadata } from "next";
import { BraziliansView } from "@/features/brasileiros/BraziliansView";

export const metadata: Metadata = { title: "Brasileiros na NBA" };

export default function BrasileirosPage() {
  return <BraziliansView />;
}
