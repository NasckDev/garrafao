"""Convite, token do membro e rótulos (nome do grupo e apelido). O servidor guarda só o sha256 do token."""

import base64
import hashlib
import hmac
import re
import secrets
import unicodedata

from app.jscompat import collapse_whitespace, js_trim

CODE_BYTES = 12
TOKEN_BYTES = 32
CODE_PATTERN = re.compile(r"[A-Za-z0-9_-]{16}")
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
_LABEL_EXTRA = frozenset("0123456789 .'’-_")
NAME_MAX = 40
NICKNAME_MAX = 24


def new_code() -> str:
    """Convite: 16 caracteres url-safe (96 bits aleatórios)."""
    return secrets.token_urlsafe(CODE_BYTES)


def valid_code(code: str) -> bool:
    return CODE_PATTERN.fullmatch(code) is not None


def new_token() -> tuple[str, bytes]:
    """Token do membro (devolvido uma vez) e o sha256 que fica no banco."""
    raw = secrets.token_bytes(TOKEN_BYTES)
    return base64.urlsafe_b64encode(raw).decode().rstrip("="), hashlib.sha256(raw).digest()


def bearer_hash(authorization: str | None) -> bytes | None:
    """sha256 do token de `Authorization: Bearer <token>`; `None` se o cabeçalho não tem o formato esperado."""
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization[len("Bearer ") :]
    if not TOKEN_PATTERN.fullmatch(token):
        return None
    return hashlib.sha256(base64.urlsafe_b64decode(token + "=")).digest()


def same_hash(a: bytes, b: bytes) -> bool:
    return hmac.compare_digest(a, b)


def clean_label(raw: str, max_length: int) -> str | None:
    """Nome ou apelido: letras, números, espaço, ponto, hífen, apóstrofo e sublinhado, de 1 a `max_length`."""
    value = js_trim(collapse_whitespace(unicodedata.normalize("NFC", raw)))
    if not 1 <= len(value) <= max_length:
        return None
    if not all(ch in _LABEL_EXTRA or unicodedata.category(ch)[0] in ("L", "M") for ch in value):
        return None
    return value
