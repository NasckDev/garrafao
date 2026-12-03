"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useNews } from "@/api/hooks";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { formatDateTime } from "@/lib/format";
import { usePersisted } from "@/lib/storage";
import { TEAMS } from "@/lib/teams";
import { safeExternal, safeImage } from "@/lib/urls";

/** Descrição só quando acrescenta algo: sem repetir a manchete e sem travessão no começo. */
export function usefulDescription(headline: string, description: string | null): string | null {
  const clean = (description ?? "").replace(/^[\s—–-]+/, "").trim();
  if (!clean) return null;
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return norm(clean) === norm(headline) || norm(clean).startsWith(norm(headline)) ? null : clean;
}

function mentions(text: string, teams: readonly string[]) {
  const lower = text.toLowerCase();
  return teams.some((abbr) => {
    const name = TEAMS[abbr]?.[0] ?? "";
    const short = name.split(" ").pop() ?? "";
    return (short && lower.includes(short.toLowerCase())) || (name && lower.includes(name.toLowerCase()));
  });
}

export function NoticiasView() {
  const news = useNews();
  const { teams } = usePersisted();
  const [onlyMine, setOnlyMine] = useState(false);
  return (
    <section className="view-in" aria-labelledby="newsT">
      <Link className="back" href="/mais">
        <span aria-hidden="true">←</span> Mais
      </Link>
      <h1 className="vt" id="newsT">
        Notícias
      </h1>
      <p className="vt-sub">Manchetes da NBA na ESPN (em inglês). Toque para ler a matéria completa.</p>
      {news.isPending ? (
        <Skeleton label="Carregando notícias…" rows={6} variant="cards" />
      ) : news.isError ? (
        <ErrorState error={news.error} onRetry={() => void news.refetch()} title="Não foi possível carregar as notícias" />
      ) : news.data.data.length === 0 ? (
        <EmptyState title="Sem manchetes agora">Nenhuma manchete chegou agora. Tente mais tarde.</EmptyState>
      ) : (
        <>
          <SourceNotice source={news.data} what="as notícias" onRetry={() => void news.refetch()} />
          {teams.length ? (
            <div className="seg news-filter" role="group" aria-label="Filtrar notícias">
              <button type="button" aria-pressed={!onlyMine} onClick={() => setOnlyMine(false)}>
                Todas
              </button>
              <button type="button" aria-pressed={onlyMine} onClick={() => setOnlyMine(true)}>
                Dos seus times ({news.data.data.filter((item) => mentions(`${item.headline} ${item.description ?? ""}`, teams)).length})
              </button>
            </div>
          ) : null}
          <ul className="news">
            {news.data.data.filter((item) => !onlyMine || mentions(`${item.headline} ${item.description ?? ""}`, teams)).map((item) => {
              const image = safeImage(item.image?.url);
              const href = safeExternal(item.url);
              return (
              <li key={item.id} className="news-card">
                {image ? <Image src={image} alt="" width={640} height={360} sizes="(max-width: 700px) 100vw, 400px" /> : null}
                <div className="news-body">
                  <h2 lang="en">
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {item.headline}
                        <span className="sr"> (abre a ESPN em nova aba)</span>
                      </a>
                    ) : (
                      item.headline
                    )}
                  </h2>
                  {usefulDescription(item.headline, item.description) ? <p lang="en">{usefulDescription(item.headline, item.description)}</p> : null}
                  <p className="news-meta">
                    {item.published ? <time dateTime={item.published}>{formatDateTime(item.published)}</time> : null}
                    {item.byline ? <span lang="en"> · {item.byline}</span> : null}
                  </p>
                </div>
              </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
