"""Lista fechada de operações: as 15 do v1 (server/ops.ts) e as novas da v2, cada uma com parâmetros e cache."""

from app.ops import games, league, players, season
from app.ops.base import CACHE, CachePolicy, OpContext, Operation, OpResult

OPERATIONS: dict[str, Operation] = {
    "scoreboard": Operation(("date",), games.scoreboard),
    "summary": Operation(("event",), games.summary),
    "standings": Operation((), league.standings),
    "news": Operation((), league.news),
    "teams": Operation((), league.teams),
    "roster": Operation(("team",), league.roster),
    "athlete": Operation(("id",), players.athlete),
    "overview": Operation(("id",), players.overview),
    "players": Operation(("ids",), players.players),
    "search": Operation(("q",), players.search),
    "season": Operation(("year",), season.season),
    "draft": Operation(("year",), season.draft),
    "events": Operation(("season",), season.events),
    "awards": Operation(("year",), season.awards),
    "leaders": Operation(("season",), season.leaders),
    "highlights": Operation(("date",), games.highlights),
    "brazilians": Operation((), league.brazilians),
}

__all__ = ["CACHE", "OPERATIONS", "CachePolicy", "OpContext", "OpResult", "Operation"]
