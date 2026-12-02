import { Skeleton } from "@/components/states";

export function PlayersSkeleton() {
  return (
    <div className="hero">
      <div className="stage-tilt">
        <div className="stage stage-skeleton" aria-hidden="true" />
      </div>
      <Skeleton label="Carregando jogadores em destaque…" rows={4} />
    </div>
  );
}
