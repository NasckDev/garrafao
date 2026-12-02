import asyncio
from typing import Any

from app.espn import origin
from app.espn.client import OriginError, fetch_json
from app.normalize.athlete import normalize_athlete, normalize_overview, normalize_search
from app.ops.base import CACHE, OpContext, OpResult, expect, or_none, settle_limited
from app.validate import Query, id_list_param, id_param, search_param

PLAYERS_CONCURRENCY = 6


async def player_profile(ctx: OpContext, athlete_id: str) -> dict[str, Any]:
    """Perfil + médias. A falha só das médias não derruba o perfil: devolve `stats: None`."""
    athlete_raw, overview_raw = await asyncio.gather(
        fetch_json(ctx.client, origin.athlete(athlete_id)),
        or_none(fetch_json(ctx.client, origin.overview(athlete_id))),
        return_exceptions=True,
    )
    if isinstance(athlete_raw, BaseException):
        raise athlete_raw
    return {
        "athlete": expect(normalize_athlete(athlete_raw)),
        "stats": None if overview_raw is None else normalize_overview(overview_raw),
    }


async def athlete(query: Query, ctx: OpContext) -> OpResult:
    profile = expect(normalize_athlete(await fetch_json(ctx.client, origin.athlete(id_param(query)))))
    return OpResult(profile, CACHE.profile)


async def overview(query: Query, ctx: OpContext) -> OpResult:
    stats = normalize_overview(await fetch_json(ctx.client, origin.overview(id_param(query))))
    return OpResult(stats if stats is not None else {"season": None, "career": None}, CACHE.stats)


async def players(query: Query, ctx: OpContext) -> OpResult:
    ids = id_list_param(query)
    profiles = await settle_limited(ids, PLAYERS_CONCURRENCY, lambda athlete_id: player_profile(ctx, athlete_id))
    found = [profile for profile in profiles if profile is not None]
    missing = [athlete_id for athlete_id, profile in zip(ids, profiles, strict=True) if profile is None]
    if not found:
        raise OriginError("status")
    return OpResult({"players": found, "missing": missing}, CACHE.partial if missing else CACHE.stats)


async def search(query: Query, ctx: OpContext) -> OpResult:
    hits = normalize_search(await fetch_json(ctx.client, origin.search(search_param(query))))
    return OpResult(hits, CACHE.profile)
