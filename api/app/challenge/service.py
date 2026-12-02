"""
"Quem é o cara?" no servidor: a resposta do dia nunca sai antes do fim da partida. Uma partida por dia por conta
(até 8 palpites), com resultado gravado para os rankings do dia e da temporada. O dia segue o horário de Brasília.
"""

import asyncio
import re
import time
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import Request
from fastapi.responses import JSONResponse

from app.accounts.nicknames import display
from app.accounts.service import db_call, session_or_error, unavailable
from app.accounts.sessions import current_user
from app.challenge.players import CHALLENGE_IDS, MAX_GUESSES, answer_for, challenge_player, clues, hint_list
from app.challenge.sql import AlreadyGuessed, Attempt, ChallengeOver
from app.espn import origin
from app.espn.client import OriginError, fetch_json
from app.limits import Limit, rate_limited
from app.normalize.athlete import normalize_athlete
from app.ops.base import expect
from app.service import MESSAGES, NO_STORE, Deps, error_response, reject_extra_query

BRASILIA = ZoneInfo("America/Sao_Paulo")
PLAYER_TTL_S = 6 * 3600
LEADERBOARD_SIZE = 50
FIRST_DAY = date(2026, 1, 1)
GUESSES_PER_USER: Limit = (30, 60)
PRIVATE = "private, no-store"
_DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
CHALLENGE_MESSAGES = {
    "unknownPlayer": "Esse jogador não está no desafio.",
    "over": "O desafio de hoje já acabou para você. Volte amanhã.",
    "repeated": "Esse jogador já foi tentado.",
    "invalidDay": "Dia inválido: use AAAA-MM-DD.",
    "invalidScope": "Escopo inválido: use day ou season.",
}


def today(now: datetime) -> str:
    return now.astimezone(BRASILIA).strftime("%Y-%m-%d")


def season_of(day: date) -> tuple[int, date, date]:
    """Temporada da NBA que contém o dia: de 1º de setembro a 31 de agosto, pelo ano em que termina."""
    year = day.year + 1 if day.month >= 9 else day.year
    return year, date(year - 1, 9, 1), date(year, 8, 31)


async def _player(deps: Deps, player_id: str) -> dict[str, Any]:
    key = f"challenge-player:{player_id}"
    cached = deps.memo.get(key)
    if cached is not None and time.monotonic() - cached[0] < PLAYER_TTL_S:
        return cached[1]
    athlete = expect(normalize_athlete(await fetch_json(deps.client, origin.athlete(player_id))))
    player = challenge_player(athlete)
    deps.memo[key] = (time.monotonic(), player)
    return player


def _brief(player: dict[str, Any]) -> dict[str, Any]:
    return {"id": player["id"], "name": player["name"], "headshot": player["headshot"]}


async def _status(deps: Deps, attempt: Attempt, answer: dict[str, Any], hints: list[str]) -> dict[str, Any]:
    guesses = await asyncio.gather(*(_player(deps, pid) for pid in attempt.player_ids))
    over = attempt.solved is not None
    return {
        "guesses": [{"player": _brief(g), "clues": clues(g, answer)} for g in guesses],
        "hints": hints[: 1 + min(attempt.hints, max(0, len(hints) - 1))],
        "hintsUsed": attempt.hints,
        "solved": bool(attempt.solved),
        "over": over,
        "left": MAX_GUESSES - len(attempt.player_ids),
        "ms": attempt.ms,
        "answer": _brief(answer) if over else None,
    }


async def _answer(deps: Deps, day: str) -> dict[str, Any] | JSONResponse:
    try:
        return await _player(deps, answer_for(day))
    except Exception as error:
        detail = error.detail if isinstance(error, OriginError) else type(error).__name__
        deps.log(f"[api/v1] op=challenge origin failure: {detail}")
        return error_response(502, MESSAGES["origin"])


