"use client";

import Image from "next/image";
import Link from "next/link";
import { useNews } from "@/api/hooks";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { formatDateTime } from "@/lib/format";
import { safeExternal, safeImage } from "@/lib/urls";

export function NoticiasView() {
  const news = useNews();
  return (
    <section className="view-in" aria-labelledby="newsT">
      <Link className="back" href="/mais">
        <span aria-hidden="true">←</span> Mais
      </Link>
      <h1 className="vt" id="newsT">
        Notícias
      </h1>
      <p className="vt-sub">Manchetes da NBA publicadas pela ESPN, em inglês, com link para a matéria original.</p>
      {news.isPending ? (
        <Skeleton label="Carregando notícias…" rows={6} variant="cards" />
      ) : news.isError ? (
        <ErrorState error={news.error} onRetry={() => void news.refetch()} title="Não foi possível carregar as notícias" />
      ) : news.data.data.length === 0 ? (
        <EmptyState title="Sem manchetes agora">A fonte não devolveu notícias. Tente mais tarde.</EmptyState>
      ) : (
        <>
          <SourceNotice source={news.data} what="as notícias" onRetry={() => void news.refetch()} />
          <ul className="news">
            {news.data.data.map((item) => {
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
                  {item.description ? <p lang="en">{item.description}</p> : null}
                  <p className="news-meta">
                    {item.published ? <time dateTime={item.published}>{formatDateTime(item.published)}</time> : null}
                    {item.byline ? <span lang="en"> · {item.byline}</span> : null}
                    <span className="tag tag-lang">em inglês</span>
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
