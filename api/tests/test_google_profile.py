"""Nome e foto do Google: só da própria pessoa, sempre limpos, e a visão de leitura do painel (Postgres real)."""

from datetime import timedelta
from typing import Any

import httpx
import psycopg
import pytest
from pydantic import TypeAdapter

from app import models
from app.accounts.google import clean_name, clean_picture
from app.store import PostgresStore
from tests.accounts_support import SITE, Authenticator, Browser, FakeGoogle, account_api
from tests.support import FIXTURE_NOW
from tests.test_auth_flows import LOCAL, RP_ID, google_login, login, register

pytest.importorskip("pgserver")

PICTURE = "https://lh3.googleusercontent.com/a/ACg8ocTeste=s96-c"


@pytest.fixture
def google(monkeypatch: pytest.MonkeyPatch) -> FakeGoogle:
    monkeypatch.setenv("GOOGLE_CLIENT_ID", FakeGoogle.CLIENT_ID)
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "segredo-teste")
    return FakeGoogle()


def rows(database_url: str, query: str) -> list[dict[str, Any]]:
    with psycopg.connect(database_url) as conn:
        cursor = conn.execute(query)
        names = [column.name for column in cursor.description or []]
        return [dict(zip(names, row, strict=True)) for row in cursor.fetchall()]


class TestCleaning:
    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("Ana Souza", "Ana Souza"),
            ("  Ana\x00​ \n Souza\t", "Ana Souza"),
            ("‮admin", "admin"),
            ("<img src=x onerror=alert(1)>", "<img src=x onerror=alert(1)>"),
            ("x" * 120, "x" * 80),
            ("\x07\x1b", None),
            ("", None),
            (None, None),
            (42, None),
            (["Ana"], None),
        ],
    )
    def test_name_is_plain_text_without_controls(self, raw: Any, expected: str | None) -> None:
        assert clean_name(raw) == expected

    @pytest.mark.parametrize(
        "raw",
        [
            "http://lh3.googleusercontent.com/a",
            "https://googleusercontent.com/a",
            "https://lh3.googleusercontent.com.evil.test/a",
            "https://evil.test/lh3.googleusercontent.com",
            "https://user@lh3.googleusercontent.com/a",
            "https://lh3.googleusercontent.com:8443/a",
            "https://lh3.googleusercontent.com/a b",
            "https://lh3.googleusercontent.com/a\n",
            "javascript:alert(1)",
            "data:image/png;base64,AAAA",
            "https://lh3.googleusercontent.com/" + "a" * 500,
            "https://-.googleusercontent.com/a",
            None,
            7,
        ],
    )
    def test_picture_outside_googleusercontent_is_null(self, raw: Any) -> None:
        assert clean_picture(raw) is None

    def test_google_picture_is_kept(self) -> None:
        assert clean_picture(PICTURE) == PICTURE


