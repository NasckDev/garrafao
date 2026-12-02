import type { Metadata } from "next";
import { QuemFez } from "@/features/mais/QuemFez";

export const metadata: Metadata = { title: "Quem fez" };

export default function QuemFezPage() {
  return <QuemFez />;
}
