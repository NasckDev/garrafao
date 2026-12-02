"""Leitura defensiva do JSON da fonte (porta de server/json.ts): nada é confiável, tudo pode faltar ou mudar de tipo."""

import math
import re
from typing import Any
from urllib.parse import quote, urlsplit

from app.jscompat import js_number, js_trim, number_string, parse_float

JsonObject = dict[str, Any]
_HEX = re.compile(r"[0-9a-f]{6}")
_DEFAULT_PORTS = {"http": 80, "https": 443}
_URL_SAFE = "/%:@!$&'()*+,;=-._~"


def obj(value: Any) -> JsonObject:
    return value if isinstance(value, dict) else {}


def arr(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def first_defined(*values: Any) -> Any:
    """`a ?? b ?? c`: primeiro valor que não é `None`."""
    return next((value for value in values if value is not None), None)


def text(value: Any) -> str | None:
    if isinstance(value, str):
        trimmed = js_trim(value)
        return trimmed or None
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
        return number_string(value)
    return None


def num(value: Any) -> int | float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return js_number(value) if math.isfinite(value) else None
    if isinstance(value, str) and js_trim(value) != "":
        parsed = parse_float(value.replace(",", ".", 1))
        return None if parsed is None else js_number(parsed)
    return None


def at(value: Any, *keys: str | int) -> Any:
    """Caminho seguro: `at(raw, "a", 0, "b")` equivale a `raw?.a?.[0]?.b` sem confiar nos tipos."""
    current = value
    for key in keys:
        if isinstance(key, int):
            items = arr(current)
            current = items[key] if 0 <= key < len(items) else None
        else:
            current = obj(current).get(key)
        if current is None:
            return None
    return current


def http_url(value: Any) -> str | None:
    """Só aceita links http(s), sempre devolvidos como https: evita `javascript:` e afins vindos da fonte."""
    raw = text(value)
    if not raw:
        return None
    try:
        parts = urlsplit(raw)
        port = parts.port
    except ValueError:
        return None
    scheme = parts.scheme.lower()
    if scheme not in _DEFAULT_PORTS or not parts.hostname:
        return None
    host = parts.hostname.lower()
    if ":" in host:
        host = f"[{host}]"
    if port is not None and port != _DEFAULT_PORTS[scheme]:
        host = f"{host}:{port}"
    userinfo = parts.netloc.rpartition("@")[0]
    netloc = f"{userinfo}@{host}" if userinfo else host
    path = quote(parts.path or "/", safe=_URL_SAFE)
    query = f"?{quote(parts.query, safe=_URL_SAFE + '?')}" if parts.query else ""
    fragment = f"#{parts.fragment}" if parts.fragment else ""
    return f"https://{netloc}{path}{query}{fragment}"


def hex_color(value: Any) -> str | None:
    """Cor em hex de 6 dígitos, sem `#`, em minúsculas."""
    raw = text(value)
    if not raw:
        return None
    clean = raw.removeprefix("#").lower()
    return clean if _HEX.fullmatch(clean) else None
