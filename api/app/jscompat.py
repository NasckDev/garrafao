"""Comportamentos do JavaScript que o v1 usa e que o Python faz diferente (números, espaços, datas, ordenação)."""

import math
import re
import unicodedata
from datetime import UTC, datetime

_JS_SPACES = "".join(chr(c) for c in range(0x2000, 0x200B)) + "\t\n\v\f\r       　﻿"
_WHITESPACE_RUN = re.compile(f"[{re.escape(_JS_SPACES)}]+")
_FLOAT_PREFIX = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
MAX_SAFE_INTEGER = 2**53 - 1


def js_trim(value: str) -> str:
    return value.strip(_JS_SPACES)


def collapse_whitespace(value: str) -> str:
    return _WHITESPACE_RUN.sub(" ", value)


def js_number(value: float) -> int | float:
    """Número como o JSON do JS escreve: inteiro sem `.0`."""
    if isinstance(value, float) and value.is_integer() and abs(value) <= MAX_SAFE_INTEGER:
        return int(value)
    return value


def parse_float(value: str) -> float | None:
    """`Number.parseFloat`: lê o prefixo numérico e ignora o resto ("195 lbs" -> 195)."""
    match = _FLOAT_PREFIX.match(value.lstrip(_JS_SPACES))
    if not match:
        return None
    parsed = float(match.group(0))
    return parsed if math.isfinite(parsed) else None


def number_string(value: int | float) -> str:
    """`String(n)` para números finitos."""
    normalized = js_number(value)
    return str(normalized) if isinstance(normalized, int) else repr(normalized)


def utf16_length(value: str) -> int:
    """`string.length` do JS conta unidades UTF-16."""
    return len(value.encode("utf-16-le")) // 2


def iso_utc(moment: datetime) -> str:
    """`Date.prototype.toISOString`: UTC com milissegundos e `Z`."""
    return moment.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_date(value: str) -> datetime | None:
    """`new Date(texto)` para os formatos ISO da ESPN; data inválida vira `None` (o `NaN` do JS)."""
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed.astimezone(UTC)


def locale_key(value: str) -> tuple[str, str]:
    """Aproxima `localeCompare`: compara sem acento e sem caixa; empata pelo texto original."""
    base = "".join(ch for ch in unicodedata.normalize("NFD", value) if not unicodedata.combining(ch))
    return base.casefold(), value
