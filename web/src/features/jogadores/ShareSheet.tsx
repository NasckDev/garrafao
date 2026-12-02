"use client";

import { useState } from "react";
import { CloseIcon, useSheet } from "@/components/TeamSheet";
import { track } from "@/lib/metrics";
import { playerSlug } from "@/lib/routes";
import { shareCard, type CardFormat } from "@/lib/share";
import type { PlayerView } from "./model";

const FORMATS: { id: Exclude<CardFormat, "og">; label: string }[] = [
  { id: "story", label: "Story" },
  { id: "quadrado", label: "Quadrado" },
];

const MESSAGE = {
  shared: "Pronto, card enviado.",
  downloaded: "Imagem baixada e link copiado.",
  cancelled: "",
  failed: "Não foi possível gerar o card agora. Tente de novo.",
} as const;

/** Card de compartilhar (protótipo `#dlgShare`): jogador sozinho ou duelo, em story ou quadrado. */
export function ShareSheet({ player, rival, onClose }: { player: PlayerView; rival: PlayerView | null; onClose: () => void }) {
  const dialog = useSheet(true, onClose);
  const [format, setFormat] = useState<Exclude<CardFormat, "og">>("story");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const kind = rival ? "duelo" : "jogador";
  const path = rival ? `/api/card/duelo/${player.id}/${rival.id}` : `/api/card/jogador/${player.id}`;
  const imageUrl = `${path}?formato=${format}`;
  const title = rival ? `${player.name} x ${rival.name}` : player.name;
  const fileName = `garrafao-${rival ? `${playerSlug(player.last, player.id)}-vs-${playerSlug(rival.last, rival.id)}` : playerSlug(player.name, player.id)}-${format}.png`;

  return (
    <dialog className="sheet" ref={dialog} aria-labelledby="dlgShareT">
      <div className="sheet-in">
        <div className="sheet-top">
          <h2 className="sheet-title" id="dlgShareT">
            Compartilhar
          </h2>
          <button className="sheet-x" type="button" aria-label="Fechar" onClick={() => dialog.current?.close()}>
            <CloseIcon />
          </button>
        </div>
        <p className="sheet-sub">Prévia do card. Um toque manda esta imagem para o grupo.</p>
        <div className="seg share-seg" role="group" aria-label="Formato do card">
          {FORMATS.map((f) => (
            <button key={f.id} type="button" aria-pressed={format === f.id} onClick={() => setFormat(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="pc-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={`pc-img pc-${format}`} src={imageUrl} alt={`Card de ${title}`} width={1080} height={format === "story" ? 1920 : 1080} />
        </div>
        <button
          className="btn wide"
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setMessage("");
            const outcome = await shareCard({ imageUrl, pageUrl: window.location.href, title, fileName });
            setBusy(false);
            setMessage(MESSAGE[outcome]);
            if (outcome === "shared" || outcome === "downloaded") track("compartilhou", { tipo: kind, formato: format, via: outcome === "shared" ? "nativo" : "download" });
          }}
        >
          {busy ? "Gerando o card…" : "Compartilhar"}
        </button>
        <p className="share-msg" role="status">
          {message}
        </p>
      </div>
    </dialog>
  );
}
