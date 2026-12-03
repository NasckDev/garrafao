"""
Conta anônima criada no primeiro uso (`POST /me`), perfil, troca de apelido, sugestões e saída.
A conta guarda só apelido, tag e vínculos (passkey, código de recuperação, `sub` do Google): nada de e-mail.
"""

import asyncio
import os
import uuid
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse, Response

from app.accounts.nicknames import (
    NICK_MAX,
    NICK_MIN,
    NICK_PATTERN,
    TAG_MAX,
    offensive,
    random_nickname,
    suggestions,
    tag_candidates,
)
from app.accounts.sessions import COOKIE, clear_cookie, current_user, profile, secret_hash, start_session
from app.accounts.sql import User
from app.limits import Limit, client_of, rate_limited
from app.service import NO_STORE, Deps, error_response, reject_extra_query
from app.store import DB_TIMEOUT_S, Database

ACCOUNTS_PER_CLIENT: Limit = (20, 3600)
RENAMES_PER_DAY: Limit = (5, 86400)
SUGGESTIONS = 6
ACCOUNT_MESSAGES = {
    "noSession": "Entre ou crie sua conta primeiro.",
    "unavailable": "Contas indisponíveis no momento.",
    "invalidNickname": f"Apelido inválido: use de {NICK_MIN} a {NICK_MAX} letras, números ou _ (sem espaço).",
    "offensive": "Esse apelido não dá. Escolha outro.",
    "nicknameFull": "Esse apelido está esgotado. Escolha outro.",
    "tooManyRenames": "Você já trocou de apelido 5 vezes hoje. Tente amanhã.",
}


def unavailable() -> JSONResponse:
    return error_response(503, ACCOUNT_MESSAGES["unavailable"])


def no_session() -> JSONResponse:
    return error_response(401, ACCOUNT_MESSAGES["noSession"])


async def db_call(call: Any) -> Any:
    async with asyncio.timeout(DB_TIMEOUT_S):
        return await call


async def profile_body(db: Database, user: User) -> dict[str, Any]:
    fresh = await db_call(db.user_by_id(user.id)) or user
    return profile(fresh, await db_call(db.account_stats(user.id)))


async def session_or_error(request: Request, deps: Deps) -> tuple[Database, User] | JSONResponse:
    if deps.database is None:
        return unavailable()
    user = await current_user(request, deps)
    return no_session() if user is None else (deps.database, user)


async def create_account(db: Database) -> User | None:
    return await db_call(db.create_user(uuid.uuid4(), random_nickname(), tag_candidates()))


async def start(request: Request) -> JSONResponse:
    """Primeiro uso: cria a conta anônima e a sessão. Com sessão válida, só devolve o perfil."""
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    if deps.database is None:
        return unavailable()
    db = deps.database
    existing = await current_user(request, deps)
    try:
        if existing is not None:
            return JSONResponse(await profile_body(db, existing), headers={"Cache-Control": NO_STORE})
        if limited := await rate_limited(deps, db, [(f"account:{client_of(request)}", ACCOUNTS_PER_CLIENT)]):
            return limited
        user = await create_account(db)
        if user is None:
            deps.log("[api/v1] account create failed: no free tag")
            return unavailable()
        response = JSONResponse(await profile_body(db, user), status_code=201, headers={"Cache-Control": NO_STORE})
        await start_session(request, deps, db, response, user, "anonymous")
    except Exception as error:
        deps.log(f"[api/v1] account create failed: {type(error).__name__}")
        return unavailable()
    return response


async def me(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    try:
        body = await profile_body(db, user)
    except Exception as error:
        deps.log(f"[api/v1] profile failed: {type(error).__name__}")
        return unavailable()
    return JSONResponse(body, headers={"Cache-Control": NO_STORE})


async def rename(request: Request, nickname: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    if not NICK_PATTERN.fullmatch(nickname):
        return error_response(400, ACCOUNT_MESSAGES["invalidNickname"])
    if offensive(nickname):
        return error_response(400, ACCOUNT_MESSAGES["offensive"])
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    if user.nickname == nickname:
        return JSONResponse(await profile_body(db, user), headers={"Cache-Control": NO_STORE})
    limited = await rate_limited(deps, db, [(f"rename:{user.id}", RENAMES_PER_DAY)], ACCOUNT_MESSAGES["tooManyRenames"])
    if limited:
        return limited
    try:
        renamed = await db_call(db.rename_user(user.id, nickname, tag_candidates(keep=user.tag)))
        if renamed is None:
            return error_response(409, ACCOUNT_MESSAGES["nicknameFull"])
        body = await profile_body(db, renamed)
    except Exception as error:
        deps.log(f"[api/v1] rename failed: {type(error).__name__}")
        return unavailable()
    return JSONResponse(body, headers={"Cache-Control": NO_STORE})


async def logout(request: Request) -> Response:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    token_hash = secret_hash(request.cookies.get(COOKIE))
    if token_hash is not None and deps.database is not None:
        try:
            await db_call(deps.database.delete_session(token_hash))
        except Exception as error:
            deps.log(f"[api/v1] logout failed: {type(error).__name__}")
            return unavailable()
    response = Response(status_code=204, headers={"Cache-Control": NO_STORE})
    clear_cookie(response, COOKIE)
    return response


async def suggest(request: Request) -> JSONResponse:
    """Seis apelidos com tag ainda livre (um apelido esgota quando as 10 000 tags estão em uso)."""
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    candidates = suggestions(SUGGESTIONS * 2)
    if deps.database is not None:
        try:
            usage = await db_call(deps.database.nickname_usage(candidates))
            candidates = [n for n in candidates if usage.get(n.lower(), 0) <= TAG_MAX]
        except Exception as error:
            deps.log(f"[api/v1] nickname suggest failed: {type(error).__name__}")
    return JSONResponse({"suggestions": candidates[:SUGGESTIONS]}, headers={"Cache-Control": NO_STORE})


def providers(request: Request) -> JSONResponse:
    if rejected := reject_extra_query(request, ()):
        return rejected
    google = bool(os.environ.get("GOOGLE_CLIENT_ID") and os.environ.get("GOOGLE_CLIENT_SECRET"))
    return JSONResponse(
        {"google": google, "passkey": True, "recovery": True},
        headers={"Cache-Control": "public, max-age=0, s-maxage=300"},
    )
