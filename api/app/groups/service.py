"""
Palpites em grupo: entrada com apelido e convite (sem senha, sem e-mail), 1 ponto por vencedor certo, palpite
fechado no início real do jogo (conferido na ESPN pelo servidor). Sem dinheiro e sem odds.
Membro autenticado por `Authorization: Bearer <token>`; grupo de outro membro responde 404, sem revelar que existe.
"""

import asyncio
from typing import Any
from uuid import UUID

from fastapi import Request
from fastapi.responses import JSONResponse, Response

from app.accounts.sessions import current_user
from app.espn import origin
from app.espn.client import OriginError, fetch_json
from app.groups.settle import game_row, settle_pending, winner_of
from app.groups.sql import CodeTaken, Group, GroupFull, GroupNotFound, Member, NicknameTaken
from app.groups.tokens import (
    NAME_MAX,
    NICKNAME_MAX,
    bearer_hash,
    clean_label,
    new_code,
    new_token,
    same_hash,
    valid_code,
)
from app.jscompat import locale_key, parse_date
from app.limits import Limit, client_of, rate_limited
from app.normalize.game import normalize_scoreboard
from app.normalize.summary import normalize_summary
from app.ops.base import league_day
from app.service import MESSAGES, NO_STORE, Deps, error_response, reject_extra_query
from app.store import DB_TIMEOUT_S, Database
from app.validate import ParamError, date_param, id_param

MAX_MEMBERS = 50
CODE_ATTEMPTS = 3
LAZY_SETTLE_LIMIT = 5
LAZY_SETTLE_S = 4.0
PRIVATE = "private, no-store"
CREATE_PER_CLIENT: Limit = (10, 3600)
JOIN_PER_CLIENT: Limit = (30, 3600)
LEAVE_PER_CLIENT: Limit = (30, 3600)
PICKS_PER_MEMBER: Limit = (60, 60)
PICKS_PER_CLIENT: Limit = (120, 60)
GROUP_MESSAGES = {
    "invalidName": f"Nome do grupo inválido: use de 1 a {NAME_MAX} letras, números, espaço, ponto, hífen, "
    "apóstrofo ou sublinhado.",
    "invalidNickname": f"Apelido inválido: use de 1 a {NICKNAME_MAX} letras, números, espaço, ponto, hífen, "
    "apóstrofo ou sublinhado.",
    "nicknameTaken": "Esse apelido já está no grupo. Escolha outro.",
    "full": f"O grupo já tem {MAX_MEMBERS} membros.",
    "closed": "Palpites encerrados: o jogo já começou.",
    "unavailable": "Palpites indisponíveis no momento.",
}


def _unavailable() -> JSONResponse:
    return error_response(503, GROUP_MESSAGES["unavailable"])


def _not_found() -> JSONResponse:
    return error_response(404, MESSAGES["notFound"])


def _group_body(group: Group) -> dict[str, str]:
    return {"code": group.code, "name": group.name}


def _member_body(member: Member) -> dict[str, Any]:
    return {"id": member.id, "nickname": member.nickname}


def _joined(group: Group, member: Member, token: str) -> JSONResponse:
    body = {"group": _group_body(group), "member": _member_body(member), "token": token}
    return JSONResponse(body, status_code=201, headers={"Cache-Control": NO_STORE})


async def _db_call(call: Any) -> Any:
    async with asyncio.timeout(DB_TIMEOUT_S):
        return await call