class TestOwnProfile:
    def test_google_sign_in_stores_name_and_picture_for_the_owner(
        self, store: PostgresStore, google: FakeGoogle
    ) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google)) as api:
            browser = Browser(api, LOCAL)
            google_login(browser, google)
            me = browser.get("/api/v1/me").json()
        TypeAdapter(models.Profile).validate_python(me)
        assert me["google"] == {"name": "Ana Souza", "picture": PICTURE}

    def test_profile_is_refreshed_on_every_google_sign_in(self, store: PostgresStore, google: FakeGoogle) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google)) as api:
            browser = Browser(api, LOCAL)
            google_login(browser, google)
            google.claims = {"name": "Ana S.", "picture": "https://evil.test/foto.png"}
            google_login(browser, google)
            assert browser.get("/api/v1/me").json()["google"] == {"name": "Ana S.", "picture": None}
            google.claims = {"name": None, "picture": None}
            google_login(browser, google)
            assert browser.get("/api/v1/me").json()["google"] == {"name": None, "picture": None}

    def test_hostile_name_is_returned_as_text(self, store: PostgresStore, google: FakeGoogle) -> None:
        google.claims = {"name": "<script>alert(1)</script>\u0000"}
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google)) as api:
            browser = Browser(api, LOCAL)
            google_login(browser, google)
            res = browser.get("/api/v1/me")
        assert res.json()["google"]["name"] == "<script>alert(1)</script>"
        assert res.headers["content-type"].startswith("application/json")
        assert res.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"

    def test_account_without_google_has_no_google_profile(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            assert browser.get("/api/v1/me").json()["google"] is None


class TestNeverShownToOthers:
    def test_name_and_picture_stay_out_of_groups_rankings_and_other_profiles(
        self, store: PostgresStore, google: FakeGoogle, database_url: str, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("CHALLENGE_SECRET", "segredo-de-teste")
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google)) as api:
            ana = Browser(api, LOCAL)
            google_login(ana, google)
            ana_me = ana.get("/api/v1/me").json()
            created = ana.post("/api/v1/groups", {"name": "Turma", "nickname": "Ana"}).json()
            code = created["group"]["code"]
            ana.post("/api/v1/challenge/guess", {"playerId": "4278073"})
            other = Browser(api, LOCAL)
            other.sign_up()
            other.post(f"/api/v1/groups/{code}/join", {"nickname": "Bia"})
            other.post("/api/v1/challenge/guess", {"playerId": "4278073"})
            api.clock[0] = FIXTURE_NOW + timedelta(hours=1)
            seen = [
                other.get("/api/v1/me"),
                other.get(f"/api/v1/groups/{code}"),
                other.get("/api/v1/me/groups"),
                other.get("/api/v1/challenge/leaderboard"),
                other.get("/api/v1/challenge/leaderboard?scope=season"),
                other.get("/api/v1/challenge/today"),
                ana.get(f"/api/v1/groups/{code}"),
                Browser(api, LOCAL).get("/api/v1/challenge/leaderboard"),
            ]
        assert ana_me["google"]["name"] == "Ana Souza"
        assert all(res.status_code == 200 for res in seen), [res.text for res in seen]
        for res in seen:
            assert "Ana Souza" not in res.text and "googleusercontent" not in res.text and '"google":{' not in res.text


class TestOverview:
    def test_accounts_overview_view_for_the_dashboard(
        self, store: PostgresStore, google: FakeGoogle, database_url: str
    ) -> None:
        with account_api(store, base_url=LOCAL, google_transport=httpx.MockTransport(google)) as api:
            anonymous = Browser(api, LOCAL)
            anonymous.sign_up()
            via_google = Browser(api, LOCAL)
            google_login(via_google, google)
            via_google.post("/api/v1/groups", {"name": "Turma", "nickname": "Ana"})
            with_passkey = Browser(api, SITE)
            with_passkey.sign_up()
            key = Authenticator(RP_ID, SITE)
            register(with_passkey, key)
            api.clock[0] = FIXTURE_NOW + timedelta(minutes=1)
            assert login(Browser(api, SITE), key).status_code == 200
            saver = Browser(api, LOCAL)
            saver.sign_up()
            code = saver.post("/api/v1/me/recovery").json()["code"]
            api.clock[0] = FIXTURE_NOW + timedelta(minutes=2)
            restored = Browser(api, LOCAL)
            assert restored.post("/api/v1/auth/recovery", {"code": code}).status_code == 200
        found = {row["id"]: row for row in rows(database_url, "select * from garrafao.accounts_overview")}
        columns = list(rows(database_url, "select * from garrafao.accounts_overview limit 1")[0])
        assert columns == [
            "id",
            "nickname",
            "tag",
            "display",
            "created_at",
            "last_seen_at",
            "has_google",
            "passkeys",
            "has_recovery_code",
            "account_kind",
            "google_name",
            "google_picture",
            "last_device",
            "last_login_method",
            "last_login_at",
            "challenges_played",
            "challenges_solved",
            "groups",
        ]
        by_kind = sorted((r["account_kind"], r["last_login_method"]) for r in found.values())
        assert by_kind == [
            ("anonymous", "anonymous"),
            ("anonymous", "recovery"),
            ("google", "google"),
            ("passkey", "passkey"),
        ]
        google_row = next(r for r in found.values() if r["has_google"])
        assert (google_row["google_name"], google_row["google_picture"], google_row["groups"]) == (
            "Ana Souza",
            PICTURE,
            1,
        )
        assert google_row["display"] == f"{google_row['nickname']}#{google_row['tag']:04d}"
        assert {r["last_device"] for r in found.values()} == {"outro"}
        assert all(r["challenges_played"] == 0 and r["challenges_solved"] == 0 for r in found.values())
