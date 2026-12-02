"""
Execução de uma operação (porta de server/handler.ts): parâmetros validados, URL de origem montada no servidor,
normalização, cache por tipo de dado e, quando a ESPN falha, o último dado bom.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import Request
from fastapi.responses import JSONResponse

from app.espn.client import OriginError
from app.jscompat import iso_utc
from app.ops import OPERATIONS, OpContext
from app.security import RateLimiter
from app.store import Database, LastGood
from app.validate import ParamError, Query

MESSAGES = {
    "method": "Método não permitido",
    "unknownParam": "Parâmetro não aceito nesta operação",
    "notFound": "Não encontrado",
    "origin": "A fonte de dados não respondeu. Tente de novo em instantes.",
}
NO_STORE = "no-store"
NOT_FOUND_CACHE = "public, max-age=0, s-maxage=60"
STALE_CACHE = "public, max-age=0, s-maxage=60"
STALE_HEADER = "X-Garrafao-Stale"
LAST_GOOD_OPS = frozenset(OPERATIONS) - {"search"}
"""Busca fica de fora: o texto livre geraria uma linha por consulta digitada."""


@dataclass(frozen=True)
class Deps:
    client: httpx.AsyncClient
    now: Callable[[], datetime]
    log: Callable[[str], None]
    last_good: LastGood
    database: Database | None
    limiter: RateLimiter
    push_transport: httpx.AsyncBaseTransport | None = None
    google_transport: httpx.AsyncBaseTransport | None = None
    memo: dict[str, Any] = field(default_factory=dict)


class DepsHolder:
    """Cria as dependências na primeira requisição: não depende de o runtime executar o lifespan do ASGI."""

    def __init__(self, factory: Callable[[], Deps]) -> None:
        self._factory = factory
        self._deps: Deps | None = None

    def get(self) -> Deps:
        if self._deps is None:
            self._deps = self._factory()
        return self._deps

    async def close(self) -> None:
        if self._deps is not None:
            await self._deps.client.aclose()
            self._deps = None


def error_response(
    status: int, message: str, cache: str = NO_STORE, headers: dict[str, str] | None = None
) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status, headers={"Cache-Control": cache, **(headers or {})})


def _first_values(request: Request) -> Query:
    """Primeira ocorrência de cada parâmetro; repetições são ignoradas."""
    query: Query = {}
    for key, value in request.query_params.multi_items():
        query.setdefault(key, value)
    return query


def reject_extra_query(request: Request, allowed: tuple[str, ...] | set[str]) -> JSONResponse | None:
    """Parâmetro extra é recusado: além de não ter uso, criaria variações inúteis da chave de cache na CDN."""
    if any(key not in allowed for key in request.query_params):
        return error_response(400, MESSAGES["unknownParam"])
    return None


def _cache_key(query: Query) -> str:
    return urlencode(sorted(query.items()))


async def run_operation(request: Request, op_name: str, path: Query | None = None) -> JSONResponse:
    deps: Deps = request.app.state.deps.get()
    operation = OPERATIONS[op_name]
    path = path or {}
    if rejected := reject_extra_query(request, set(operation.params) - set(path)):
        return rejected
    query = {**_first_values(request), **path}
    now = deps.now()

    try:
        result = await operation.run(query, OpContext(deps.client, now))
    except ParamError as error:
        return error_response(400, error.message)
    except Exception as error:
        if isinstance(error, OriginError) and error.status == 404:
            return error_response(404, MESSAGES["notFound"], NOT_FOUND_CACHE)
        detail = error.detail if isinstance(error, OriginError) else f"unexpected {type(error).__name__}"
        deps.log(f"[api/v1] op={op_name} origin failure: {detail}")
        return await _stale_or_failure(deps, op_name, query)

    if op_name in LAST_GOOD_OPS:
        await deps.last_good.remember(op_name, _cache_key(query), result.body, now)
    return JSONResponse(result.body, headers={"Cache-Control": result.cache.header()})


async def _stale_or_failure(deps: Deps, op_name: str, query: Query) -> JSONResponse:
    saved = await deps.last_good.recall(op_name, _cache_key(query)) if op_name in LAST_GOOD_OPS else None
    if saved is None:
        return error_response(502, MESSAGES["origin"])
    body, saved_at = saved
    deps.log(f"[api/v1] op={op_name} serving last good from {iso_utc(saved_at)}")
    return JSONResponse(body, headers={"Cache-Control": STALE_CACHE, STALE_HEADER: iso_utc(saved_at)})
