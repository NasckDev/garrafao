import type { Metadata } from "next";
import { AgendaView } from "@/features/mais/AgendaView";

export const metadata: Metadata = { title: "Agenda" };

export default function AgendaPage() {
  return <AgendaView />;
}
