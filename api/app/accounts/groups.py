"""
Grupos de palpites ligados à conta: lista para recuperar em outro aparelho e vínculo dos tokens antigos do aparelho.
Um membro só passa para a conta com o token certo daquele grupo e se ainda não pertence a outra conta.
"""

from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse

from app.accounts.service import db_call, session_or_error, unavailable
from app.groups.service import member_with_token
from app.groups.tokens import bearer_hash, valid_code
from app.limits import Limit, rate_limited
from app.service import NO_STORE, Deps, reject_extra_query

MAX_CLAIMS = 20
CLAIMS_PER_USER: Limit = (20, 3600)


async def my_groups(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    try:
        rows = await db_call(db.user_groups(user.id))
    except Exception as error:
        deps.log(f"[api/v1] my groups failed: {type(error).__name__}")
        return unavailable()
    groups = [
        {"group": {"code": code, "name": name}, "member": {"id": member_id, "nickname": nickname}}
        for code, name, member_id, nickname in rows
    ]
    return JSONResponse({"groups": groups}, headers={"Cache-Control": NO_STORE})


async def claim(request: Request, items: list[tuple[str, str]]) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    if limited := await rate_limited(deps, db, [(f"claim:{user.id}", CLAIMS_PER_USER)]):
        return limited
    claimed: list[str] = []
    try:
        for code, token in items[:MAX_CLAIMS]:
            token_hash = bearer_hash(f"Bearer {token}")
            if token_hash is None or not valid_code(code) or code in claimed:
                continue
            group = await db_call(db.group_members(code))
            member = member_with_token(group[1], token_hash) if group else None
            if member is not None and await db_call(db.link_member(member.id, user.id)):
                claimed.append(code)
    except Exception as error:
        deps.log(f"[api/v1] claim failed: {type(error).__name__}")
        return unavailable()
    body: dict[str, Any] = {"claimed": claimed, "skipped": len(items) - len(claimed)}
    return JSONResponse(body, headers={"Cache-Control": NO_STORE})
