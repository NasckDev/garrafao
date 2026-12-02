"""
Apuração dos palpites: jogos com palpite, início há mais de 2 h e ainda sem resultado recebem o vencedor pelo
resumo da ESPN. Cancelado fecha sem vencedor (ninguém pontua); adiado só atualiza a data e espera.
"""

from datetime import datetime, timedelta
from typing import Any

from app.espn import origin
from app.espn.client import fetch_json
from app.groups.sql import GameRow, GroupStore
from app.jscompat import parse_date
from app.normalize.summary import normalize_summary
from app.ops.base import expect, league_day, settle_limited
from app.service import Deps

SETTLE_AFTER = timedelta(hours=2)
"""Um jogo da NBA dura cerca de 2h30: antes disso não adianta consultar o resultado."""
SETTLE_CONCURRENCY = 4


def game_row(game: dict[str, Any]) -> GameRow:
    start = parse_date(game["date"])
    if start is None:
        raise ValueError("data do jogo inválida")
    return GameRow(
        game_id=game["id"],
        day=league_day(start),
        start_at=start,
        home=game["home"]["team"],
        away=game["away"]["team"],
        status=game["status"],
    )


def winner_of(game: dict[str, Any]) -> str | None:
    home, away = game["home"], game["away"]
    if home["winner"] != away["winner"]:
        return "home" if home["winner"] else "away"
    if home["score"] is not None and away["score"] is not None and home["score"] != away["score"]:
        return "home" if home["score"] > away["score"] else "away"
    return None


async def _final_game(deps: Deps, game_id: str) -> dict[str, Any]:
    return expect(normalize_summary(await fetch_json(deps.client, origin.summary(game_id))))["game"]


async def settle_pending(deps: Deps, db: GroupStore, now: datetime, limit: int, group_id: int | None) -> int:
    rows = await db.pending_games(now - SETTLE_AFTER, limit, group_id)
    games = await settle_limited([row.game_id for row in rows], SETTLE_CONCURRENCY, lambda gid: _final_game(deps, gid))
    settled = 0
    for game in games:
        if game is None:
            continue
        if game["status"] == "postponed":
            await db.save_game(game_row(game))
        elif game["status"] == "canceled":
            await db.settle_game(game["id"], game["status"], None, now)
            settled += 1
        elif game["state"] == "post" and game["status"] == "final" and (winner := winner_of(game)):
            await db.settle_game(game["id"], game["status"], winner, now)
            settled += 1
    return settled
