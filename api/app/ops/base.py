import asyncio
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx

from app.espn.client import OriginError
from app.jscompat import parse_date
from app.normalize.season import month_stamp
from app.validate import Query

MINUTE = 60
HOUR = 60 * MINUTE
DAY = 24 * HOUR
LEAGUE_TZ = ZoneInfo("America/New_York")


@dataclass(frozen=True)
class CachePolicy:
    """Tempo de cache na CDN (s-maxage) e janela em que a CDN serve o antigo enquanto revalida."""

    s_max_age: int
    swr: int

    def header(self) -> str:
        return f"public, max-age=0, s-maxage={self.s_max_age}, stale-while-revalidate={self.swr}"


class CACHE:
    live = CachePolicy(15, 30)
    today = CachePolicy(MINUTE, 2 * MINUTE)
    past_day = CachePolicy(HOUR, DAY)
    pregame = CachePolicy(5 * MINUTE, 10 * MINUTE)
    standings = CachePolicy(5 * MINUTE, 15 * MINUTE)
    news = CachePolicy(10 * MINUTE, 30 * MINUTE)
    stats = CachePolicy(15 * MINUTE, HOUR)
    profile = CachePolicy(HOUR, DAY)
    static = CachePolicy(DAY, 7 * DAY)
    events = CachePolicy(6 * HOUR, DAY)
    partial = CachePolicy(5 * MINUTE, 10 * MINUTE)


@dataclass(frozen=True)
class OpContext:
    client: httpx.AsyncClient
    now: datetime


@dataclass(frozen=True)
class OpResult:
    body: Any
    cache: CachePolicy


@dataclass(frozen=True)
class Operation:
    params: tuple[str, ...]
    run: Callable[[Query, OpContext], Awaitable[OpResult]]


class UnexpectedPayload(OriginError):
    """Resposta da origem sem o formato esperado: tratada como falha de origem (502)."""

    def __init__(self) -> None:
        super().__init__("payload")


def expect[T](value: T | None) -> T:
    if value is None:
        raise UnexpectedPayload()
    return value


async def or_none[T](task: Awaitable[T]) -> T | None:
    """`promise.catch(() => null)`: parte opcional que não derruba a operação."""
    try:
        return await task
    except Exception:
        return None


def league_day(now: datetime) -> str:
    """Dia (YYYYMMDD) em Nova York: é o "dia da rodada" que a ESPN usa no parâmetro `dates`."""
    return now.astimezone(LEAGUE_TZ).strftime("%Y%m%d")


def current_season(now: datetime) -> int:
    """Temporada corrente pelo ano em que termina: a partir de setembro, já vale a seguinte (2026-09 -> 2027)."""
    day = league_day(now)
    year = int(day[:4])
    return year + 1 if int(day[4:6]) >= 9 else year


def finals_months(playoffs_end: str) -> list[str]:
    """Meses (YYYYMM) do fim dos playoffs e o anterior: a final costuma atravessar a virada de mês."""
    end = parse_date(playoffs_end)
    if end is None:
        return []
    previous = (
        datetime(end.year - 1, 12, 1, tzinfo=UTC)
        if end.month == 1
        else datetime(end.year, end.month - 1, 1, tzinfo=UTC)
    )
    return [month_stamp(previous), month_stamp(end)]


async def settle_limited[T](items: Sequence[str], limit: int, task: Callable[[str], Awaitable[T]]) -> list[T | None]:
    """Executa tarefas com limite de concorrência; a que falha vira `None`, na mesma posição."""
    semaphore = asyncio.Semaphore(limit)

    async def guarded(item: str) -> T | None:
        async with semaphore:
            try:
                return await task(item)
            except Exception:
                return None

    return list(await asyncio.gather(*(guarded(item) for item in items)))