async def today_view(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    now = deps.now()
    day = today(now)
    answer = await _answer(deps, day)
    if isinstance(answer, JSONResponse):
        return answer
    hints = hint_list(answer)
    body: dict[str, Any] = {
        "day": day,
        "maxGuesses": MAX_GUESSES,
        "playerIds": list(CHALLENGE_IDS),
        "hints": hints[:1],
        "hintsAvailable": len(hints),
        "status": None,
    }
    user = await current_user(request, deps)
    if user is not None and deps.database is not None:
        try:
            attempt = await db_call(deps.database.challenge_attempt(user.id, day, now))
            if attempt is not None:
                body["status"] = await _status(deps, attempt, answer, hints)
        except Exception as error:
            deps.log(f"[api/v1] challenge status failed: {type(error).__name__}")
            return unavailable()
    return JSONResponse(body, headers={"Cache-Control": PRIVATE})


async def guess(request: Request, player_id: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    if player_id not in CHALLENGE_IDS:
        return error_response(400, CHALLENGE_MESSAGES["unknownPlayer"])
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    if limited := await rate_limited(deps, db, [(f"challenge:{user.id}", GUESSES_PER_USER)]):
        return limited
    now = deps.now()
    day = today(now)
    answer = await _answer(deps, day)
    if isinstance(answer, JSONResponse):
        return answer
    try:
        attempt = await db_call(db.challenge_guess(user.id, day, player_id, answer["id"], MAX_GUESSES, now))
    except ChallengeOver:
        return error_response(409, CHALLENGE_MESSAGES["over"])
    except AlreadyGuessed:
        return error_response(409, CHALLENGE_MESSAGES["repeated"])
    except Exception as error:
        deps.log(f"[api/v1] challenge guess failed: {type(error).__name__}")
        return unavailable()
    try:
        guessed = await _player(deps, player_id)
        status = await _status(deps, attempt, answer, hint_list(answer))
    except Exception as error:
        deps.log(f"[api/v1] op=challenge origin failure: {type(error).__name__}")
        return error_response(502, MESSAGES["origin"])
    body = {"day": day, "player": _brief(guessed), "clues": clues(guessed, answer), "status": status}
    return JSONResponse(body, headers={"Cache-Control": NO_STORE})


async def hint(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    now = deps.now()
    day = today(now)
    answer = await _answer(deps, day)
    if isinstance(answer, JSONResponse):
        return answer
    hints = hint_list(answer)
    try:
        attempt = await db_call(db.challenge_hint(user.id, day, max(0, len(hints) - 1), now))
        status = await _status(deps, attempt, answer, hints)
    except ChallengeOver:
        return error_response(409, CHALLENGE_MESSAGES["over"])
    except Exception as error:
        deps.log(f"[api/v1] challenge hint failed: {type(error).__name__}")
        return unavailable()
    return JSONResponse({"day": day, "status": status}, headers={"Cache-Control": NO_STORE})


def _parse_day(raw: str | None, now: datetime) -> date | None:
    if raw is None:
        return date.fromisoformat(today(now))
    if not _DAY.fullmatch(raw):
        return None
    try:
        value = date.fromisoformat(raw)
    except ValueError:
        return None
    return value if FIRST_DAY <= value <= date.fromisoformat(today(now)) else None


async def leaderboard(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ("day", "scope")):
        return rejected
    scope = request.query_params.get("scope", "day")
    if scope not in ("day", "season"):
        return error_response(400, CHALLENGE_MESSAGES["invalidScope"])
    now = deps.now()
    day = _parse_day(request.query_params.get("day"), now)
    if day is None:
        return error_response(400, CHALLENGE_MESSAGES["invalidDay"])
    if deps.database is None:
        return unavailable()
    db = deps.database
    user = await current_user(request, deps)
    try:
        if scope == "day":
            body = await _day_board(db, day.isoformat(), user)
        else:
            body = await _season_board(db, day, date.fromisoformat(today(now)), user)
    except Exception as error:
        deps.log(f"[api/v1] leaderboard failed: {type(error).__name__}")
        return unavailable()
    return JSONResponse(body, headers={"Cache-Control": PRIVATE})


async def _day_board(db: Any, day: str, user: Any) -> dict[str, Any]:
    def entry(row: Any) -> dict[str, Any]:
        return {"rank": row.rank, "display": display(row.nickname, row.tag), "guesses": row.guesses, "ms": row.ms}

    rows = await db_call(db.day_leaderboard(day, LEADERBOARD_SIZE))
    mine = await db_call(db.day_position(day, user.id)) if user is not None else None
    return {"scope": "day", "day": day, "entries": [entry(r) for r in rows], "me": entry(mine) if mine else None}


async def _season_board(db: Any, day: date, current: date, user: Any) -> dict[str, Any]:
    def entry(row: Any) -> dict[str, Any]:
        return {
            "rank": row.rank,
            "display": display(row.nickname, row.tag),
            "points": row.points,
            "solved": row.solved,
            "streak": row.streak,
            "best": row.best,
        }

    season, first, last = season_of(day)
    rows = await db_call(db.season_leaderboard(first, last, current, LEADERBOARD_SIZE))
    mine = await db_call(db.season_position(first, last, current, user.id)) if user is not None else None
    return {
        "scope": "season",
        "season": season,
        "entries": [entry(r) for r in rows],
        "me": entry(mine) if mine else None,
    }
