"use client";

import { MenuContent } from "@/features/menu/MenuContent";
import { MaisFooter } from "./MaisFooter";

/** /mais continua existindo para os links antigos: o mesmo conteúdo do menu lateral, como página. */
export function MaisView() {
  return (
    <section className="view-in menu-page" aria-labelledby="maisT">
      <h1 className="vt" id="maisT">
        Menu
      </h1>
      <MenuContent />
      <MaisFooter />
    </section>
  );
}
