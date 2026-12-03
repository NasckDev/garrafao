"""
Suporte dos testes de conta: um "navegador" que guarda os cookies (inclusive os Secure, que o TestClient em http
não reenviaria), um autenticador WebAuthn de software e um Google falso que assina id_tokens com chave própria.
"""

import base64
import hashlib
import json
import os
import struct
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from urllib.parse import parse_qs, urlsplit

import cbor2
import httpx
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa

from app.store import PostgresStore
from tests.support import FIXTURE_NOW, Api, open_api

SITE = "https://garrafao-app.vercel.app"
PREVIEW = "https://garrafao-git-feat-x-nasckdevs-projects.vercel.app"


def b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


class Browser:
    def __init__(self, api: Api, origin: str = SITE) -> None:
        self.api = api
        self.origin = origin
        self.cookies: dict[str, str] = {}
        self.set_cookie_headers: list[str] = []

    def request(
        self,
        method: str,
        path: str,
        json_body: Any = None,
        headers: dict[str, str] | None = None,
        origin: str | None | bool = True,
    ) -> httpx.Response:
        sent: dict[str, str] = {}
        if origin is True and method not in ("GET", "HEAD"):
            sent["Origin"] = self.origin
        elif isinstance(origin, str):
            sent["Origin"] = origin
        if self.cookies:
            sent["Cookie"] = "; ".join(f"{name}={value}" for name, value in self.cookies.items())
        sent.update(headers or {})
        kwargs: dict[str, Any] = {"headers": sent, "follow_redirects": False}
        if json_body is not None:
            kwargs["json"] = json_body
        response = self.api.http.request(method, path, **kwargs)
        for raw in response.headers.get_list("set-cookie"):
            self.set_cookie_headers.append(raw)
            name, _, rest = raw.partition("=")
            value = rest.split(";")[0].strip('"')
            if not value or "max-age=0" in raw.lower():
                self.cookies.pop(name, None)
            else:
                self.cookies[name] = value
        return response

    def get(self, path: str, **kwargs: Any) -> httpx.Response:
        return self.request("GET", path, **kwargs)

    def post(self, path: str, json_body: Any = None, **kwargs: Any) -> httpx.Response:
        return self.request("POST", path, json_body, **kwargs)

    def sign_up(self) -> dict[str, Any]:
        response = self.post("/api/v1/me")
        assert response.status_code == 201, response.text
        return response.json()


@contextmanager
def account_api(store: PostgresStore, **kwargs: Any) -> Iterator[Api]:
    with open_api(store=store, **kwargs) as api:
        yield api


class Authenticator:
    """Passkey de software (ES256, atestado "none"), como um gerenciador de senhas faria."""

    def __init__(self, rp_id: str, origin: str) -> None:
        self.rp_id = rp_id
        self.origin = origin
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.credential_id = os.urandom(16)
        self.sign_count = 0
        self.user_handle = b""

    def _cose(self) -> bytes:
        numbers = self.key.public_key().public_numbers()
        return cbor2.dumps({1: 2, 3: -7, -1: 1, -2: numbers.x.to_bytes(32, "big"), -3: numbers.y.to_bytes(32, "big")})

    def _client_data(self, kind: str, challenge: str) -> bytes:
        return json.dumps({"type": kind, "challenge": challenge, "origin": self.origin, "crossOrigin": False}).encode()

    def create(self, options: dict[str, Any]) -> dict[str, Any]:
        self.user_handle = unb64(options["user"]["id"])
        client_data = self._client_data("webauthn.create", options["challenge"])
        attested = bytes(16) + struct.pack(">H", len(self.credential_id)) + self.credential_id + self._cose()
        auth_data = hashlib.sha256(self.rp_id.encode()).digest() + bytes([0x45]) + struct.pack(">I", 0) + attested
        attestation = cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": auth_data})
        return {
            "id": b64(self.credential_id),
            "rawId": b64(self.credential_id),
            "type": "public-key",
            "response": {
                "clientDataJSON": b64(client_data),
                "attestationObject": b64(attestation),
                "transports": ["internal"],
            },
            "clientExtensionResults": {},
            "authenticatorAttachment": "platform",
        }

    def get(self, options: dict[str, Any]) -> dict[str, Any]:
        self.sign_count += 1
        client_data = self._client_data("webauthn.get", options["challenge"])
        auth_data = hashlib.sha256(self.rp_id.encode()).digest() + bytes([0x05]) + struct.pack(">I", self.sign_count)
        signature = self.key.sign(auth_data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
        return {
            "id": b64(self.credential_id),
            "rawId": b64(self.credential_id),
            "type": "public-key",
            "response": {
                "clientDataJSON": b64(client_data),
                "authenticatorData": b64(auth_data),
                "signature": b64(signature),
                "userHandle": b64(self.user_handle),
            },
            "clientExtensionResults": {},
        }


class FakeGoogle:
    """Endpoints de token e JWKS do Google, com uma chave RSA de teste."""

    CLIENT_ID = "cliente-teste.apps.googleusercontent.com"

    def __init__(self) -> None:
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.sub = "109876543210987654321"
        self.claims: dict[str, Any] = {}
        self.header: dict[str, Any] = {"alg": "RS256", "kid": "k1", "typ": "JWT"}
        self.signer: rsa.RSAPrivateKey = self.key
        self.token_requests: list[dict[str, list[str]]] = []
        self.nonce = ""
        self.challenge = ""
        self.now = FIXTURE_NOW.timestamp()

    def remember_start(self, location: str) -> dict[str, str]:
        query = {key: values[0] for key, values in parse_qs(urlsplit(location).query).items()}
        self.nonce, self.challenge = query["nonce"], query["code_challenge"]
        return query

    def id_token(self, now: float) -> str:
        claims = {
            "iss": "https://accounts.google.com",
            "aud": self.CLIENT_ID,
            "sub": self.sub,
            "iat": int(now),
            "exp": int(now) + 3600,
            "nonce": self.nonce,
            "name": "Ana Souza",
            "picture": "https://lh3.googleusercontent.com/a/ACg8ocTeste=s96-c",
            **self.claims,
        }
        signing_input = f"{b64(json.dumps(self.header).encode())}.{b64(json.dumps(claims).encode())}"
        signature = self.signer.sign(signing_input.encode(), padding.PKCS1v15(), hashes.SHA256())
        return f"{signing_input}.{b64(signature)}"

    def jwks(self) -> dict[str, Any]:
        numbers = self.key.public_key().public_numbers()
        e = numbers.e.to_bytes((numbers.e.bit_length() + 7) // 8, "big")
        return {
            "keys": [
                {
                    "kty": "RSA",
                    "kid": "k1",
                    "alg": "RS256",
                    "use": "sig",
                    "n": b64(numbers.n.to_bytes(256, "big")),
                    "e": b64(e),
                }
            ]
        }

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if str(request.url) == "https://oauth2.googleapis.com/token":
            form = parse_qs(request.content.decode())
            self.token_requests.append(form)
            verifier = form["code_verifier"][0]
            if b64(hashlib.sha256(verifier.encode()).digest()) != self.challenge:
                return httpx.Response(400, json={"error": "invalid_grant"})
            return httpx.Response(200, json={"id_token": self.id_token(self.now)})
        if str(request.url) == "https://www.googleapis.com/oauth2/v3/certs":
            return httpx.Response(200, json=self.jwks())
        return httpx.Response(404)
