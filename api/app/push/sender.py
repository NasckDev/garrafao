"""
Envio de Web Push (RFC 8030/8291/8292): corpo cifrado em aes128gcm com chave efêmera P-256 (http_ece) e
`Authorization: vapid` assinado com a chave do servidor (py_vapid). Só fala com serviços de push conhecidos.
"""

import base64
import json
import os
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

import http_ece
import httpx
from cryptography.hazmat.primitives.asymmetric import ec
from py_vapid import Vapid

PUSH_HOSTS = frozenset({"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"})
WINDOWS_PUSH_SUFFIX = ".notify.windows.com"
MAX_ENDPOINT_LENGTH = 1024
SEND_TIMEOUT_S = 5.0
TTL_S = 12 * 3600
VAPID_EXPIRY_S = 12 * 3600


class PushHostRefused(Exception):
    pass


def push_endpoint_allowed(endpoint: str) -> bool:
    """Endpoint https de um serviço de push conhecido, sem usuário, porta diferente de 443 ou fragmento."""
    if len(endpoint) > MAX_ENDPOINT_LENGTH:
        return False
    try:
        parts = urlsplit(endpoint)
        port = parts.port
    except ValueError:
        return False
    host = parts.hostname or ""
    if parts.scheme != "https" or parts.username or parts.password or parts.fragment or port not in (None, 443):
        return False
    if parts.netloc.lower() not in (host, f"{host}:443"):
        return False
    windows_label = host.removesuffix(WINDOWS_PUSH_SUFFIX)
    is_windows = host.endswith(WINDOWS_PUSH_SUFFIX) and windows_label.replace("-", "").isalnum()
    return host in PUSH_HOSTS or is_windows


def b64url_decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def valid_keys(p256dh: str, auth: str) -> bool:
    """Chave pública P-256 não comprimida (65 bytes, prefixo 0x04) e segredo de 16 bytes, em base64url."""
    try:
        public, secret = b64url_decode(p256dh), b64url_decode(auth)
    except ValueError:
        return False
    return len(public) == 65 and public[0] == 4 and len(secret) == 16


@dataclass(frozen=True)
class VapidConfig:
    public_key: str
    private_key: str
    subject: str


def vapid_from_env() -> VapidConfig | None:
    values = [os.environ.get(name, "").strip() for name in ("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT")]
    return VapidConfig(*values) if all(values) else None


def encrypt(payload: bytes, p256dh: str, auth: str) -> bytes:
    return http_ece.encrypt(
        payload,
        salt=os.urandom(16),
        private_key=ec.generate_private_key(ec.SECP256R1()),
        dh=b64url_decode(p256dh),
        auth_secret=b64url_decode(auth),
        version="aes128gcm",
    )


async def _ensure_push_host(request: httpx.Request) -> None:
    if not push_endpoint_allowed(str(request.url)):
        raise PushHostRefused()


def create_push_client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=transport,
        timeout=SEND_TIMEOUT_S,
        follow_redirects=False,
        event_hooks={"request": [_ensure_push_host]},
    )


def vapid_signer(config: VapidConfig) -> Vapid:
    return Vapid.from_string(config.private_key)


async def send_push(
    client: httpx.AsyncClient,
    signer: Vapid,
    subject: str,
    endpoint: str,
    p256dh: str,
    auth: str,
    message: dict[str, Any],
    now: datetime,
) -> int:
    """Devolve o status HTTP do serviço de push (201 é entregue; 404 e 410 indicam inscrição morta)."""
    parts = urlsplit(endpoint)
    claims = {"sub": subject, "aud": f"{parts.scheme}://{parts.netloc}", "exp": int(now.timestamp()) + VAPID_EXPIRY_S}
    headers = {
        **signer.sign(claims),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": str(TTL_S),
        "Urgency": "normal",
    }
    body = encrypt(json.dumps(message, ensure_ascii=False).encode(), p256dh, auth)
    response = await client.post(endpoint, content=body, headers=headers)
    return response.status_code
