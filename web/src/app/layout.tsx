import "@fontsource/big-shoulders-display/600";
import "@fontsource/big-shoulders-display/800";
import "@fontsource/big-shoulders-display/900";
import "@fontsource/schibsted-grotesk/400";
import "@fontsource/schibsted-grotesk/500";
import "@fontsource/schibsted-grotesk/600";
import "@fontsource/schibsted-grotesk/700";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { AppShell } from "@/components/AppShell";
import { ANALYTICS_SCRIPT_ID } from "@/lib/metrics";
import { HOUSE } from "@/lib/teams";
import { PAINT_SCRIPT, paintCss, paintOf } from "@/lib/paint";

const housePaint = paintOf(HOUSE);

const SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Garrafão, NBA na cor do seu time", template: "%s · Garrafão" },
  description: "NBA em português, na cor do seu time: jogos de hoje, jogadores, classificação e prêmios com dados públicos da ESPN.",
  applicationName: "Garrafão",
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml", sizes: "any" }], apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }] },
  appleWebApp: { capable: true, title: "Garrafão", statusBarStyle: "black-translucent" },
  openGraph: { type: "website", siteName: "Garrafão", locale: "pt_BR" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: housePaint.light["--bg"],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: paintCss(housePaint) }} />
        <script dangerouslySetInnerHTML={{ __html: PAINT_SCRIPT }} />
        <script id={ANALYTICS_SCRIPT_ID} src="https://nasck.vercel.app/a.js" data-site="garrafao" defer />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
