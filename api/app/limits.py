"""Limite de taxa das escritas: em memória (por instância) e no Postgres (entre instâncias). Estourou, 429."""

import asyncio
import math
from datetime import UTC, datetime

from fastapi import Request
from fastapi.responses import JSONResponse

from app.service import NO_STORE, Deps, error_response
from app.store import DB_TIMEOUT_S, RateStore

Limit = tuple[int, int]
"""(quantidade, janela em segundos)."""
TOO_MANY = "Muitas tentativas seguidas. Tente de novo em instantes."


def client_of(request: Request) -> str:
    """HMAC do IP calculado na borda (app.security); o IP em si nunca chega aqui."""
    return getattr(request.state, "client_key", "unknown")


def too_many(retry_after: int, message: str = TOO_MANY) -> JSONResponse:
    return error_response(429, message, NO_STORE, {"Retry-After": str(max(1, retry_after))})


async def _shared_count(deps: Deps, db: RateStore, bucket: str, window_s: int, now: datetime) -> tuple[int, int] | None:
    """Contagem do balde na janela, compartilhada entre instâncias. Falha de banco não bloqueia (fica a memória)."""
    epoch = now.timestamp()
    start = math.floor(epoch / window_s) * window_s
    try:
        async with asyncio.timeout(DB_TIMEOUT_S):
            hits = await db.rate_hit(bucket, datetime.fromtimestamp(start, UTC))
    except Exception as error:
        deps.log(f"[api/v1] rate limit store failed: {type(error).__name__}")
        return None
    return hits, math.ceil(start + window_s - epoch)


async def rate_limited(
    deps: Deps, db: RateStore, buckets: list[tuple[str, Limit]], message: str = TOO_MANY
) -> JSONResponse | None:
    now = deps.now()
    for bucket, (limit, window_s) in buckets:
        retry = deps.limiter.hit(bucket, limit, window_s, now.timestamp())
        if retry is not None:
            return too_many(retry, message)
    for bucket, (limit, window_s) in buckets:
        shared = await _shared_count(deps, db, bucket, window_s, now)
        if shared is not None and shared[0] > limit:
            return too_many(shared[1], message)
    return None
