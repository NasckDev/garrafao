"""
Entrar com Google: OAuth 2.0 Authorization Code + PKCE (S256) + `state` + `nonce`, escopos `openid profile`
(sem e-mail). O id_token é validado aqui (RS256 pela JWKS do Google, `iss`, `aud`, `exp`, `iat`, `nonce`); da
conta ficam o `sub` e, só para a própria pessoa, o nome (texto limpo) e a foto (URL do googleusercontent).
Se o `sub` já é de outra conta, a sessão passa para ela (não há mescla automática com a conta anônima atual).
"""

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import unicodedata
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlencode, urlsplit

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from fastapi import Request
from fastapi.responses import RedirectResponse

from app.accounts.service import create_account, db_call
from app.accounts.sessions import clear_cookie, current_user, new_secret, secret_hash, set_cookie, start_session
from app.limits import Limit, client_of
from app.security import LOCAL_ORIGIN, PREVIEW_ORIGIN, PRODUCTION_ORIGIN
from app.service import NO_STORE, Deps

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
SCOPE = "openid profile"
NAME_MAX = 80
PICTURE_MAX = 500
PICTURE_SUFFIX = ".googleusercontent.com"
GOOGLE_HOSTS = frozenset({"accounts.google.com", "oauth2.googleapis.com", "www.googleapis.com"})
ISSUERS = frozenset({"https://accounts.google.com", "accounts.google.com"})
CALLBACK_PATH = "/api/v1/auth/google/callback"
FLOW_COOKIE = "goa"
FLOW_COOKIE_PATH = "/api/v1/auth/google"
FLOW_TTL = timedelta(minutes=10)
CLOCK_SKEW_S = 60
JWKS_TTL_S = 3600
HTTP_TIMEOUT_S = 6.0
DEFAULT_RETURN = "/perfil"
STARTS_PER_CLIENT: Limit = (20, 3600)
_RETURN = re.compile(r"/[A-Za-z0-9/_-]{0,60}")
_PARAM = re.compile(r"[A-Za-z0-9/_.~%+-]{1,2048}")


class GoogleHostRefused(Exception):
    pass


class InvalidIdToken(Exception):
    pass


def configured() -> tuple[str, str] | None:
    client_id, secret = (
        os.environ.get("GOOGLE_CLIENT_ID", "").strip(),
        os.environ.get("GOOGLE_CLIENT_SECRET", "").strip(),
    )
    return (client_id, secret) if client_id and secret else None


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def site_origin(request: Request) -> str | None:
    """Origem do site pelo host da requisição, aceita só para produção, previews e (fora da Vercel) localhost."""
    on_vercel = bool(os.environ.get("VERCEL"))
    host = (request.headers.get("x-forwarded-host") if on_vercel else None) or request.headers.get("host", "")
    host = host.split(",")[0].strip().lower()
    secure = f"https://{host}"
    if secure == PRODUCTION_ORIGIN or PREVIEW_ORIGIN.fullmatch(secure):
        return secure
    local = f"http://{host}"
    if os.environ.get("VERCEL_ENV") not in ("production", "preview") and LOCAL_ORIGIN.fullmatch(local):
        return local
    return None


def clean_name(value: Any) -> str | None:
    """Nome como texto: sem caracteres de controle ou invisíveis, espaços colapsados, até 80 caracteres."""
    if not isinstance(value, str):
        return None
    visible = "".join(" " if ch.isspace() else ch for ch in unicodedata.normalize("NFC", value) if _printable(ch))
    name = " ".join(visible.split())[:NAME_MAX].strip()
    return name or None


def _printable(ch: str) -> bool:
    return ch.isspace() or unicodedata.category(ch) not in ("Cc", "Cf", "Co", "Cs", "Cn", "Zl", "Zp")


