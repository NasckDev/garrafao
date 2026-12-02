import base64
import json
import os
from datetime import timedelta
from typing import Any

import http_ece
import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from py_vapid import Vapid

from app.push import service as push_service
from app.push.sender import PushHostRefused, create_push_client, push_endpoint_allowed
from tests.support import FIXTURE_NOW, Api, MemoryStore, open_api

SITE = {"Origin": "https://garrafao-app.vercel.app"}
FCM = "https://fcm.googleapis.com/fcm/send/abc123"
DEVICE = "6f1c1e9a-1d2b-4c3d-8e4f-5a6b7c8d9e0f"
CRON = "/api/v1/cron/daily"


def b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def uncompressed(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


class Browser:
    """Inscrição de um navegador: chave ECDH P-256 e segredo de autenticação, como o PushManager gera."""

    def __init__(self, endpoint: str = FCM) -> None:
        self.endpoint = endpoint
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.secret = os.urandom(16)

    def subscription(self) -> dict[str, Any]:
        keys = {"p256dh": b64(uncompressed(self.key.public_key())), "auth": b64(self.secret)}
        return {"endpoint": self.endpoint, "expirationTime": None, "keys": keys}

    def read(self, body: bytes) -> dict[str, str]:
        return json.loads(http_ece.decrypt(body, private_key=self.key, auth_secret=self.secret, version="aes128gcm"))


@pytest.fixture
def vapid(monkeypatch: pytest.MonkeyPatch) -> Vapid:
    server = Vapid()
    server.generate_keys()
    private = server.private_key.private_numbers().private_value.to_bytes(32, "big")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", b64(private))
    monkeypatch.setenv("VAPID_PUBLIC_KEY", b64(uncompressed(server.public_key)))
    monkeypatch.setenv("VAPID_SUBJECT", "mailto:avisos@garrafao.test")
    monkeypatch.setenv("CRON_SECRET", "segredo-de-teste")
    return server


def subscribe(api: Api, browser: Browser, teams: list[str], **extra: Any) -> httpx.Response:
    body = {"subscription": browser.subscription(), "teams": teams, "device": DEVICE, **extra}
    return api.http.post("/api/v1/push/subscribe", json=body, headers=SITE)


class PushService:
    def __init__(self, status: int = 201) -> None:
        self.status = status
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return httpx.Response(self.status)


class TestSubscribe:
    def test_subscription_is_saved_with_valid_teams(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = subscribe(api, Browser(), ["phi", "MIA", "PHI"])
        assert res.status_code == 204
        assert memory.subs[FCM]["teams"] == ["MIA", "PHI"]
        assert memory.subs[FCM]["device"] == DEVICE

    @pytest.mark.parametrize(
        "endpoint",
        [
            "http://fcm.googleapis.com/fcm/send/x",
            "https://evil.test/push",
            "https://fcm.googleapis.com.evil.test/x",
            "https://user:pass@fcm.googleapis.com/x",
            "https://fcm.googleapis.com:8443/x",
            "https://fcm.googleapis.com/x#frag",
            "https://evil.test/.notify.windows.com",
            "https://a.b.notify.windows.com.evil.test/x",
            "https://169.254.169.254/latest",
            "javascript:alert(1)",
        ],
    )
    def test_endpoint_outside_the_allowlist_is_400(self, endpoint: str) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = subscribe(api, Browser(endpoint), ["PHI"])
        assert res.status_code == 400
        assert memory.subs == {}

    @pytest.mark.parametrize(
        "endpoint",
        [
            FCM,
            "https://updates.push.services.mozilla.com/wpush/v2/abc",
            "https://wns2-par02p.notify.windows.com/w/?token=abc",
            "https://web.push.apple.com/QGx",
        ],
    )
    def test_known_push_services_are_accepted(self, endpoint: str) -> None:
        assert push_endpoint_allowed(endpoint)

    @pytest.mark.parametrize(
        ("teams", "keys"),
        [
            (["XYZ"], None),
            ([], None),
            (["PHI"] * 31, None),
            (["PHI'; DROP TABLE x;--"], None),
            (["PHI"], {"p256dh": "abc", "auth": b64(os.urandom(16))}),
            (["PHI"], {"p256dh": b64(b"\x04" + os.urandom(64)), "auth": "abc"}),
        ],
    )
    def test_invalid_teams_or_keys_are_400(self, teams: list[str], keys: dict[str, str] | None) -> None:
        browser = Browser()
        subscription = browser.subscription() if keys is None else {**browser.subscription(), "keys": keys}
        memory = MemoryStore()
        with open_api(store=memory) as api:
            body = {"subscription": subscription, "teams": teams, "device": DEVICE}
            res = api.http.post("/api/v1/push/subscribe", json=body, headers=SITE)
        assert res.status_code == 400
        assert memory.subs == {}

    def test_oversized_endpoint_never_gets_in(self) -> None:
        assert not push_endpoint_allowed("https://fcm.googleapis.com/" + "x" * 1100)
        with open_api(store=MemoryStore()) as api:
            assert subscribe(api, Browser("https://fcm.googleapis.com/" + "x" * 1100), ["PHI"]).status_code == 413

    def test_device_must_be_a_uuid(self) -> None:
        with open_api(store=MemoryStore()) as api:
            assert subscribe(api, Browser(), ["PHI"], device="../x").status_code == 400

    def test_without_database_is_503_and_without_origin_is_403(self) -> None:
        with open_api() as api:
            assert subscribe(api, Browser(), ["PHI"]).status_code == 503
            body = {"subscription": Browser().subscription(), "teams": ["PHI"], "device": DEVICE}
            assert api.http.post("/api/v1/push/subscribe", json=body).status_code == 403

    def test_unsubscribe(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            subscribe(api, Browser(), ["PHI"])
            res = api.http.request("DELETE", "/api/v1/push/subscribe", json={"endpoint": FCM}, headers=SITE)
            assert res.status_code == 204
            bad = api.http.request(
                "DELETE", "/api/v1/push/subscribe", json={"endpoint": "https://evil.test/x"}, headers=SITE
            )
            assert bad.status_code == 400
        assert memory.subs == {}

    def test_public_key(self, vapid: Vapid, monkeypatch: pytest.MonkeyPatch) -> None:
        with open_api() as api:
            res = api.get("/api/v1/push/key")
            assert res.json() == {"publicKey": os.environ["VAPID_PUBLIC_KEY"]}
            assert "s-maxage=3600" in res.headers["cache-control"]
            monkeypatch.delenv("VAPID_PUBLIC_KEY")
            assert api.get("/api/v1/push/key").status_code == 503


def verify_vapid(authorization: str, server: Vapid, audience: str) -> dict[str, Any]:
    scheme, params = authorization.split(" ", 1)
    fields = dict(part.split("=", 1) for part in params.split(","))
    assert scheme == "vapid" and unb64(fields["k"]) == uncompressed(server.public_key)
    header, payload, signature = fields["t"].split(".")
    raw = unb64(signature)
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    server.public_key.verify(der, f"{header}.{payload}".encode(), ec.ECDSA(hashes.SHA256()))
    claims = json.loads(unb64(payload))
    assert claims["aud"] == audience
    return claims


class TestDailyCron:
    def run(self, api: Api, secret: str | None = "segredo-de-teste") -> httpx.Response:
        headers = {} if secret is None else {"Authorization": f"Bearer {secret}"}
        return api.http.get(CRON, headers=headers)

    def test_needs_the_secret(self, vapid: Vapid, monkeypatch: pytest.MonkeyPatch) -> None:
        with open_api(store=MemoryStore()) as api:
            assert self.run(api, None).status_code == 401
            assert self.run(api, "errado").status_code == 401
            assert api.http.get(CRON, headers={"Authorization": "segredo-de-teste"}).status_code == 401
            monkeypatch.delenv("CRON_SECRET")
            assert self.run(api, "").status_code == 401
            assert self.run(api).status_code == 401
        assert api.origin.calls == []

    def test_cron_route_is_not_in_the_public_schema(self, api: Api) -> None:
        assert CRON not in api.get("/api/v1/openapi.json").json()["paths"]

    def test_sends_one_encrypted_signed_notice_per_subscription_per_day(self, vapid: Vapid) -> None:
        memory, browser, service = MemoryStore(), Browser(), PushService()
        with open_api(store=memory, push_transport=httpx.MockTransport(service)) as api:
            subscribe(api, browser, ["PHI", "BOS"])
            subscribe(api, Browser("https://web.push.apple.com/naojoga"), ["BOS"])
            report = self.run(api).json()
            again = self.run(api).json()
        assert report == {"settled": 0, "notified": 1, "removed": 0, "failed": 0}
        assert again["notified"] == 0
        [request] = service.requests
        assert str(request.url) == FCM
        assert request.headers["content-encoding"] == "aes128gcm" and request.headers["ttl"] == "43200"
        claims = verify_vapid(request.headers["authorization"], vapid, "https://fcm.googleapis.com")
        assert claims["sub"] == "mailto:avisos@garrafao.test"
        assert claims["exp"] - FIXTURE_NOW.timestamp() <= 24 * 3600
        assert browser.read(request.content) == {"title": "Garrafão", "body": "Hoje tem PHI x MIA às 19:00", "url": "/"}
        assert memory.subs[FCM]["day"] == "20261125"

    def test_dead_subscription_is_removed_and_failures_are_counted(self, vapid: Vapid) -> None:
        for status, expected in ((410, "removed"), (404, "removed"), (500, "failed")):
            memory = MemoryStore()
            with open_api(store=memory, push_transport=httpx.MockTransport(PushService(status))) as api:
                subscribe(api, Browser(), ["PHI"])
                report = self.run(api).json()
            assert report[expected] == 1
            assert (FCM in memory.subs) is (expected == "failed")

    def test_without_vapid_it_still_settles(self, vapid: Vapid, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.delenv("VAPID_PRIVATE_KEY")
        with open_api(store=MemoryStore()) as api:
            res = self.run(api)
            assert res.status_code == 200
            assert "[api/v1] push skipped: VAPID not configured" in api.logs

    def test_without_database_is_503(self, vapid: Vapid) -> None:
        with open_api() as api:
            assert self.run(api).status_code == 503

    def test_cron_settles_every_pending_game(self, vapid: Vapid) -> None:
        from tests.test_groups import create, join, seed_finished_pick

        memory = MemoryStore()
        with open_api(store=memory) as api:
            code = create(api).json()["group"]["code"]
            join(api, code, "Bia")
            seed_finished_pick(memory, min(memory.members), "away")
            report = self.run(api).json()
        assert report["settled"] == 1
        assert memory.games["401909314"].winner == "away"

    def test_send_budget_and_limit_are_named(self) -> None:
        assert push_service.MAX_PUSH_PER_RUN == 300
        assert push_service.NOTIFY_BUDGET_S < 60

    async def test_push_client_refuses_hosts_outside_the_allowlist(self) -> None:
        calls: list[str] = []
        async with create_push_client(
            httpx.MockTransport(lambda r: calls.append(str(r.url)) or httpx.Response(201))
        ) as client:
            with pytest.raises(PushHostRefused):
                await client.post("https://evil.test/x", content=b"")
            redirect = httpx.MockTransport(lambda r: httpx.Response(302, headers={"Location": "https://evil.test"}))
        async with create_push_client(redirect) as client:
            assert (await client.post(FCM, content=b"")).status_code == 302
        assert calls == []

    def test_tomorrow_the_notice_goes_again(self, vapid: Vapid) -> None:
        memory, service = MemoryStore(), PushService()
        with open_api(store=memory, push_transport=httpx.MockTransport(service)) as api:
            subscribe(api, Browser(), ["PHI"])
            self.run(api)
            memory.subs[FCM]["day"] = "20261124"
            api.clock[0] = FIXTURE_NOW + timedelta(seconds=1)
            assert self.run(api).json()["notified"] == 1
