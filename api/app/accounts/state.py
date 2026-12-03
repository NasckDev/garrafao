"""
Estado do aparelho guardado na conta (times, jogadores, tema, votos, sequência, atividade do dia e avisos já vistos),
para não se perder ao entrar em outro aparelho. O PUT substitui o estado inteiro pela versão normalizada:
tipo JSON errado num campo conhecido é 400; item inválido, repetido ou excedente é descartado; chave desconhecida
é ignorada.
"""

import re
from datetime import date
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse

from app.accounts.service import db_call, session_or_error, unavailable
from app.challenge.players import canonical_abbr
from app.jscompat import iso_utc
from app.limits import Limit, rate_limited
from app.service import NO_STORE, Deps, error_response, reject_extra_query

TEAMS = frozenset(
    "ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR "
    "UTA WAS".split()
)
"""Siglas canônicas do front (web/src/lib/teams.ts); as da ESPN (GS, NY, SA, UTAH...) são convertidas para elas."""
MAX_TEAMS = 30
MAX_PLAYERS = 100
MAX_VOTES = 500
MAX_DAYS = 400
MAX_COUNT = 10_000
THEMES = ("system", "light", "dark")
SIDES = ("home", "away")
FLAGS = ("intro", "skipTeam", "pushAsked")
PUTS_PER_ACCOUNT: Limit = (60, 60)
PRIVATE = "private, no-store"
_PLAYER = re.compile(r"[1-9][0-9]{0,11}")
_GAME = re.compile(r"[0-9]{1,14}")
_DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
STATE_MESSAGES = {"invalid": "Estado inválido: confira os tipos dos campos."}


class InvalidState(Exception):
    pass


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _expect(value: Any, kind: type) -> None:
    if not isinstance(value, kind):
        raise InvalidState()


def _valid_day(value: Any) -> bool:
    if not isinstance(value, str) or not _DAY.fullmatch(value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def _clamp(value: Any) -> int:
    if not _is_int(value):
        raise InvalidState()
    return max(0, min(MAX_COUNT, value))


def _unique(items: list[str], limit: int) -> list[str]:
    return list(dict.fromkeys(items))[:limit]


def _teams(value: Any) -> list[str]:
    _expect(value, list)
    found = [canonical_abbr(item) for item in value if isinstance(item, str) and len(item) <= 5]
    return _unique([abbr for abbr in found if abbr in TEAMS], MAX_TEAMS)


def _players(value: Any) -> list[str]:
    _expect(value, list)
    return _unique([item for item in value if isinstance(item, str) and _PLAYER.fullmatch(item)], MAX_PLAYERS)


def _votes(value: Any) -> dict[str, str]:
    _expect(value, dict)
    valid = {game: side for game, side in value.items() if _GAME.fullmatch(game) and side in SIDES}
    kept = sorted(valid, key=int, reverse=True)[:MAX_VOTES]
    return {game: valid[game] for game in sorted(kept, key=int)}


def _streak(value: Any) -> dict[str, Any]:
    _expect(value, dict)
    last = value.get("lastDay")
    if last is not None and not isinstance(last, str):
        raise InvalidState()
    return {
        "current": _clamp(value.get("current", 0)),
        "best": _clamp(value.get("best", 0)),
        "lastDay": last if _valid_day(last) else None,
    }


def _daily(value: Any) -> dict[str, dict[str, Any]]:
    _expect(value, dict)
    days: dict[str, dict[str, Any]] = {}
    for day, entry in value.items():
        _expect(entry, dict)
        challenge = entry.get("challenge", False)
        _expect(challenge, bool)
        normalized = {
            "votes": _clamp(entry.get("votes", 0)),
            "challenge": challenge,
            "picks": _clamp(entry.get("picks", 0)),
        }
        if _valid_day(day):
            days[day] = normalized
    return {day: days[day] for day in sorted(days)[-MAX_DAYS:]}


def _flags(value: Any) -> dict[str, bool]:
    _expect(value, dict)
    flags = {}
    for name in FLAGS:
        if name in value:
            _expect(value[name], bool)
            flags[name] = value[name]
    return flags


def _theme(value: Any) -> str | None:
    _expect(value, str)
    return value if value in THEMES else None


_FIELDS = {
    "teams": _teams,
    "players": _players,
    "theme": _theme,
    "votes": _votes,
    "streak": _streak,
    "daily": _daily,
    "flags": _flags,
}


def normalize_state(raw: Any) -> dict[str, Any]:
    """Só os campos conhecidos, validados e cortados aos limites; campos ausentes ficam de fora."""
    _expect(raw, dict)
    state: dict[str, Any] = {}
    for field, normalize in _FIELDS.items():
        if field in raw:
            value = normalize(raw[field])
            if value is not None:
                state[field] = value
    return state


def _body(state: Any, updated_at: Any) -> dict[str, Any]:
    return {"state": state, "updatedAt": iso_utc(updated_at) if updated_at is not None else None}


async def read(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    try:
        saved = await db_call(db.user_state(user.id))
    except Exception as error:
        deps.log(f"[api/v1] state read failed: {type(error).__name__}")
        return unavailable()
    body = _body(None, None) if saved is None else _body(saved[0], saved[1])
    return JSONResponse(body, headers={"Cache-Control": PRIVATE})


async def write(request: Request, raw: Any) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    try:
        state = normalize_state(raw)
    except InvalidState:
        return error_response(400, STATE_MESSAGES["invalid"])
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    if limited := await rate_limited(deps, db, [(f"state:{user.id}", PUTS_PER_ACCOUNT)]):
        return limited
    try:
        updated_at = await db_call(db.save_user_state(user.id, state, deps.now()))
    except Exception as error:
        deps.log(f"[api/v1] state write failed: {type(error).__name__}")
        return unavailable()
    return JSONResponse(_body(state, updated_at), headers={"Cache-Control": NO_STORE})
