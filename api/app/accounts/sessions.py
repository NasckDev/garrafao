"""
Sessão por cookie `gsid` (HttpOnly, Secure, SameSite=Lax, Path=/api/v1, 90 dias) com 32 bytes aleatórios.
O banco guarda só o sha256. Mutação com cookie passa pela checagem de Origin da borda (CSRF: SameSite + Origin).
"""

import asyncio
import base64
import hashlib
import re
import secrets
from datetime import timedelta
from typing import Any

from fastapi import Request
from fastapi.responses import Response

from app.accounts.nicknames import display
from app.accounts.sql import AccountStore, User
from app.service import Deps
from app.store import DB_TIMEOUT_S

COOKIE = "gsid"
COOKIE_PATH = "/api/v1"
SESSION_TTL = timedelta(days=90)
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
_DEVICE_HINTS = (("iphone", "iPhone"), ("ipad", "iPad"), ("android", "Android"), ("windows", "Windows"))
_DEVICE_HINTS_LATE = (("mac os", "Mac"), ("linux", "Linux"))


def new_secret() -> tuple[str, bytes]:
    raw = secrets.token_bytes(32)
    return base64.urlsafe_b64encode(raw).decode().rstrip("="), hashlib.sha256(raw).digest()


def secret_hash(value: str | None) -> bytes | None:
    if value is None or not TOKEN_PATTERN.fullmatch(value):
        return None
    return hashlib.sha256(base64.urlsafe_b64decode(value + "=")).digest()


def device_hint(user_agent: str) -> str:
    """Só o tipo de aparelho, para a pessoa reconhecer a sessão; nada do user-agent inteiro."""
    agent = user_agent.lower()
    for needle, label in (*_DEVICE_HINTS, *_DEVICE_HINTS_LATE):
        if needle in agent:
            return label
    return "outro"


def set_cookie(response: Response, name: str, value: str, max_age: int, path: str = COOKIE_PATH) -> None:
    response.set_cookie(name, value, max_age=max_age, path=path, secure=True, httponly=True, samesite="lax")


def clear_cookie(response: Response, name: str, path: str = COOKIE_PATH) -> None:
    response.delete_cookie(name, path=path, secure=True, httponly=True, samesite="lax")


async def current_user(request: Request, deps: Deps) -> User | None:
    """Usuário da sessão válida (não expirada); sem banco, cookie forjado ou erro de banco, `None`."""
    token_hash = secret_hash(request.cookies.get(COOKIE))
    if token_hash is None or deps.database is None:
        return None
    try:
        async with asyncio.timeout(DB_TIMEOUT_S):
            return await deps.database.session_user(token_hash, deps.now())
    except Exception as error:
        deps.log(f"[api/v1] session lookup failed: {type(error).__name__}")
        return None


async def start_session(
    request: Request, deps: Deps, db: AccountStore, response: Response, user: User, method: str
) -> None:
    """Abre uma sessão nova para `user` e apaga a anterior deste aparelho (se havia)."""
    previous = secret_hash(request.cookies.get(COOKIE))
    token, token_hash = new_secret()
    now = deps.now()
    async with asyncio.timeout(DB_TIMEOUT_S):
        if previous is not None:
            await db.delete_session(previous)
        hint = device_hint(request.headers.get("user-agent", ""))
        await db.create_session(token_hash, user.id, now, now + SESSION_TTL, hint, method)
    set_cookie(response, COOKIE, token, int(SESSION_TTL.total_seconds()))


def profile(user: User, stats: dict[str, int]) -> dict[str, Any]:
    return {
        "id": str(user.id),
        "nickname": user.nickname,
        "tag": user.tag,
        "display": display(user.nickname, user.tag),
        "linked": {"google": user.google, "passkeys": user.passkeys, "recovery": user.recovery},
        "google": {"name": user.google_name, "picture": user.google_picture} if user.google else None,
        "stats": stats,
    }