def clean_picture(value: Any) -> str | None:
    """Só `https://<sub>.googleusercontent.com/...`, até 500 caracteres; qualquer outra coisa vira `None`."""
    if (
        not isinstance(value, str)
        or len(value) > PICTURE_MAX
        or any(not ch.isprintable() or ch.isspace() for ch in value)
    ):
        return None
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        return None
    host = parts.hostname or ""
    label = host.removesuffix(PICTURE_SUFFIX)
    valid_host = (
        host.endswith(PICTURE_SUFFIX)
        and label != host
        and all(piece and piece.replace("-", "").isalnum() for piece in label.split("."))
    )
    if parts.scheme != "https" or parts.username or parts.password or port not in (None, 443) or not valid_host:
        return None
    return value


def _redirect(location: str) -> RedirectResponse:
    return RedirectResponse(location, status_code=302, headers={"Cache-Control": NO_STORE})


def _fail(reason: str = "google-falhou") -> RedirectResponse:
    response = _redirect(f"{DEFAULT_RETURN}?erro={reason}")
    clear_cookie(response, FLOW_COOKIE, FLOW_COOKIE_PATH)
    return response


async def _ensure_google_host(request: httpx.Request) -> None:
    if request.url.scheme != "https" or request.url.host not in GOOGLE_HOSTS:
        raise GoogleHostRefused()


def create_google_client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=transport,
        timeout=HTTP_TIMEOUT_S,
        follow_redirects=False,
        event_hooks={"request": [_ensure_google_host]},
    )