async def create_group(request: Request, name: str, nickname: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    clean_name, clean_nick = clean_label(name, NAME_MAX), clean_label(nickname, NICKNAME_MAX)
    if clean_name is None:
        return error_response(400, GROUP_MESSAGES["invalidName"])
    if clean_nick is None:
        return error_response(400, GROUP_MESSAGES["invalidNickname"])
    if deps.database is None:
        return _unavailable()
    db = deps.database
    if limited := await rate_limited(deps, db, [(f"group-create:{client_of(request)}", CREATE_PER_CLIENT)]):
        return limited
    owner = await _owner(request, deps)
    token, token_hash = new_token()
    for _ in range(CODE_ATTEMPTS):
        try:
            group, member = await _db_call(db.create_group(new_code(), clean_name, clean_nick, token_hash, owner))
        except CodeTaken:
            continue
        except Exception as error:
            deps.log(f"[api/v1] group create failed: {type(error).__name__}")
            return _unavailable()
        return _joined(group, member, token)
    deps.log("[api/v1] group create failed: code collisions")
    return _unavailable()


async def join_group(request: Request, code: str, nickname: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    if not valid_code(code):
        return _not_found()
    clean_nick = clean_label(nickname, NICKNAME_MAX)
    if clean_nick is None:
        return error_response(400, GROUP_MESSAGES["invalidNickname"])
    if deps.database is None:
        return _unavailable()
    db = deps.database
    if limited := await rate_limited(deps, db, [(f"group-join:{client_of(request)}", JOIN_PER_CLIENT)]):
        return limited
    owner = await _owner(request, deps)
    token, token_hash = new_token()
    try:
        group, member = await _db_call(db.join_group(code, clean_nick, token_hash, MAX_MEMBERS, owner))
    except GroupNotFound:
        return _not_found()
    except NicknameTaken:
        return error_response(409, GROUP_MESSAGES["nicknameTaken"])
    except GroupFull:
        return error_response(409, GROUP_MESSAGES["full"])
    except Exception as error:
        deps.log(f"[api/v1] group join failed: {type(error).__name__}")
        return _unavailable()
    return _joined(group, member, token)


async def _owner(request: Request, deps: Deps) -> UUID | None:
    """Conta da sessão, se houver: criar ou entrar num grupo logado já vincula o membro a ela."""
    user = await current_user(request, deps)
    return None if user is None else user.id


def member_with_token(members: list[Member], token_hash: bytes) -> Member | None:
    """Comparação em tempo constante contra cada membro do grupo do convite."""
    found = None
    for member in members:
        if same_hash(member.token_hash, token_hash):
            found = member
    return found


async def _authenticate(
    request: Request, deps: Deps, db: Database, code: str
) -> tuple[Group, Member, list[Member]] | None:
    """Membro pelo token Bearer do aparelho ou, sem ele, pela sessão da conta vinculada ao membro."""
    if not valid_code(code):
        return None
    token_hash = bearer_hash(request.headers.get("authorization"))
    user_id = None
    if token_hash is None:
        if "authorization" in request.headers:
            return None
        user_id = await _owner(request, deps)
        if user_id is None:
            return None
    found = await _db_call(db.group_members(code))
    if found is None:
        return None
    group, members = found
    if token_hash is not None:
        me = member_with_token(members, token_hash)
    else:
        me = next((member for member in members if member.user_id == user_id), None)
    return None if me is None else (group, me, members)


def _locked(game: dict[str, Any], now: Any) -> bool:
    if game["state"] != "pre":
        return True
    start = parse_date(game["date"])
    return bool(game["timeValid"]) and start is not None and now >= start


async def _day_games(deps: Deps, day: str) -> list[dict[str, Any]] | None:
    try:
        return normalize_scoreboard(await fetch_json(deps.client, origin.scoreboard_day(day)), day)["games"]
    except Exception as error:
        detail = error.detail if isinstance(error, OriginError) else type(error).__name__
        deps.log(f"[api/v1] op=group-games origin failure: {detail}")
        return None


async def _lazy_settle(deps: Deps, db: Database, group: Group) -> None:
    try:
        async with asyncio.timeout(LAZY_SETTLE_S):
            await settle_pending(deps, db, deps.now(), LAZY_SETTLE_LIMIT, group.id)
    except Exception as error:
        deps.log(f"[api/v1] lazy settle failed: {type(error).__name__}")


def _ranking(rows: list[Any]) -> list[dict[str, Any]]:
    entries = [
        {
            "member": {"id": row.member_id, "nickname": row.nickname},
            "points": row.hits,
            "hits": row.hits,
            "picks": row.picks,
        }
        for row in rows
    ]
    return sorted(entries, key=lambda entry: (-entry["points"], locale_key(entry["member"]["nickname"])))


async def view_group(request: Request, code: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ("date",)):
        return rejected
    if deps.database is None:
        return _unavailable()
    db = deps.database
    try:
        found = await _authenticate(request, deps, db, code)
    except Exception as error:
        deps.log(f"[api/v1] group view failed: {type(error).__name__}")
        return _unavailable()
    if found is None:
        return _not_found()
    group, me, members = found
    now = deps.now()
    dates = request.query_params.getlist("date")
    raw_date = dates[0] if dates else None
    try:
        day = date_param({"date": raw_date}, now) if raw_date is not None else league_day(now)
    except ParamError as error:
        return error_response(400, error.message)

    await _lazy_settle(deps, db, group)
    games = await _day_games(deps, day)
    nicknames = {member.id: member.nickname for member in members}
    try:
        ranking = await _db_call(db.ranking(group.id))
        picks = await _db_call(db.day_picks(group.id, [g["id"] for g in games or []]))
    except Exception as error:
        deps.log(f"[api/v1] group view failed: {type(error).__name__}")
        return _unavailable()

    def game_entry(game: dict[str, Any]) -> dict[str, Any]:
        locked = _locked(game, now)
        game_picks = [pick for pick in picks if pick.game_id == game["id"]]
        return {
            "game": game,
            "locked": locked,
            "myPick": next((pick.side for pick in game_picks if pick.member_id == me.id), None),
            "picks": (
                [
                    {"memberId": p.member_id, "nickname": nicknames.get(p.member_id, ""), "side": p.side}
                    for p in game_picks
                ]
                if locked
                else None
            ),
            "winner": winner_of(game) if game["status"] == "final" else None,
        }

    body = {
        "group": _group_body(group),
        "me": _member_body(me),
        "members": [_member_body(member) for member in members],
        "ranking": _ranking(ranking),
        "date": day,
        "games": None if games is None else [game_entry(game) for game in games],
    }
    return JSONResponse(body, headers={"Cache-Control": PRIVATE})


async def _pickable(deps: Deps, game_id: str) -> dict[str, Any] | JSONResponse:
    try:
        detail = normalize_summary(await fetch_json(deps.client, origin.summary(game_id)))
    except OriginError as error:
        if error.status == 404:
            return _not_found()
        deps.log(f"[api/v1] op=pick origin failure: {error.detail}")
        return error_response(502, MESSAGES["origin"])
    if detail is None:
        deps.log("[api/v1] op=pick origin failure: payload")
        return error_response(502, MESSAGES["origin"])
    if _locked(detail["game"], deps.now()):
        return error_response(409, GROUP_MESSAGES["closed"])
    return detail["game"]


async def make_pick(request: Request, code: str, raw_game_id: str, side: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    try:
        game_id = id_param({"gameId": raw_game_id}, "gameId")
    except ParamError as error:
        return error_response(400, error.message)
    if deps.database is None:
        return _unavailable()
    db = deps.database
    try:
        found = await _authenticate(request, deps, db, code)
    except Exception as error:
        deps.log(f"[api/v1] pick failed: {type(error).__name__}")
        return _unavailable()
    if found is None:
        return _not_found()
    _, me, _ = found
    buckets = [(f"pick-member:{me.id}", PICKS_PER_MEMBER), (f"pick-client:{client_of(request)}", PICKS_PER_CLIENT)]
    if limited := await rate_limited(deps, db, buckets):
        return limited
    game = await _pickable(deps, game_id)
    if isinstance(game, JSONResponse):
        return game
    try:
        await _db_call(db.save_game(game_row(game)))
        await _db_call(db.save_pick(me.id, game_id, side))
    except Exception as error:
        deps.log(f"[api/v1] pick failed: {type(error).__name__}")
        return _unavailable()
    return JSONResponse({"gameId": game_id, "side": side}, headers={"Cache-Control": NO_STORE})


async def leave_group(request: Request, code: str) -> Response:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    if deps.database is None:
        return _unavailable()
    db = deps.database
    if limited := await rate_limited(deps, db, [(f"group-leave:{client_of(request)}", LEAVE_PER_CLIENT)]):
        return limited
    try:
        found = await _authenticate(request, deps, db, code)
        if found is None:
            return _not_found()
        group, me, _ = found
        await _db_call(db.leave_group(group.id, me.id))
    except Exception as error:
        deps.log(f"[api/v1] group leave failed: {type(error).__name__}")
        return _unavailable()
    return Response(status_code=204, headers={"Cache-Control": NO_STORE})
