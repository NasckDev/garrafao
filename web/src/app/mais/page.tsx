import type { Metadata } from "next";
import { MaisView } from "@/features/mais/MaisView";

export const metadata: Metadata = { title: "Mais" };

export default function MaisPage() {
  return <MaisView />;
}
