import type { ReactNode } from "react";
import { ApiError } from "@/api/client";
import type { Sourced } from "@/api/hooks";
import { formatDateTime } from "@/lib/format";

export function Skeleton({ label = "Carregando…", rows = 3, variant = "rows" }: { label?: string; rows?: number; variant?: "rows" | "cards" }) {
  return (
    <div className={`skeleton skeleton-${variant}`} role="status" aria-live="polite">
      <span className="sr">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sk-block" aria-hidden="true" />
      ))}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state state-empty" role="status">
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
    </div>
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === "offline") return "Sem conexão. Confira a internet e tente de novo.";
    if (error.kind === "unavailable") return "A fonte de dados não respondeu agora. Tente de novo em instantes.";
    if (error.kind === "not-found") return "Não encontramos esse dado na fonte.";
    if (error.kind === "busy") return `Muitos pedidos seguidos. Tente de novo${error.retryAfter ? ` em ${error.retryAfter} s` : " em instantes"}.`;
    return error.message;
  }
  return "Algo deu errado ao carregar.";
}

export function ErrorState({ error, onRetry, title = "Não foi possível carregar" }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <div className="state state-error" role="alert">
      <h3>{title}</h3>
      <p>{errorMessage(error)}</p>
      {onRetry ? (
        <button type="button" className="btn small" onClick={onRetry}>
          Tentar de novo
        </button>
      ) : null}
    </div>
  );
}

const when = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : formatDateTime(value);
};

/**
 * Aviso de dado antigo: `stale` é o último dado bom guardado pela API (cabeçalho X-Garrafao-Stale);
 * `snapshot` é o instantâneo offline do app. Dado ao vivo não mostra nada.
 */
export function SourceNotice({ source, what, onRetry }: { source: Pick<Sourced<unknown>, "source" | "capturedAt"> | undefined; what: string; onRetry?: () => void }) {
  if (!source || source.source === "live" || !source.capturedAt) return null;
  return (
    <div className="notice notice-offline" role="status">
      <span className="notice-dot" aria-hidden="true" />
      <p>
        {source.source === "stale" ? (
          <>
            <strong>A fonte não respondeu agora.</strong> Mostrando {what} com dados de {when(source.capturedAt)}.
          </>
        ) : (
          <>
            <strong>Sem conexão com a fonte.</strong> Mostrando {what} do instantâneo gravado em {when(source.capturedAt)}.
          </>
        )}
      </p>
      {onRetry ? (
        <button type="button" className="btn small" onClick={onRetry}>
          Tentar de novo
        </button>
      ) : null}
    </div>
  );
}

export function PartialNotice({ children }: { children: ReactNode }) {
  return (
    <div className="notice notice-partial" role="status">
      <span className="notice-dot" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}
