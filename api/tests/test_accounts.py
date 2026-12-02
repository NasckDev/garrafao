"""Contas: sessão por cookie, CSRF, apelido, código de recuperação e grupos ligados à conta (Postgres real)."""

import hashlib
import re
from datetime import timedelta
from typing import Any

import psycopg
import pytest
from pydantic import TypeAdapter

from app import models
from app.accounts import recovery as recovery_module
from app.accounts import service as account_service
from app.accounts.nicknames import BASES, NICK_PATTERN, SUFFIXES, offensive
from app.store import PostgresStore
from tests.accounts_support import SITE, Browser, account_api, unb64
from tests.support import FIXTURE_NOW, Api

pytest.importorskip("pgserver")


def sql(database_url: str, query: str, params: tuple[object, ...] = ()) -> list[tuple[object, ...]]:
    with psycopg.connect(database_url, autocommit=True) as conn:
        cursor = conn.execute(query, params)
        return cursor.fetchall() if cursor.description else []


class TestSession:
    def test_first_use_creates_an_anonymous_account_and_a_secure_session(
        self, store: PostgresStore, database_url: str
    ) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            body = browser.sign_up()
            TypeAdapter(models.Profile).validate_python(body)
            cookie = next(h for h in browser.set_cookie_headers if h.startswith("gsid="))
            again = browser.post("/api/v1/me")
        attributes = {part.strip().split("=")[0].lower() for part in cookie.split(";")[1:]}
        assert {"httponly", "secure", "samesite", "path", "max-age"} <= attributes
        assert "Path=/api/v1" in cookie and "SameSite=lax" in cookie and "Max-Age=7776000" in cookie
        assert any(body["nickname"] == base + suffix for base in BASES for suffix in SUFFIXES)
        assert 0 <= body["tag"] <= 9999 and body["display"] == f"{body['nickname']}#{body['tag']:04d}"
        assert body["linked"] == {"google": False, "passkeys": 0, "recovery": False}
        assert again.status_code == 200 and again.json()["id"] == body["id"]
        token = browser.cookies["gsid"]
        stored = sql(database_url, "select token_hash, user_agent_hint from garrafao.sessions")
        assert stored == [(hashlib.sha256(unb64(token)).digest(), "outro")]

    @pytest.mark.parametrize(
        "cookie",
        ["A" * 43, "naoehumtoken", "A" * 44, "../../etc", "' OR 1=1 --", ""],
    )
    def test_forged_or_malformed_session_is_401(self, store: PostgresStore, cookie: str) -> None:
        with account_api(store) as api:
            Browser(api).sign_up()
            forged = Browser(api)
            forged.cookies["gsid"] = cookie
            res = forged.get("/api/v1/me")
        assert res.status_code == 401
        assert res.json() == {"error": account_service.ACCOUNT_MESSAGES["noSession"]}

    def test_expired_session_is_401(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            sql(database_url, "update garrafao.sessions set expires_at = %s", (FIXTURE_NOW - timedelta(seconds=1),))
            assert browser.get("/api/v1/me").status_code == 401

    def test_session_expires_after_90_days(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            api.clock[0] = FIXTURE_NOW + timedelta(days=90)
            assert browser.get("/api/v1/me").status_code == 401

    def test_logout_ends_the_session(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            stolen = dict(browser.cookies)
            res = browser.request("DELETE", "/api/v1/me/session")
            assert res.status_code == 204
            assert "gsid" not in browser.cookies
            replay = Browser(api)
            replay.cookies = stolen
            assert replay.get("/api/v1/me").status_code == 401
        assert sql(database_url, "select count(*) from garrafao.sessions") == [(0,)]

    @pytest.mark.parametrize("origin", [None, "https://evil.test", "https://garrafao-app.vercel.app.evil.test", "null"])
    def test_mutations_with_the_cookie_need_the_own_origin(self, store: PostgresStore, origin: str | None) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            nickname = browser.sign_up()["nickname"]
            sent = {"Origin": origin} if origin else {}
            rename = browser.request("PATCH", "/api/v1/me", {"nickname": "Novato"}, headers=sent, origin=False)
            logout = browser.request("DELETE", "/api/v1/me/session", headers=sent, origin=False)
            create = Browser(api).request("POST", "/api/v1/me", headers=sent, origin=False)
            assert (rename.status_code, logout.status_code, create.status_code) == (403, 403, 403)
            assert browser.get("/api/v1/me").json()["nickname"] == nickname

    def test_account_creation_is_rate_limited(self, store: PostgresStore, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(account_service, "ACCOUNTS_PER_CLIENT", (2, 3600))
        with account_api(store) as api:
            statuses = [Browser(api).post("/api/v1/me").status_code for _ in range(3)]
        assert statuses == [201, 201, 429]

    def test_without_database_accounts_are_503(self, api: Api) -> None:
        assert Browser(api).post("/api/v1/me").status_code == 503
        assert Browser(api).get("/api/v1/me").status_code == 503


class TestNickname:
    def test_rename_keeps_the_tag(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            tag = browser.sign_up()["tag"]
            res = browser.request("PATCH", "/api/v1/me", {"nickname": "Chuá_Mestre9"})
        assert res.status_code == 200
        assert (res.json()["nickname"], res.json()["tag"]) == ("Chuá_Mestre9", tag)

    @pytest.mark.parametrize(
        ("nickname", "message"),
        [
            ("ab", "invalidNickname"),
            ("x" * 21, "invalidNickname"),
            ("Mão Quente", "invalidNickname"),
            ("<script>", "invalidNickname"),
            ("🏀🏀🏀", "invalidNickname"),
            ("a×b", "invalidNickname"),
            ("Robert';DROP", "invalidNickname"),
            ("Porra10", "offensive"),
            ("PutaQuePariu", "offensive"),
            ("P0rra", "offensive"),
            ("Fdp", "offensive"),
            ("FuckYou", "offensive"),
            ("macaco_10", "offensive"),
        ],
    )
    def test_invalid_or_offensive_nickname_is_400(self, store: PostgresStore, nickname: str, message: str) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            before = browser.sign_up()["nickname"]
            res = browser.request("PATCH", "/api/v1/me", {"nickname": nickname})
            assert res.status_code == 400
            assert res.json() == {"error": account_service.ACCOUNT_MESSAGES[message]}
            assert browser.get("/api/v1/me").json()["nickname"] == before

    def test_taken_nickname_and_tag_gets_another_free_tag(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            first, second = Browser(api), Browser(api)
            owner = first.sign_up()
            first.request("PATCH", "/api/v1/me", {"nickname": "TocoSeco"})
            other = second.sign_up()
            sql(database_url, "update garrafao.users set tag = %s where id = %s", (owner["tag"], other["id"]))
            res = second.request("PATCH", "/api/v1/me", {"nickname": "tocoseco"})
        assert res.status_code == 200
        assert res.json()["nickname"] == "tocoseco" and res.json()["tag"] != owner["tag"]

    def test_exhausted_nickname_is_409(self, store: PostgresStore, monkeypatch: pytest.MonkeyPatch) -> None:
        with account_api(store) as api:
            first, second = Browser(api), Browser(api)
            owner = first.sign_up()
            first.request("PATCH", "/api/v1/me", {"nickname": "Bandeja"})
            second.sign_up()
            monkeypatch.setattr(account_service, "tag_candidates", lambda keep=None: [owner["tag"]])
            res = second.request("PATCH", "/api/v1/me", {"nickname": "Bandeja"})
        assert res.status_code == 409
        assert res.json() == {"error": account_service.ACCOUNT_MESSAGES["nicknameFull"]}

    def test_at_most_5_changes_a_day(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            statuses = [
                browser.request("PATCH", "/api/v1/me", {"nickname": f"Apelido{i}"}).status_code for i in range(6)
            ]
            last = browser.request("PATCH", "/api/v1/me", {"nickname": "MaisUm"})
            api.clock[0] = FIXTURE_NOW + timedelta(days=1, minutes=1)
            tomorrow = browser.request("PATCH", "/api/v1/me", {"nickname": "Amanha"})
        assert statuses == [200, 200, 200, 200, 200, 429]
        assert last.json() == {"error": account_service.ACCOUNT_MESSAGES["tooManyRenames"]}
        assert int(last.headers["retry-after"]) >= 1
        assert tomorrow.status_code == 200

    def test_rename_needs_a_session(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            assert Browser(api).request("PATCH", "/api/v1/me", {"nickname": "Novato"}).status_code == 401

    def test_suggestions_are_six_valid_nicknames(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            res = Browser(api).get("/api/v1/nicknames/suggest")
        found = res.json()["suggestions"]
        assert len(found) == 6 and len({n.lower() for n in found}) == 6
        assert all(NICK_PATTERN.fullmatch(n) and not offensive(n) for n in found)

    def test_providers(self, api: Api, monkeypatch: pytest.MonkeyPatch) -> None:
        assert api.get("/api/v1/auth/providers").json() == {"google": False, "passkey": True, "recovery": True}
        monkeypatch.setenv("GOOGLE_CLIENT_ID", "x")
        monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "y")
        assert api.get("/api/v1/auth/providers").json()["google"] is True


class TestRecovery:
    def test_code_recovers_the_account_once(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            phone = Browser(api)
            account = phone.sign_up()
            res = phone.post("/api/v1/me/recovery")
            assert res.status_code == 201
            code = res.json()["code"]
            assert re.fullmatch(r"[A-Z2-7]{5}(-[A-Z2-7]{5}){3}", code)
            assert phone.get("/api/v1/me").json()["linked"]["recovery"] is True
            laptop = Browser(api)
            entered = laptop.post("/api/v1/auth/recovery", {"code": code.lower().replace("-", " ")})
            assert entered.status_code == 200 and entered.json()["id"] == account["id"]
            assert laptop.get("/api/v1/me").json()["id"] == account["id"]
            again = Browser(api).post("/api/v1/auth/recovery", {"code": code})
            assert again.status_code == 400
        row = sql(database_url, "select recovery_lookup, recovery_hash from garrafao.users")
        assert row == [(None, None)]

    def test_only_a_salted_hash_is_stored(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            code = browser.post("/api/v1/me/recovery").json()["code"]
        lookup, salt, digest = sql(
            database_url, "select recovery_lookup, recovery_salt, recovery_hash from garrafao.users"
        )[0]
        secret = code.replace("-", "")[5:]
        assert lookup == code[:5] and len(salt) == 16
        assert bytes(digest) not in (secret.encode(), hashlib.sha256(secret.encode()).digest())

    def test_wrong_code_is_400_and_brute_force_is_429(
        self, store: PostgresStore, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(recovery_module, "TRIES_PER_CLIENT", (3, 900))
        with account_api(store) as api:
            owner = Browser(api)
            owner.sign_up()
            code = owner.post("/api/v1/me/recovery").json()["code"]
            attacker = Browser(api)
            wrong = [attacker.post("/api/v1/auth/recovery", {"code": "AAAAA-BBBBB-CCCCC-DDDDD"}) for _ in range(3)]
            blocked = attacker.post("/api/v1/auth/recovery", {"code": code})
        assert [r.status_code for r in wrong] == [400, 400, 400]
        assert wrong[0].json() == {"error": recovery_module.RECOVERY_MESSAGES["invalid"]}
        assert blocked.status_code == 429 and int(blocked.headers["retry-after"]) >= 1

    @pytest.mark.parametrize("code", ["", "short", "A" * 65, "AAAAA-BBBBB-CCCCC-DDDD1!", "' OR 1=1 --"])
    def test_malformed_code_is_400(self, store: PostgresStore, code: str) -> None:
        with account_api(store) as api:
            assert Browser(api).post("/api/v1/auth/recovery", {"code": code}).status_code == 400

    def test_creating_a_code_needs_a_session_and_the_own_origin(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            assert Browser(api).post("/api/v1/me/recovery").status_code == 401
            browser = Browser(api)
            browser.sign_up()
            assert browser.post("/api/v1/me/recovery", origin="https://evil.test").status_code == 403


class TestGroupsOnTheAccount:
    def group(self, browser: Browser, name: str = "Turma") -> dict[str, Any]:
        res = browser.post("/api/v1/groups", {"name": name, "nickname": "Ale"})
        assert res.status_code == 201, res.text
        return res.json()

    def test_group_created_while_signed_in_follows_the_account(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            phone = Browser(api)
            phone.sign_up()
            code = self.group(phone)["group"]["code"]
            recovery = phone.post("/api/v1/me/recovery").json()["code"]
            laptop = Browser(api)
            laptop.post("/api/v1/auth/recovery", {"code": recovery})
            mine = laptop.get("/api/v1/me/groups")
            view = laptop.get(f"/api/v1/groups/{code}")
        assert [g["group"]["code"] for g in mine.json()["groups"]] == [code]
        assert view.status_code == 200 and view.json()["me"]["nickname"] == "Ale"

    def test_other_account_cannot_reach_the_group(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            owner = Browser(api)
            owner.sign_up()
            code = self.group(owner)["group"]["code"]
            intruder = Browser(api)
            intruder.sign_up()
            assert intruder.get(f"/api/v1/groups/{code}").status_code == 404
            assert intruder.get("/api/v1/me/groups").json() == {"groups": []}
            pick = intruder.request("PUT", f"/api/v1/groups/{code}/picks/401909317", {"side": "home"})
            assert pick.status_code == 404

    def test_invalid_bearer_never_falls_back_to_the_session(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            owner = Browser(api)
            owner.sign_up()
            code = self.group(owner)["group"]["code"]
            res = owner.get(f"/api/v1/groups/{code}", headers={"Authorization": "Bearer " + "A" * 43})
        assert res.status_code == 404

    def test_claim_links_device_tokens_only_with_the_right_token(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            device = Browser(api)
            joined = self.group(device)
            other = self.group(device, "Outro")
            taken_by_someone = Browser(api)
            taken_by_someone.sign_up()
            assert taken_by_someone.post(
                "/api/v1/me/groups/claim", {"items": [{"code": other["group"]["code"], "token": other["token"]}]}
            ).json()["claimed"] == [other["group"]["code"]]
            device.sign_up()
            items = [
                {"code": joined["group"]["code"], "token": joined["token"]},
                {"code": joined["group"]["code"], "token": "B" * 43},
                {"code": other["group"]["code"], "token": other["token"]},
                {"code": "../../x", "token": "x"},
            ]
            res = device.post("/api/v1/me/groups/claim", {"items": items})
            mine = device.get("/api/v1/me/groups").json()["groups"]
        assert res.status_code == 200
        assert res.json() == {"claimed": [joined["group"]["code"]], "skipped": 3}
        assert [g["group"]["code"] for g in mine] == [joined["group"]["code"]]

    @pytest.mark.parametrize(
        "body", [{}, {"items": []}, {"items": [{"code": "x"}]}, {"items": [{"code": "x", "token": "y"}] * 21}]
    )
    def test_malformed_claim_is_400(self, store: PostgresStore, body: object) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            assert browser.post("/api/v1/me/groups/claim", body).status_code == 400

    def test_claim_and_list_need_a_session(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            assert browser.get("/api/v1/me/groups").status_code == 401
            assert browser.post("/api/v1/me/groups/claim", {"items": [{"code": "x", "token": "y"}]}).status_code == 401

    def test_profile_counts_groups(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            self.group(browser)
            stats = browser.get("/api/v1/me").json()["stats"]
        assert stats == {"challengesPlayed": 0, "challengesSolved": 0, "groups": 1}


def test_site_origin_constant_matches_the_edge() -> None:
    assert SITE == "https://garrafao-app.vercel.app"
