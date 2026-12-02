"""Cliente da ESPN (porta de server/fetch-json.ts): só hosts conhecidos, prazo total e limite de tamanho."""

import asyncio
import json
from typing import Any, Literal
from urllib.parse import urlsplit

import httpx

from app.espn.origin import ORIGIN_HOSTS

ORIGIN_TIMEOUT_S = 6.0
"""Prazo total de cada chamada (conexão, resposta e corpo)."""
SLOW_EXTRA_S = 2.0
"""Folga dada às respostas grandes (placar do mês, líderes)."""
MAX_BYTES = 4 * 1024 * 1024
"""Resposta acima disso é recusada (o maior JSON usado, o placar do mês, fica perto de 1,4 MB)."""

Reason = Literal["timeout", "status", "network", "payload", "host"]


class OriginError(Exception):
    """Falha de origem: vira 502 no handler, sem repassar detalhe ao cliente."""

    def __init__(self, reason: Reason, status: int | None = None) -> None:
        super().__init__(f"origin {reason}{f' {status}' if status else ''}")
        self.reason = reason
        self.status = status

    @property
    def detail(self) -> str:
        return f"{self.reason}{f' {self.status}' if self.status else ''}"


def _reject_constant(_: str) -> Any:
    raise ValueError("constante não JSON")


def _declared_too_big(value: str | None) -> bool:
    try:
        declared = float(value.strip()) if value and value.strip() else 0.0
    except ValueError:
        return False
    return declared > MAX_BYTES


async def _ensure_origin_host(request: httpx.Request) -> None:
    if request.url.host not in ORIGIN_HOSTS:
        raise OriginError("host")


def create_client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    """Redirecionamentos são seguidos como no `fetch`, mas cada salto passa de novo pela lista de hosts."""
    return httpx.AsyncClient(
        transport=transport,
        timeout=None,
        follow_redirects=True,
        headers={"Accept": "application/json"},
        event_hooks={"request": [_ensure_origin_host]},
    )


async def fetch_json(client: httpx.AsyncClient, url: str, extra_s: float = 0.0) -> Any:
    if urlsplit(url).hostname not in ORIGIN_HOSTS:
        raise OriginError("host")
    body = bytearray()
    try:
        async with asyncio.timeout(ORIGIN_TIMEOUT_S + extra_s):
            async with client.stream("GET", url) as response:
                if not response.is_success:
                    raise OriginError("status", response.status_code)
                if _declared_too_big(response.headers.get("content-length")):
                    raise OriginError("payload")
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_BYTES:
                        raise OriginError("payload")
    except TimeoutError:
        raise OriginError("timeout") from None
    except httpx.TimeoutException:
        raise OriginError("timeout") from None
    except httpx.HTTPError:
        raise OriginError("network") from None
    try:
        return json.loads(body, parse_constant=_reject_constant)
    except ValueError:
        raise OriginError("payload") from None
