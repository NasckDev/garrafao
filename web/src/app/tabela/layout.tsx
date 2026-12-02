import { Suspense } from "react";
import { TabelaNav, TabelaNavBar } from "@/features/tabela/TabelaNav";

export default function TabelaLayout({ children }: LayoutProps<"/tabela">) {
  return (
    <section className="view-in" aria-labelledby="tabT">
      <h1 className="vt" id="tabT">
        Tabela
      </h1>
      <Suspense fallback={<TabelaNavBar pathname={null} />}>
        <TabelaNav />
      </Suspense>
      {children}
    </section>
  );
}