async def start(request: Request) -> RedirectResponse:
    deps: Deps = request.app.state.deps.get()
    credentials = configured()
    origin = site_origin(request)
    if credentials is None or origin is None or deps.database is None:
        return _redirect(f"{DEFAULT_RETURN}?erro=google-indisponivel")
    if set(request.query_params) - {"return"}:
        return _fail()
    wanted = request.query_params.get("return", DEFAULT_RETURN)
    target = wanted if _RETURN.fullmatch(wanted) and not wanted.startswith("//") else DEFAULT_RETURN
    limit, window_s = STARTS_PER_CLIENT
    retry = deps.limiter.hit(f"google:{client_of(request)}", limit, window_s, deps.now().timestamp())
    if retry is not None:
        return _fail("google-tente-depois")
    state, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    redirect_uri = origin + CALLBACK_PATH
    handle, handle_hash = new_secret()
    payload = {"state": state, "nonce": nonce, "verifier": verifier, "redirectUri": redirect_uri, "return": target}
    try:
        await db_call(deps.database.save_flow(handle_hash, "google", None, payload, deps.now() + FLOW_TTL))
    except Exception as error:
        deps.log(f"[api/v1] google start failed: {type(error).__name__}")
        return _redirect(f"{DEFAULT_RETURN}?erro=google-indisponivel")
    query = {
        "client_id": credentials[0],
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": SCOPE,
        "state": state,
        "nonce": nonce,
        "code_challenge": _b64(hashlib.sha256(verifier.encode()).digest()),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    response = _redirect(f"{AUTH_URL}?{urlencode(query)}")
    set_cookie(response, FLOW_COOKIE, handle, int(FLOW_TTL.total_seconds()), FLOW_COOKIE_PATH)
    return response


async def _jwks(deps: Deps, client: httpx.AsyncClient) -> dict[str, Any]:
    cached = deps.memo.get("google-jwks")
    if cached is not None and time.monotonic() - cached[0] < JWKS_TTL_S:
        return cached[1]
    response = await client.get(JWKS_URL)
    response.raise_for_status()
    keys = {key["kid"]: key for key in response.json().get("keys", []) if key.get("kty") == "RSA" and "kid" in key}
    deps.memo["google-jwks"] = (time.monotonic(), keys)
    return keys


def verify_id_token(token: str, keys: dict[str, Any], client_id: str, nonce: str, now: datetime) -> dict[str, Any]:
    """Devolve as claims de um id_token válido (com `sub` conferido); qualquer falha levanta InvalidIdToken."""
    try:
        header_b64, payload_b64, signature_b64 = token.split(".")
        header = json.loads(_unb64(header_b64))
        claims = json.loads(_unb64(payload_b64))
        signature = _unb64(signature_b64)
    except (ValueError, TypeError) as error:
        raise InvalidIdToken("formato") from error
    if header.get("alg") != "RS256" or header.get("kid") not in keys:
        raise InvalidIdToken("chave")
    key = keys[header["kid"]]
    public = rsa.RSAPublicNumbers(int.from_bytes(_unb64(key["e"]), "big"), int.from_bytes(_unb64(key["n"]), "big"))
    try:
        public.public_key().verify(
            signature, f"{header_b64}.{payload_b64}".encode(), padding.PKCS1v15(), hashes.SHA256()
        )
    except InvalidSignature as error:
        raise InvalidIdToken("assinatura") from error
    epoch = now.timestamp()
    sub = claims.get("sub")
    checks = (
        claims.get("iss") in ISSUERS,
        claims.get("aud") == client_id,
        isinstance(claims.get("exp"), int | float) and claims["exp"] > epoch - CLOCK_SKEW_S,
        isinstance(claims.get("iat"), int | float) and claims["iat"] < epoch + CLOCK_SKEW_S,
        isinstance(claims.get("nonce"), str) and hmac.compare_digest(claims["nonce"], nonce),
        isinstance(sub, str) and 0 < len(sub) <= 255,
    )
    if not all(checks):
        raise InvalidIdToken("claims")
    return claims


async def _exchange(deps: Deps, credentials: tuple[str, str], code: str, flow: dict[str, Any]) -> dict[str, Any]:
    async with create_google_client(deps.google_transport) as client:
        response = await client.post(
            TOKEN_URL,
            data={
                "code": code,
                "client_id": credentials[0],
                "client_secret": credentials[1],
                "redirect_uri": flow["redirectUri"],
                "grant_type": "authorization_code",
                "code_verifier": flow["verifier"],
            },
        )
        response.raise_for_status()
        id_token = response.json().get("id_token")
        if not isinstance(id_token, str):
            raise InvalidIdToken("sem id_token")
        keys = await _jwks(deps, client)
    return verify_id_token(id_token, keys, credentials[0], flow["nonce"], deps.now())


async def callback(request: Request) -> RedirectResponse:
    deps: Deps = request.app.state.deps.get()
    credentials = configured()
    if credentials is None or deps.database is None:
        return _redirect(f"{DEFAULT_RETURN}?erro=google-indisponivel")
    db = deps.database
    params = request.query_params
    if "error" in params:
        return _fail("google-cancelado")
    code, state = params.get("code", ""), params.get("state", "")
    handle_hash = secret_hash(request.cookies.get(FLOW_COOKIE))
    if not _PARAM.fullmatch(code) or not _PARAM.fullmatch(state) or handle_hash is None:
        return _fail()
    try:
        taken = await db_call(db.take_flow(handle_hash, "google", deps.now()))
        if taken is None or not hmac.compare_digest(state, taken[1]["state"]):
            return _fail()
        flow = taken[1]
        claims = await _exchange(deps, credentials, code, flow)
        sub = claims["sub"]
        current = await current_user(request, deps)
        owner = await db_call(db.user_by_google(sub))
        if owner is not None:
            user = await db_call(db.user_by_id(owner))
        elif current is not None:
            if not await db_call(db.link_google(current.id, sub)):
                return _fail("google-outra-conta")
            user = current
        else:
            user = await create_account(db)
            if user is None or not await db_call(db.link_google(user.id, sub)):
                return _fail()
        if user is None:
            return _fail()
        await db_call(
            db.set_google_profile(user.id, clean_name(claims.get("name")), clean_picture(claims.get("picture")))
        )
        response = _redirect(f"{flow['return']}?google=ok")
        if current is None or current.id != user.id:
            await start_session(request, deps, db, response, user, "google")
    except (InvalidIdToken, GoogleHostRefused, httpx.HTTPError, KeyError, ValueError) as error:
        deps.log(f"[api/v1] google callback rejected: {type(error).__name__}")
        return _fail()
    except Exception as error:
        deps.log(f"[api/v1] google callback failed: {type(error).__name__}")
        return _fail()
    clear_cookie(response, FLOW_COOKIE, FLOW_COOKIE_PATH)
    return response
