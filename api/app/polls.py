"""
Enquete "Quem leva?" por jogo: contagem pública e um voto por dispositivo, aceito só antes de o jogo começar.
Sem banco a contagem é zero e o voto é recusado (503). O voto tem limite de taxa por cliente (HMAC do IP) e por
dispositivo, em memória e no Postgres; estourou, 429 com `Retry-After`.
"""

import asyncio

from fastapi import Request
from fastapi.responses import JSONResponse

from app.espn import origin
from app.espn.client import OriginError, fetch_json
from app.limits import client_of, rate_limited
from app.normalize.summary import normalize_summary
from app.service import MESSAGES, NO_STORE, NOT_FOUND_CACHE, Deps, error_response, reject_extra_query
from app.store import DB_TIMEOUT_S, PollStore
from app.validate import ParamError, id_param

POLL_CACHE = "public, max-age=0, s-maxage=10, stale-while-revalidate=30"
POLL_MESSAGES = {
    "unavailable": "Enquete indisponível no momento.",
    "closed": "Votação encerrada: o jogo já começou.",
    "invalidVote": "Voto inválido: envie side (home ou away) e device (UUID).",
    "tooMany": "Muitos votos seguidos. Tente de novo em instantes.",
}
VOTES_PER_CLIENT = (20, 60)
"""Votos por cliente (HMAC do IP) por janela de segundos."""
VOTES_PER_DEVICE = (1, 2)
"""Votos por dispositivo por janela de segundos."""


def _counts(game_id: str, home: int, away: int) -> dict[str, int | str]:
    return {"gameId": game_id, "home": home, "away": away, "total": home + away}


async def _read(db: PollStore, game_id: str) -> dict[str, int | str]:
    async with asyncio.timeout(DB_TIMEOUT_S):
        home, away = await db.poll_counts(game_id)
    return _counts(game_id, home, away)


def _game_id(raw: str) -> str:
    return id_param({"gameId": raw}, "gameId")


async def poll_counts(request: Request, raw_game_id: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    try:
        game_id = _game_id(raw_game_id)
    except ParamError as error:
        return error_response(400, error.message)
    if deps.database is None:
        return JSONResponse(_counts(game_id, 0, 0), headers={"Cache-Control": POLL_CACHE})
    try:
        body = await _read(deps.database, game_id)
    except Exception as error:
        deps.log(f"[api/v1] poll counts failed: {type(error).__name__}")
        return error_response(503, POLL_MESSAGES["unavailable"])
    return JSONResponse(body, headers={"Cache-Control": POLL_CACHE})


async def _ensure_not_started(deps: Deps, game_id: str) -> JSONResponse | None:
    try:
        detail = normalize_summary(await fetch_json(deps.client, origin.summary(game_id)))
    except OriginError as error:
        if error.status == 404:
            return error_response(404, MESSAGES["notFound"], NOT_FOUND_CACHE)
        deps.log(f"[api/v1] op=poll origin failure: {error.detail}")
        return error_response(502, MESSAGES["origin"])
    if detail is None:
        deps.log("[api/v1] op=poll origin failure: payload")
        return error_response(502, MESSAGES["origin"])
    if detail["game"]["state"] != "pre":
        return error_response(409, POLL_MESSAGES["closed"])
    return None


async def cast_vote(request: Request, raw_game_id: str, side: str, device: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    try:
        game_id = _game_id(raw_game_id)
    except ParamError as error:
        return error_response(400, error.message)
    if deps.database is None:
        return error_response(503, POLL_MESSAGES["unavailable"])
    db = deps.database
    buckets = [(f"poll-client:{client_of(request)}", VOTES_PER_CLIENT), (f"poll-device:{device}", VOTES_PER_DEVICE)]
    if limited := await rate_limited(deps, db, buckets, POLL_MESSAGES["tooMany"]):
        return limited
    if refusal := await _ensure_not_started(deps, game_id):
        return refusal
    try:
        async with asyncio.timeout(DB_TIMEOUT_S):
            await db.poll_vote(game_id, device, side)
    except Exception as error:
        deps.log(f"[api/v1] poll vote failed: {type(error).__name__}")
        return error_response(503, POLL_MESSAGES["unavailable"])
    try:
        body = await _read(db, game_id)
    except Exception as error:
        deps.log(f"[api/v1] poll counts failed: {type(error).__name__}")
        return error_response(503, POLL_MESSAGES["unavailable"])
    return JSONResponse(body, headers={"Cache-Control": NO_STORE})
