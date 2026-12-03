"""
Passkeys (WebAuthn, py_webauthn). O RP ID é o host da origem da requisição, aceito só para o site, os previews
do projeto e, fora da Vercel, localhost. O desafio é de uso único, vale 5 min e fica preso a um cookie curto.
"""

import base64
import json
import os
from datetime import timedelta
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import Request
from fastapi.responses import JSONResponse
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.accounts.nicknames import display
from app.accounts.service import db_call, profile_body, session_or_error, unavailable
from app.accounts.sessions import clear_cookie, new_secret, secret_hash, set_cookie, start_session
from app.limits import Limit, client_of, rate_limited
from app.security import LOCAL_ORIGIN, PREVIEW_ORIGIN, PRODUCTION_ORIGIN
from app.service import NO_STORE, Deps, error_response, reject_extra_query
from app.store import Database

FLOW_COOKIE = "gpk"
FLOW_TTL = timedelta(minutes=5)
RP_NAME = "Garrafão"
LOGINS_PER_CLIENT: Limit = (30, 3600)
PASSKEY_MESSAGES = {
    "origin": "Passkey indisponível nesta origem.",
    "expired": "O pedido de passkey expirou. Tente de novo.",
    "invalid": "Não foi possível confirmar a passkey.",
    "unknown": "Passkey não reconhecida.",
    "duplicate": "Essa passkey já está cadastrada.",
}


def relying_party(request: Request) -> tuple[str, str] | None:
    """(RP ID, origem esperada) a partir do `Origin` já validado na borda."""
    origin = request.headers.get("origin", "")
    on_vercel = os.environ.get("VERCEL_ENV") in ("production", "preview")
    if origin == PRODUCTION_ORIGIN or PREVIEW_ORIGIN.fullmatch(origin):
        return urlsplit(origin).hostname or "", origin
    if not on_vercel and LOCAL_ORIGIN.fullmatch(origin):
        return urlsplit(origin).hostname or "", origin
    return None


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


async def _begin(
    deps: Deps, db: Database, kind: str, user_id: UUID | None, rp: tuple[str, str], options: Any
) -> JSONResponse:
    handle, handle_hash = new_secret()
    payload = {"challenge": _b64(options.challenge), "rpId": rp[0], "origin": rp[1]}
    await db_call(db.save_flow(handle_hash, kind, user_id, payload, deps.now() + FLOW_TTL))
    response = JSONResponse(json.loads(options_to_json(options)), headers={"Cache-Control": NO_STORE})
    set_cookie(response, FLOW_COOKIE, handle, int(FLOW_TTL.total_seconds()))
    return response


async def _finish(request: Request, deps: Deps, db: Database, kind: str) -> tuple[UUID | None, dict[str, Any]] | None:
    handle_hash = secret_hash(request.cookies.get(FLOW_COOKIE))
    if handle_hash is None:
        return None
    return await db_call(db.take_flow(handle_hash, kind, deps.now()))


async def register_options(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    rp = relying_party(request)
    if rp is None:
        return error_response(400, PASSKEY_MESSAGES["origin"])
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    try:
        existing = await db_call(db.passkey_ids(user.id))
        name = display(user.nickname, user.tag)
        options = generate_registration_options(
            rp_id=rp[0],
            rp_name=RP_NAME,
            user_id=user.id.bytes,
            user_name=name,
            user_display_name=name,
            exclude_credentials=[PublicKeyCredentialDescriptor(id=cid) for cid in existing],
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.REQUIRED, user_verification=UserVerificationRequirement.PREFERRED
            ),
        )
        return await _begin(deps, db, "passkey-register", user.id, rp, options)
    except Exception as error:
        deps.log(f"[api/v1] passkey register options failed: {type(error).__name__}")
        return unavailable()


