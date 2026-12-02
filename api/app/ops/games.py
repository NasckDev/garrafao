from typing import Any

from app.espn import origin
from app.espn.client import OriginError, fetch_json
from app.normalize.boxscore import box_score_performances, rank_performances
from app.normalize.game import normalize_scoreboard
from app.normalize.summary import normalize_summary
from app.ops.base import CACHE, CachePolicy, OpContext, OpResult, expect, league_day, settle_limited
from app.validate import Query, date_param, id_param

_SETTLED_STATUS = ("postponed", "canceled")


def _day_cache(board: dict[str, Any], date: str, ctx: OpContext) -> CachePolicy:
    today = league_day(ctx.now)
    settled = all(game["state"] == "post" or game["status"] in _SETTLED_STATUS for game in board["games"])
    if date < today and settled:
        return CACHE.past_day
    if date == today:
        return CACHE.today
    return CACHE.pregame


async def scoreboard(query: Query, ctx: OpContext) -> OpResult:
    date = date_param(query, ctx.now)
    board = normalize_scoreboard(await fetch_json(ctx.client, origin.scoreboard_day(date)), date)
    return OpResult(board, CACHE.live if board["hasLive"] else _day_cache(board, date, ctx))


async def summary(query: Query, ctx: OpContext) -> OpResult:
    detail = expect(normalize_summary(await fetch_json(ctx.client, origin.summary(id_param(query, "event")))))
    state = detail["game"]["state"]
    cache = CACHE.live if state == "in" else CACHE.past_day if state == "post" else CACHE.pregame
    return OpResult(detail, cache)


HIGHLIGHTS_LIMIT = 10
SUMMARIES_CONCURRENCY = 6


async def _performances(ctx: OpContext, event_id: str) -> list[dict[str, Any]]:
    return expect(box_score_performances(await fetch_json(ctx.client, origin.summary(event_id))))


async def highlights(query: Query, ctx: OpContext) -> OpResult:
    """Melhores atuações dos jogos encerrados do dia, pelo box score de cada um. Resumo que falha vira `failed`."""
    date = date_param(query, ctx.now)
    board = normalize_scoreboard(await fetch_json(ctx.client, origin.scoreboard_day(date)), date)
    finished = [game["id"] for game in board["games"] if game["status"] == "final"]
    results = await settle_limited(finished, SUMMARIES_CONCURRENCY, lambda event_id: _performances(ctx, event_id))
    failed = [event_id for event_id, result in zip(finished, results, strict=True) if result is None]
    if finished and len(failed) == len(finished):
        raise OriginError("status")
    performances = [item for result in results if result is not None for item in result]
    body = {"date": date, "highlights": rank_performances(performances, HIGHLIGHTS_LIMIT), "failed": failed}
    return OpResult(body, CACHE.partial if failed else _day_cache(board, date, ctx))
