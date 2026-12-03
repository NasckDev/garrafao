"""Passkeys (autenticador de software) e Google (endpoints falsos com chave RSA de teste), no Postgres real."""

from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from app.accounts import google as google_module
from app.accounts.google import GoogleHostRefused, create_google_client
from app.store import PostgresStore
from tests.accounts_support import PREVIEW, SITE, Authenticator, Browser, FakeGoogle, account_api

pytest.importorskip("pgserver")

RP_ID = "garrafao-app.vercel.app"
LOCAL = "http://localhost:3000"


def register(browser: Browser, authenticator: Authenticator) -> httpx.Response:
    options = browser.post("/api/v1/me/passkeys/options")
    assert options.status_code == 200, options.text
    return browser.post("/api/v1/me/passkeys/verify", authenticator.create(options.json()))


def login(browser: Browser, authenticator: Authenticator) -> httpx.Response:
    options = browser.post("/api/v1/auth/passkey/options")
    assert options.status_code == 200, options.text
    return browser.post("/api/v1/auth/passkey/verify", authenticator.get(options.json()))


class TestPasskeys:
    def test_register_then_sign_in_on_another_device(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            phone = Browser(api)
            account = phone.sign_up()
            key = Authenticator(RP_ID, SITE)
            options = phone.post("/api/v1/me/passkeys/options").json()
            assert options["rp"] == {"id": RP_ID, "name": "Garrafão"}
            assert options["user"]["name"] == account["display"]
            assert options["authenticatorSelection"]["residentKey"] == "required"
            registered = phone.post("/api/v1/me/passkeys/verify", key.create(options))
            assert registered.status_code == 200 and registered.json()["linked"]["passkeys"] == 1
            laptop = Browser(api)
            entered = login(laptop, key)
            assert entered.status_code == 200 and entered.json()["id"] == account["id"]
            assert laptop.get("/api/v1/me").json()["id"] == account["id"]
            assert login(Browser(api), key).status_code == 200

    def test_register_needs_session_and_supported_origin(
        self, store: PostgresStore, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        with account_api(store) as api:
            assert Browser(api).post("/api/v1/me/passkeys/options").status_code == 401
            local = Browser(api, LOCAL)
            local.sign_up()
            assert local.post("/api/v1/me/passkeys/options").json()["rp"]["id"] == "localhost"
            monkeypatch.setenv("VERCEL_ENV", "production")
            refused = local.post("/api/v1/me/passkeys/options")
            assert refused.status_code == 403
            no_origin = Browser(api)
            no_origin.sign_up()
            same_site = no_origin.post(
                "/api/v1/me/passkeys/options", origin=False, headers={"Sec-Fetch-Site": "same-origin"}
            )
            assert same_site.status_code == 400

    def test_credential_made_for_another_site_is_rejected(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            res = register(browser, Authenticator("evil.test", "https://evil.test"))
            assert res.status_code == 400
            assert browser.get("/api/v1/me").json()["linked"]["passkeys"] == 0

    def test_passkey_of_the_site_does_not_work_on_a_preview(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            key = Authenticator(RP_ID, SITE)
            assert register(browser, key).status_code == 200
            preview = Browser(api, PREVIEW)
            options = preview.post("/api/v1/auth/passkey/options").json()
            assert options["rpId"] == urlsplit(PREVIEW).hostname
            res = preview.post("/api/v1/auth/passkey/verify", key.get(options))
            assert res.status_code == 400
            assert "gsid" not in preview.cookies

    def test_challenge_is_single_use(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            key = Authenticator(RP_ID, SITE)
            register(browser, key)
            stranger = Browser(api)
            options = stranger.post("/api/v1/auth/passkey/options").json()
            assertion = key.get(options)
            first = stranger.post("/api/v1/auth/passkey/verify", assertion)
            replay = stranger.post("/api/v1/auth/passkey/verify", assertion)
        assert first.status_code == 200 and replay.status_code == 400

    def test_without_the_flow_cookie_or_with_someone_elses_flow(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            alice, bob = Browser(api), Browser(api)
            alice.sign_up()
            bob.sign_up()
            options = alice.post("/api/v1/me/passkeys/options").json()
            bob.cookies["gpk"] = alice.cookies["gpk"]
            stolen = bob.post("/api/v1/me/passkeys/verify", Authenticator(RP_ID, SITE).create(options))
            del alice.cookies["gpk"]
            missing = alice.post("/api/v1/me/passkeys/verify", Authenticator(RP_ID, SITE).create(options))
        assert stolen.status_code == 400 and missing.status_code == 400

    def test_wrong_signature_or_unknown_credential(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            key = Authenticator(RP_ID, SITE)
            register(browser, key)
            impostor = Authenticator(RP_ID, SITE)
            impostor.credential_id = key.credential_id
            assert login(Browser(api), impostor).status_code == 400
            assert login(Browser(api), Authenticator(RP_ID, SITE)).status_code == 400

    def test_duplicate_registration_is_409(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            key = Authenticator(RP_ID, SITE)
            assert register(browser, key).status_code == 200
            assert register(browser, key).status_code == 409

    @pytest.mark.parametrize(
        "credential",
        [
            {},
            {"id": "x", "rawId": "x", "type": "other", "response": {}},
            {"id": "x" * 2000, "rawId": "x", "type": "public-key", "response": {}},
        ],
    )
    def test_malformed_credential_is_400(self, store: PostgresStore, credential: dict[str, Any]) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.post("/api/v1/auth/passkey/options")
            assert browser.post("/api/v1/auth/passkey/verify", credential).status_code == 400


@pytest.fixture
def google_env(monkeypatch: pytest.MonkeyPatch) -> FakeGoogle:
    monkeypatch.setenv("GOOGLE_CLIENT_ID", FakeGoogle.CLIENT_ID)
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "segredo-teste")
    return FakeGoogle()


def google_login(browser: Browser, fake: FakeGoogle, return_to: str = "/perfil") -> httpx.Response:
    start = browser.get(f"/api/v1/auth/google/start?return={return_to}")
    assert start.status_code == 302, start.text
    query = fake.remember_start(start.headers["location"])
    return browser.get(f"/api/v1/auth/google/callback?code=codigo-teste&state={query['state']}")


class TestGoogle:
    def test_without_credentials_google_is_unavailable(self, store: PostgresStore) -> None:
        with account_api(store, base_url=LOCAL) as api:
            res = Browser(api, LOCAL).get("/api/v1/auth/google/start")
        assert res.status_code == 302
        assert res.headers["location"] == "/perfil?erro=google-indisponivel"

    def test_start_uses_pkce_state_nonce_and_only_openid(self, store: PostgresStore, google_env: FakeGoogle) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google_env)) as api:
            browser = Browser(api, LOCAL)
            res = browser.get("/api/v1/auth/google/start")
        location = urlsplit(res.headers["location"])
        query = {k: v[0] for k, v in parse_qs(location.query).items()}
        assert f"{location.scheme}://{location.netloc}{location.path}" == "https://accounts.google.com/o/oauth2/v2/auth"
        assert query["scope"] == "openid profile" and query["code_challenge_method"] == "S256"
        assert query["redirect_uri"] == f"{LOCAL}/api/v1/auth/google/callback"
        assert query["client_id"] == FakeGoogle.CLIENT_ID
        assert len(query["state"]) >= 40 and len(query["nonce"]) >= 40 and len(query["code_challenge"]) == 43
        assert "goa" in browser.cookies

    def test_first_google_sign_in_creates_and_links_an_account(
        self, store: PostgresStore, google_env: FakeGoogle
    ) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google_env)) as api:
            browser = Browser(api, LOCAL)
            res = google_login(browser, google_env)
            me = browser.get("/api/v1/me").json()
            assert res.status_code == 302 and res.headers["location"] == "/perfil?google=ok"
            assert me["linked"]["google"] is True
            assert google_env.token_requests[0]["redirect_uri"] == [f"{LOCAL}/api/v1/auth/google/callback"]
            other_device = Browser(api, LOCAL)
            google_login(other_device, google_env)
            assert other_device.get("/api/v1/me").json()["id"] == me["id"]

    def test_signed_in_anonymous_account_is_linked(self, store: PostgresStore, google_env: FakeGoogle) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google_env)) as api:
            browser = Browser(api, LOCAL)
            account = browser.sign_up()
            google_login(browser, google_env)
            me = browser.get("/api/v1/me").json()
        assert me["id"] == account["id"] and me["linked"]["google"] is True

    def test_existing_google_account_wins_without_merging(self, store: PostgresStore, google_env: FakeGoogle) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google_env)) as api:
            first = Browser(api, LOCAL)
            google_login(first, google_env)
            owner = first.get("/api/v1/me").json()
            anonymous = Browser(api, LOCAL)
            guest = anonymous.sign_up()
            google_login(anonymous, google_env)
            now = anonymous.get("/api/v1/me").json()
        assert now["id"] == owner["id"] != guest["id"]

    @pytest.mark.parametrize(
        "tamper",
        [
            {"claims": {"aud": "outro-cliente"}},
            {"claims": {"iss": "https://evil.test"}},
            {"claims": {"nonce": "nonce-errado"}},
            {"claims": {"exp": 1}},
            {"claims": {"iat": 4102444800}},
            {"claims": {"sub": ""}},
            {"header": {"alg": "none", "kid": "k1"}},
            {"header": {"alg": "RS256", "kid": "outra"}},
            {"signer": "other"},
        ],
    )
    def test_invalid_id_token_is_refused(
        self, store: PostgresStore, google_env: FakeGoogle, tamper: dict[str, Any]
    ) -> None:
        from cryptography.hazmat.primitives.asymmetric import rsa

        google_env.claims = tamper.get("claims", {})
        google_env.header = tamper.get("header", google_env.header)
        if tamper.get("signer"):
            google_env.signer = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google_env)) as api:
            browser = Browser(api, LOCAL)
            res = google_login(browser, google_env)
            assert res.headers["location"] == "/perfil?erro=google-falhou"
            assert "gsid" not in browser.cookies
            assert any("google callback rejected: InvalidIdToken" in line for line in api.logs)

    def test_state_mismatch_replay_and_missing_cookie_fail(self, store: PostgresStore, google_env: FakeGoogle) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google_env)) as api:
            browser = Browser(api, LOCAL)
            start = browser.get("/api/v1/auth/google/start")
            query = google_env.remember_start(start.headers["location"])
            forged = browser.get("/api/v1/auth/google/callback?code=c&state=estado-forjado")
            assert forged.headers["location"] == "/perfil?erro=google-falhou"
            start = browser.get("/api/v1/auth/google/start")
            query = google_env.remember_start(start.headers["location"])
            flow_cookie = browser.cookies["goa"]
            ok = browser.get(f"/api/v1/auth/google/callback?code=c&state={query['state']}")
            assert ok.headers["location"] == "/perfil?google=ok"
            browser.cookies["goa"] = flow_cookie
            replay = browser.get(f"/api/v1/auth/google/callback?code=c&state={query['state']}")
            assert replay.headers["location"] == "/perfil?erro=google-falhou"
            stranger = Browser(api, LOCAL)
            no_cookie = stranger.get(f"/api/v1/auth/google/callback?code=c&state={query['state']}")
            assert no_cookie.headers["location"] == "/perfil?erro=google-falhou"
            cancelled = browser.get("/api/v1/auth/google/callback?error=access_denied")
            assert cancelled.headers["location"] == "/perfil?erro=google-cancelado"

    @pytest.mark.parametrize("target", ["//evil.test", "https://evil.test", "/perfil%0d%0aX:1", "/" + "a" * 80])
    def test_return_path_cannot_leave_the_site(self, store: PostgresStore, google_env: FakeGoogle, target: str) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google_env)) as api:
            res = google_login(Browser(api, LOCAL), google_env, target)
        assert res.headers["location"] == "/perfil?google=ok"

    def test_unknown_host_cannot_start(self, store: PostgresStore, google_env: FakeGoogle) -> None:
        with account_api(store, base_url="http://evil.test", google_transport=httpx.MockTransport(google_env)) as api:
            res = Browser(api, "http://evil.test").get("/api/v1/auth/google/start")
        assert res.headers["location"] == "/perfil?erro=google-indisponivel"

    async def test_google_client_only_talks_to_google(self) -> None:
        async with create_google_client(httpx.MockTransport(lambda r: httpx.Response(200))) as client:
            with pytest.raises(GoogleHostRefused):
                await client.get("https://evil.test/certs")
            with pytest.raises(GoogleHostRefused):
                await client.get("http://oauth2.googleapis.com/token")

    def test_scope_never_asks_for_email(self) -> None:
        assert google_module.SCOPE == "openid profile" and "email" not in google_module.SCOPE
