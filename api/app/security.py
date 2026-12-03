"""
Defesas de borda da API: cabeçalhos de segurança, origem do próprio site em métodos que escrevem, corpo pequeno
e só JSON, endereço curto e limite de taxa por cliente. O cliente é identificado por HMAC do IP (o IP não é guardado).
"""

import hashlib
import hmac
import json
import math
import os
import re
import time
from collections.abc import Mapping
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

PRODUCTION_ORIGIN = "https://garrafao-app.vercel.app"
PREVIEW_ORIGIN = re.compile(r"https://garrafao-[a-z0-9-]{1,80}-nasckdevs-projects\.vercel\.app")
LOCAL_ORIGIN = re.compile(r"http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?")
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

MAX_BODY_BYTES = 1024
BODY_LIMITS = {
    "/api/v1/me/passkeys/verify": 8192,
    "/api/v1/auth/passkey/verify": 8192,
    "/api/v1/me/groups/claim": 4096,
    "/api/v1/me/state": 49152,
}
"""Corpos maiores por natureza: credencial WebAuthn, convites do aparelho e o estado salvo na conta."""
MAX_QUERY_BYTES = 1024
REQUESTS_PER_WINDOW = 120
WINDOW_S = 60
MAX_TRACKED_CLIENTS = 8192

SECURITY_HEADERS = (
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
)
JSON_CSP = (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'")
_MANAGED = {name for name, _ in (*SECURITY_HEADERS, JSON_CSP)}

ERROR_MESSAGES = {
    403: "Origem não permitida.",
    413: "Corpo grande demais.",
    414: "Endereço longo demais.",
    415: "Envie o corpo como application/json.",
    429: "Muitas requisições. Tente de novo em instantes.",
    500: "Erro interno. Tente de novo em instantes.",
}
_SECRET = os.environ.get("RATE_LIMIT_SECRET", "").encode() or os.urandom(32)


def client_key(scope: Scope) -> str:
    """HMAC-SHA256 do IP do cliente. Na Vercel o IP vem do cabeçalho que a plataforma define; fora dela, do socket."""
    headers = _headers(scope)
    ip = ""
    if os.environ.get("VERCEL"):
        ip = headers.get("x-real-ip", "") or headers.get("x-forwarded-for", "").split(",")[0].strip()
    if not ip and scope.get("client"):
        ip = str(scope["client"][0])
    return hmac.new(_SECRET, ip.encode(), hashlib.sha256).hexdigest()[:32]


def origin_allowed(headers: Mapping[str, str]) -> bool:
    """Escrita só a partir do próprio site (produção, previews do projeto e, fora da Vercel, localhost)."""
    origin = headers.get("origin")
    if origin is not None:
        if origin == PRODUCTION_ORIGIN or PREVIEW_ORIGIN.fullmatch(origin):
            return True
        return os.environ.get("VERCEL_ENV") not in ("production", "preview") and bool(LOCAL_ORIGIN.fullmatch(origin))
    return headers.get("sec-fetch-site") == "same-origin"


def _headers(scope: Scope) -> dict[str, str]:
    return {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}


class RateLimiter:
    """Janela fixa em memória, por instância: `hit` devolve os segundos de espera quando o limite estourou."""

    def __init__(self) -> None:
        self._windows: dict[str, tuple[float, int]] = {}

    def hit(self, key: str, limit: int, window_s: float, now: float) -> int | None:
        start, count = self._windows.get(key, (now, 0))
        if now - start >= window_s:
            start, count = now, 0
        if count >= limit:
            return max(1, math.ceil(start + window_s - now))
        if len(self._windows) >= MAX_TRACKED_CLIENTS and key not in self._windows:
            self._windows.clear()
        self._windows[key] = (start, count + 1)
        return None


def _is_json(content_type: str) -> bool:
    return content_type.split(";")[0].strip().lower() == "application/json"


class EdgeGuard:
    """Middleware ASGI: HEAD como GET sem corpo, cabeçalhos de segurança, limites e checagens de escrita."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.limiter = RateLimiter()

    async def _reject(self, scope: Scope, send: Send, status: int, extra: dict[str, str] | None = None) -> None:
        body = json.dumps({"error": ERROR_MESSAGES[status]}, ensure_ascii=False).encode()
        headers = [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode()),
            (b"cache-control", b"no-store"),
            *((k.lower().encode(), v.encode()) for k, v in (extra or {}).items()),
        ]
        wrapped = self._wrap_send(send, scope["method"], head=scope["method"] == "HEAD")
        await wrapped({"type": "http.response.start", "status": status, "headers": headers})
        await wrapped({"type": "http.response.body", "body": body})

    def _wrap_send(self, send: Send, method: str, head: bool) -> Send:
        async def wrapped(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() not in _MANAGED]
                status = message["status"]
                content_type = next((v for k, v in headers if k.lower() == b"content-type"), b"")
                if status >= 400 and not any(k.lower() == b"cache-control" for k, _ in headers):
                    headers.append((b"cache-control", b"no-store"))
                if method not in SAFE_METHODS:
                    headers = [(k, v) for k, v in headers if k.lower() != b"cache-control"]
                    headers.append((b"cache-control", b"no-store"))
                headers.extend(SECURITY_HEADERS)
                if content_type.startswith(b"application/json"):
                    headers.append(JSON_CSP)
                message = {**message, "headers": headers}
            elif message["type"] == "http.response.body" and head:
                message = {**message, "body": b""}
            await send(message)

        return wrapped

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        method = scope["method"]
        if len(scope.get("query_string", b"")) > MAX_QUERY_BYTES:
            await self._reject(scope, send, 414)
            return
        key = client_key(scope)
        retry = self.limiter.hit(f"ip:{key}", REQUESTS_PER_WINDOW, WINDOW_S, time.monotonic())
        if retry is not None:
            await self._reject(scope, send, 429, {"Retry-After": str(retry)})
            return
        scope = {**scope, "state": {**scope.get("state", {}), "client_key": key}}
        if method not in SAFE_METHODS:
            body = await self._guard_write(scope, receive, send)
            if body is None:
                return
            receive = _replay(body)
        is_head = method == "HEAD"
        await self.app(
            {**scope, "method": "GET"} if is_head else scope, receive, self._wrap_send(send, method, is_head)
        )

    async def _guard_write(self, scope: Scope, receive: Receive, send: Send) -> bytes | None:
        headers = _headers(scope)
        if not origin_allowed(headers):
            await self._reject(scope, send, 403)
            return None
        limit = BODY_LIMITS.get(scope.get("path", ""), MAX_BODY_BYTES)
        declared = headers.get("content-length")
        if declared is not None and (not declared.strip().isdigit() or int(declared) > limit):
            await self._reject(scope, send, 413)
            return None
        body = bytearray()
        while True:
            message = await receive()
            body.extend(message.get("body", b""))
            if len(body) > limit:
                await self._reject(scope, send, 413)
                return None
            if not message.get("more_body", False):
                break
        if body and not _is_json(headers.get("content-type", "")):
            await self._reject(scope, send, 415)
            return None
        return bytes(body)


def _replay(body: bytes) -> Receive:
    sent = False

    async def receive() -> dict[str, Any]:
        nonlocal sent
        if sent:
            return {"type": "http.disconnect"}
        sent = True
        return {"type": "http.request", "body": body, "more_body": False}

    return receive
