from typing import Any

from app.espn import origin
from app.espn.client import OriginError, fetch_json
from app.jscompat import locale_key
from app.normalize.athlete import normalize_roster, normalize_teams, roster_brazilians
from app.normalize.news import normalize_news
from app.normalize.standings import normalize_standings
from app.ops.base import CACHE, OpContext, OpResult, UnexpectedPayload, expect, settle_limited
from app.validate import Query, team_id_param


async def standings(_query: Query, ctx: OpContext) -> OpResult:
    table = normalize_standings(await fetch_json(ctx.client, origin.standings()))
    if not table["conferences"]:
        raise UnexpectedPayload()
    return OpResult(table, CACHE.standings)


async def news(_query: Query, ctx: OpContext) -> OpResult:
    return OpResult(normalize_news(await fetch_json(ctx.client, origin.news())), CACHE.news)


async def teams(_query: Query, ctx: OpContext) -> OpResult:
    team_list = normalize_teams(await fetch_json(ctx.client, origin.teams()))
    if not team_list:
        raise UnexpectedPayload()
    return OpResult(team_list, CACHE.static)


async def roster(query: Query, ctx: OpContext) -> OpResult:
    team_roster = expect(normalize_roster(await fetch_json(ctx.client, origin.roster(team_id_param(query)))))
    return OpResult(team_roster, CACHE.profile)


ROSTERS_CONCURRENCY = 6


async def _brazilians_in(ctx: OpContext, team_id: str) -> list[dict[str, Any]]:
    raw = await fetch_json(ctx.client, origin.roster(team_id))
    expect(normalize_roster(raw))
    return roster_brazilians(raw)


async def brazilians(_query: Query, ctx: OpContext) -> OpResult:
    """Nascidos no Brasil nos elencos dos 30 times (`birthPlace.country`). Elenco que falha encurta o cache."""
    team_list = normalize_teams(await fetch_json(ctx.client, origin.teams()))
    if not team_list:
        raise UnexpectedPayload()
    team_ids = [team["id"] for team in team_list]
    results = await settle_limited(team_ids, ROSTERS_CONCURRENCY, lambda team_id: _brazilians_in(ctx, team_id))
    if all(result is None for result in results):
        raise OriginError("status")
    players = sorted(
        (player for result in results if result is not None for player in result),
        key=lambda player: locale_key(player["name"]),
    )
    return OpResult(players, CACHE.partial if None in results else CACHE.static)
