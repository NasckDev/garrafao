"""Validação de cada parâmetro aceito (porta de server/validate.ts): o que não passa vira 400 antes da origem."""

import re
import unicodedata
from datetime import UTC, date, datetime, timedelta

from app.jscompat import collapse_whitespace, js_trim, utf16_length

Query = dict[str, str]


class ParamError(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


MIN_DATE = "20020101"
"""Primeiro dia com placar disponível na fonte para a NBA moderna."""
MAX_DAYS_AHEAD = 400
"""Margem para frente: o calendário da temporada seguinte sai com alguns meses de antecedência."""
MAX_IDS = 30
SEARCH_MIN = 2
SEARCH_MAX = 40
MIN_YEAR = 2002
_JS_DATE_MIN_YEAR = 100

_DATE = re.compile(r"[0-9]{8}")
_YEAR = re.compile(r"[0-9]{4}")
_TEAM = re.compile(r"[1-9][0-9]?")
_ID = re.compile(r"[1-9][0-9]{0,11}")
_SEARCH_EXTRA = frozenset("0123456789 .'’-")


def _required(query: Query, name: str) -> str:
    value = query.get(name)
    if value is None or value == "":
        raise ParamError(f"Parâmetro obrigatório ausente: {name}")
    return value


def date_param(query: Query, now: datetime, name: str = "date") -> str:
    value = _required(query, name)
    if not _DATE.fullmatch(value):
        raise ParamError("Data inválida: use o formato AAAAMMDD")
    year, month, day = int(value[:4]), int(value[4:6]), int(value[6:8])
    try:
        if year < _JS_DATE_MIN_YEAR:
            raise ValueError
        date(year, month, day)
    except ValueError:
        raise ParamError("Data inválida: dia inexistente") from None
    max_stamp = (now + timedelta(days=MAX_DAYS_AHEAD)).astimezone(UTC).strftime("%Y%m%d")
    if value < MIN_DATE or value > max_stamp:
        raise ParamError("Data fora do intervalo disponível")
    return value


def id_param(query: Query, name: str = "id") -> str:
    value = _required(query, name)
    if not _ID.fullmatch(value):
        raise ParamError(f"Identificador inválido: {name}")
    return value


def id_list_param(query: Query, name: str = "ids") -> list[str]:
    ids = _required(query, name).split(",")
    if len(ids) > MAX_IDS:
        raise ParamError(f"No máximo {MAX_IDS} identificadores por chamada")
    unique = list(dict.fromkeys(ids))
    if any(not _ID.fullmatch(item) for item in unique):
        raise ParamError(f"Identificador inválido: {name}")
    return unique


def team_id_param(query: Query, name: str = "team") -> str:
    """A NBA tem 30 times; a ESPN usa ids de 1 a 30 (com lacunas), então dois dígitos bastam."""
    value = _required(query, name)
    if not _TEAM.fullmatch(value):
        raise ParamError("Time inválido")
    return value


def year_param(query: Query, now: datetime, name: str = "year") -> int:
    """Temporadas pelo ano em que terminam (2027 = 2026-27), como a ESPN numera."""
    value = _required(query, name)
    if not _YEAR.fullmatch(value):
        raise ParamError("Ano inválido")
    year = int(value)
    if year < MIN_YEAR or year > now.astimezone(UTC).year + 1:
        raise ParamError("Ano fora do intervalo disponível")
    return year


def _search_char_allowed(ch: str) -> bool:
    return ch in _SEARCH_EXTRA or unicodedata.category(ch)[0] in ("L", "M")


def search_param(query: Query, name: str = "q") -> str:
    value = js_trim(collapse_whitespace(unicodedata.normalize("NFC", query.get(name) or "")))
    length = utf16_length(value)
    if length < SEARCH_MIN:
        raise ParamError(f"A busca precisa de pelo menos {SEARCH_MIN} letras")
    if length > SEARCH_MAX:
        raise ParamError(f"A busca aceita no máximo {SEARCH_MAX} caracteres")
    if not all(_search_char_allowed(ch) for ch in value):
        raise ParamError("A busca aceita só letras, números, espaço, ponto, hífen e apóstrofo")
    return value
