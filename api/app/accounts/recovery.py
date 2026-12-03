"""
Código de recuperação, mostrado uma vez: `XXXXX-XXXXX-XXXXX-XXXXX` em base32. O primeiro grupo só localiza a
conta; os outros três (75 bits) são o segredo, guardado como scrypt com sal. Vale uma entrada (depois, gere outro).
Tentativas têm limite forte por cliente e por código; errar responde igual, exista a conta ou não.
"""

import hashlib
import hmac
import re
import secrets

from fastapi import Request
from fastapi.responses import JSONResponse

from app.accounts.service import db_call, profile_body, session_or_error, unavailable
from app.accounts.sessions import start_session
from app.limits import Limit, client_of, rate_limited
from app.service import NO_STORE, Deps, error_response, reject_extra_query

ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
GROUP = 5
GROUPS = 4
LOOKUP_ATTEMPTS = 5
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 1
CODES_PER_DAY: Limit = (5, 86400)
TRIES_PER_CLIENT: Limit = (5, 900)
TRIES_PER_CODE: Limit = (10, 86400)
_CONFUSABLE = str.maketrans({"0": "O", "1": "I", "8": "B"})
_CODE = re.compile(rf"[{ALPHABET}]{{{GROUP * GROUPS}}}")
_DECOY_SALT = b"\x00" * 16
RECOVERY_MESSAGES = {
    "invalid": "Código inválido.",
    "tooMany": "Muitas tentativas. Espere um pouco e tente de novo.",
    "limit": "Você já gerou 5 códigos hoje. Tente amanhã.",
}


def _digest(secret: str, salt: bytes) -> bytes:
    return hashlib.scrypt(secret.encode(), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32)


def new_code() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(GROUP * GROUPS))
    return "-".join(raw[i : i + GROUP] for i in range(0, len(raw), GROUP))


def normalize(code: str) -> str | None:
    """Aceita minúsculas, espaços e hífens, e troca 0/1/8 (que não existem em base32) por O/I/B."""
    compact = re.sub(r"[\s-]", "", code.upper()).translate(_CONFUSABLE)
    return compact if _CODE.fullmatch(compact) else None


async def create(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    if limited := await rate_limited(
        deps, db, [(f"recovery-new:{user.id}", CODES_PER_DAY)], RECOVERY_MESSAGES["limit"]
    ):
        return limited
    try:
        for _ in range(LOOKUP_ATTEMPTS):
            code = new_code()
            compact = code.replace("-", "")
            salt = secrets.token_bytes(16)
            if await db_call(db.set_recovery(user.id, compact[:GROUP], salt, _digest(compact[GROUP:], salt))):
                return JSONResponse({"code": code}, status_code=201, headers={"Cache-Control": NO_STORE})
    except Exception as error:
        deps.log(f"[api/v1] recovery create failed: {type(error).__name__}")
        return unavailable()
    deps.log("[api/v1] recovery create failed: lookup collisions")
    return unavailable()


async def login(request: Request, code: str) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    if deps.database is None:
        return unavailable()
    db = deps.database
    compact = normalize(code) if len(code) <= 64 else None
    buckets = [(f"recovery-try:{client_of(request)}", TRIES_PER_CLIENT)]
    if compact is not None:
        buckets.append((f"recovery-code:{compact[:GROUP]}", TRIES_PER_CODE))
    if limited := await rate_limited(deps, db, buckets, RECOVERY_MESSAGES["tooMany"]):
        return limited
    if compact is None:
        return error_response(400, RECOVERY_MESSAGES["invalid"])
    try:
        stored = await db_call(db.recovery(compact[:GROUP]))
        salt, expected = (stored[1], stored[2]) if stored else (_DECOY_SALT, b"")
        matches = hmac.compare_digest(_digest(compact[GROUP:], salt), expected)
        if stored is None or not matches:
            return error_response(400, RECOVERY_MESSAGES["invalid"])
        user = await db_call(db.user_by_id(stored[0]))
        if user is None:
            return error_response(400, RECOVERY_MESSAGES["invalid"])
        await db_call(db.clear_recovery(user.id))
        response = JSONResponse(await profile_body(db, user), headers={"Cache-Control": NO_STORE})
        await start_session(request, deps, db, response, user, "recovery")
    except Exception as error:
        deps.log(f"[api/v1] recovery login failed: {type(error).__name__}")
        return unavailable()
    return response
