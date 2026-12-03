"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { MenuContent } from "@/features/menu/MenuContent";
import { teamFill } from "@/lib/teamfill";
import { CloseIcon } from "./TeamSheet";
import { useTheme } from "./ThemeProvider";

export const MENU_ID = "menu-gaveta";

/**
 * Menu lateral: <dialog> modal (foco preso e Esc nativos), desliza da direita, veste o time da casa.
 * Fecha ao navegar, ao tocar fora e no X.
 */
export function MenuDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const { house } = useTheme();
  const fill = teamFill(house);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (ref.current?.open) ref.current.close();
  }, [pathname]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => closeRef.current();
    const outside = (event: MouseEvent) => {
      if (event.target === dialog) dialog.close();
    };
    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("click", outside);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("click", outside);
    };
  }, []);

  const onDark = fill.color === "#FFFFFF";
  // As cores vão por efeito, não por atributo: a gaveta pode hidratar depois do estado local e o React
  // não corrige atributo divergente na hidratação.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.style.setProperty("--drawer-bg", fill.background);
    dialog.style.setProperty("--drawer-ink", fill.color);
    dialog.classList.toggle("on-dark", onDark);
    dialog.classList.toggle("on-light", !onDark);
  }, [fill.background, fill.color, onDark]);

  return (
    <dialog id={MENU_ID} ref={ref} className="drawer" role="dialog" aria-modal="true" aria-labelledby="menuT">
      <div className="drawer-in">
        <div className="drawer-top">
          <h2 id="menuT">Menu</h2>
          <button className="sheet-x" type="button" aria-label="Fechar o menu" onClick={() => ref.current?.close()}>
            <CloseIcon />
          </button>
        </div>
        {open ? <MenuContent onNavigate={() => ref.current?.close()} /> : null}
      </div>
    </dialog>
  );
}