async def register_verify(request: Request, credential: dict[str, Any]) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    rp = relying_party(request)
    if rp is None:
        return error_response(400, PASSKEY_MESSAGES["origin"])
    found = await session_or_error(request, deps)
    if isinstance(found, JSONResponse):
        return found
    db, user = found
    try:
        flow = await _finish(request, deps, db, "passkey-register")
    except Exception as error:
        deps.log(f"[api/v1] passkey register failed: {type(error).__name__}")
        return unavailable()
    if flow is None or flow[0] != user.id or flow[1]["rpId"] != rp[0]:
        return error_response(400, PASSKEY_MESSAGES["expired"])
    try:
        verified = verify_registration_response(
            credential=credential,
            expected_challenge=_unb64(flow[1]["challenge"]),
            expected_rp_id=flow[1]["rpId"],
            expected_origin=flow[1]["origin"],
        )
    except Exception as error:
        deps.log(f"[api/v1] passkey register rejected: {type(error).__name__}")
        return error_response(400, PASSKEY_MESSAGES["invalid"])
    try:
        added = await db_call(
            db.add_passkey(
                verified.credential_id, user.id, verified.credential_public_key, verified.sign_count, flow[1]["rpId"]
            )
        )
        if not added:
            return error_response(409, PASSKEY_MESSAGES["duplicate"])
        response = JSONResponse(await profile_body(db, user), headers={"Cache-Control": NO_STORE})
    except Exception as error:
        deps.log(f"[api/v1] passkey register failed: {type(error).__name__}")
        return unavailable()
    clear_cookie(response, FLOW_COOKIE)
    return response


async def login_options(request: Request) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    rp = relying_party(request)
    if rp is None:
        return error_response(400, PASSKEY_MESSAGES["origin"])
    if deps.database is None:
        return unavailable()
    if limited := await rate_limited(deps, deps.database, [(f"passkey-login:{client_of(request)}", LOGINS_PER_CLIENT)]):
        return limited
    try:
        options = generate_authentication_options(rp_id=rp[0], user_verification=UserVerificationRequirement.PREFERRED)
        return await _begin(deps, deps.database, "passkey-login", None, rp, options)
    except Exception as error:
        deps.log(f"[api/v1] passkey login options failed: {type(error).__name__}")
        return unavailable()


async def login_verify(request: Request, credential: dict[str, Any]) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    rp = relying_party(request)
    if rp is None:
        return error_response(400, PASSKEY_MESSAGES["origin"])
    if deps.database is None:
        return unavailable()
    db = deps.database
    try:
        flow = await _finish(request, deps, db, "passkey-login")
    except Exception as error:
        deps.log(f"[api/v1] passkey login failed: {type(error).__name__}")
        return unavailable()
    if flow is None or flow[1]["rpId"] != rp[0]:
        return error_response(400, PASSKEY_MESSAGES["expired"])
    raw_id = credential.get("rawId") or credential.get("id")
    try:
        credential_id = _unb64(raw_id) if isinstance(raw_id, str) and len(raw_id) <= 1400 else b""
    except ValueError:
        credential_id = b""
    stored = await db_call(db.passkey(credential_id)) if credential_id else None
    if stored is None or stored.rp_id != flow[1]["rpId"]:
        return error_response(400, PASSKEY_MESSAGES["unknown"])
    try:
        verified = verify_authentication_response(
            credential=credential,
            expected_challenge=_unb64(flow[1]["challenge"]),
            expected_rp_id=flow[1]["rpId"],
            expected_origin=flow[1]["origin"],
            credential_public_key=stored.public_key,
            credential_current_sign_count=stored.sign_count,
        )
    except Exception as error:
        deps.log(f"[api/v1] passkey login rejected: {type(error).__name__}")
        return error_response(400, PASSKEY_MESSAGES["invalid"])
    try:
        await db_call(db.touch_passkey(credential_id, verified.new_sign_count, deps.now()))
        user = await db_call(db.user_by_id(stored.user_id))
        if user is None:
            return error_response(400, PASSKEY_MESSAGES["unknown"])
        response = JSONResponse(await profile_body(db, user), headers={"Cache-Control": NO_STORE})
        await start_session(request, deps, db, response, user, "passkey")
    except Exception as error:
        deps.log(f"[api/v1] passkey login failed: {type(error).__name__}")
        return unavailable()
    clear_cookie(response, FLOW_COOKIE)
    return response
