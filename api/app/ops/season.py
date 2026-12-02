import asyncio
from typing import Any, Literal

from app.espn import origin
from app.espn.client import SLOW_EXTRA_S, OriginError, fetch_json
from app.jscompat import iso_utc
from app.normalize.athlete import normalize_athlete, normalize_teams
from app.normalize.awards import AWARDS, athlete_brief, build_award, find_finals, normalize_leaders, parse_award_refs
from app.normalize.game import normalize_game_list
from app.normalize.season import build_season_events, normalize_draft, normalize_season, season_label, season_months
from app.ops.base import CACHE, OpContext, OpResult, current_season, expect, finals_months, or_none, settle_limited
from app.ops.players import PLAYERS_CONCURRENCY
from app.validate import Query, year_param

MONTHS_CONCURRENCY = 5
AWARDS_CONCURRENCY = 6
Absent = Literal["absent"]
Failed = Literal["failed"]


async def _month_games(ctx: OpContext, month: str) -> list[dict[str, Any]]:
    return normalize_game_list(await fetch_json(ctx.client, origin.scoreboard_month(month), SLOW_EXTRA_S))


async def _required_and_optional(required: Any, *optional: Any) -> list[Any]:
    """`Promise.all` com uma parte obrigatória (a falha dela derruba a operação) e partes opcionais."""
    results = await asyncio.gather(required, *(or_none(task) for task in optional), return_exceptions=True)
    if isinstance(results[0], BaseException):
        raise results[0]
    return results


async def season(query: Query, ctx: OpContext) -> OpResult:
    info = expect(normalize_season(await fetch_json(ctx.client, origin.season(year_param(query, ctx.now)))))
    return OpResult(info, CACHE.static)


async def draft(query: Query, ctx: OpContext) -> OpResult:
    year = year_param(query, ctx.now)
    core, site = await _required_and_optional(
        fetch_json(ctx.client, origin.draft_core(year)), fetch_json(ctx.client, origin.draft_site(year))
    )
    info = expect(normalize_draft(core, site))
    return OpResult(info, CACHE.static if info["state"] == "post" else CACHE.profile)


async def events(query: Query, ctx: OpContext) -> OpResult:
    year = year_param(query, ctx.now, "season")
    season_raw, cup_tournament, cup_season = await _required_and_optional(
        fetch_json(ctx.client, origin.season(year)),
        fetch_json(ctx.client, origin.cup_tournament()),
        fetch_json(ctx.client, origin.cup_season(year)),
    )
    info = expect(normalize_season(season_raw))
    months = season_months(info)
    lists = await settle_limited(months, MONTHS_CONCURRENCY, lambda month: _month_games(ctx, month))
    body = build_season_events(info, cup_tournament, cup_season, list(zip(months, lists, strict=True)))
    return OpResult(body, CACHE.partial if body["months"]["failed"] else CACHE.events)


async def _season_finals(ctx: OpContext, season_raw: Any) -> dict[str, Any] | None | Failed:
    """Campeão da temporada pelo calendário dos playoffs. `failed` quando a origem não respondeu."""
    info = None if season_raw is None else normalize_season(season_raw)
    if info is None:
        return "failed"
    playoffs = next((phase for phase in info["phases"] if phase["slug"] == "playoffs"), None)
    if playoffs is None or not playoffs["end"] or (playoffs["start"] and playoffs["start"] > iso_utc(ctx.now)):
        return None
    lists = await settle_limited(finals_months(playoffs["end"]), MONTHS_CONCURRENCY, lambda m: _month_games(ctx, m))
    if any(games is None for games in lists):
        return "failed"
    return find_finals([game for games in lists if games is not None for game in games])


async def _award_refs(ctx: OpContext, year: int, award_id: str) -> dict[str, Any] | Absent:
    """A core devolve 404 para prêmio ainda não dado: fica de fora. Qualquer outra falha sobe."""
    try:
        refs = expect(parse_award_refs(await fetch_json(ctx.client, origin.award(year, award_id))))
    except OriginError as error:
        if error.status == 404:
            return "absent"
        raise
    return refs if refs["winners"] else "absent"


async def _resolve_athlete(ctx: OpContext, athlete_id: str) -> dict[str, Any]:
    return expect(normalize_athlete(await fetch_json(ctx.client, origin.athlete(athlete_id))))


async def season_awards(ctx: OpContext, year: int) -> dict[str, Any]:
    """Prêmios individuais de uma temporada; falha de um prêmio (ou do vencedor) entra em `failed` como aviso."""
    results, teams_raw, season_raw = await asyncio.gather(
        settle_limited([award.id for award in AWARDS], AWARDS_CONCURRENCY, lambda aid: _award_refs(ctx, year, aid)),
        or_none(fetch_json(ctx.client, origin.teams())),
        or_none(fetch_json(ctx.client, origin.season(year))),
    )
    winner_ids = [winner["athleteId"] for result in results if isinstance(result, dict) for winner in result["winners"]]
    athlete_ids = list(dict.fromkeys(winner_ids))
    resolved, finals = await asyncio.gather(
        settle_limited(athlete_ids, PLAYERS_CONCURRENCY, lambda athlete_id: _resolve_athlete(ctx, athlete_id)),
        _season_finals(ctx, season_raw),
    )
    athletes = {athlete["id"]: athlete_brief(athlete) for athlete in resolved if athlete is not None}
    teams = {} if teams_raw is None else {team["id"]: team for team in normalize_teams(teams_raw)}

    awards: list[dict[str, Any]] = []
    failed: list[str] = []
    for definition, result in zip(AWARDS, results, strict=True):
        if result == "absent":
            continue
        award = build_award(definition, result, athletes, teams) if result is not None else None
        if award is not None:
            awards.append(award)
        else:
            failed.append(definition.key)
    if finals == "failed":
        failed.append("finals")

    info = None if season_raw is None else normalize_season(season_raw)
    return {
        "year": year,
        "label": info["label"] if info is not None else season_label(year),
        "awards": awards,
        "finals": None if finals == "failed" else finals,
        "failed": failed,
    }


async def awards(query: Query, ctx: OpContext) -> OpResult:
    year = year_param(query, ctx.now)
    body = await season_awards(ctx, year)
    if not body["awards"] and body["finals"] is None and body["failed"]:
        raise OriginError("status")
    if body["failed"]:
        cache = CACHE.partial
    elif year < current_season(ctx.now):
        cache = CACHE.static
    else:
        cache = CACHE.profile
    return OpResult(body, cache)


async def leaders(query: Query, ctx: OpContext) -> OpResult:
    year = year_param(query, ctx.now, "season")
    body = expect(normalize_leaders(await fetch_json(ctx.client, origin.leaders(year), SLOW_EXTRA_S)))
    return OpResult(body, CACHE.static if year < current_season(ctx.now) else CACHE.stats)
