"""Estado do aparelho salvo na conta: normalização, limites, outro aparelho, IDOR e escrita protegida."""

from datetime import timedelta
from typing import Any

import pytest
from pydantic import TypeAdapter

from app import models
from app.accounts import state as state_module
from app.accounts.state import InvalidState, normalize_state
from app.store import PostgresStore
from tests.accounts_support import Browser, account_api
from tests.support import FIXTURE_NOW, Api

FULL = {
    "teams": ["LAL", "BOS"],
    "players": ["4278073", "3975"],
    "theme": "dark",
    "votes": {"401909317": "home", "401909318": "away"},
    "streak": {"current": 3, "best": 9, "lastDay": "2026-11-25"},
    "daily": {"2026-11-25": {"votes": 2, "challenge": True, "picks": 1}},
    "flags": {"intro": True, "skipTeam": False, "pushAsked": True},
}


def put(browser: Browser, state: Any, **kwargs: Any) -> Any:
    return browser.request("PUT", "/api/v1/me/state", {"state": state}, **kwargs)


class TestNormalization:
    def test_full_state_round_trips(self) -> None:
        assert normalize_state(FULL) == FULL

    def test_unknown_keys_are_ignored_and_missing_fields_stay_out(self) -> None:
        assert normalize_state({"theme": "light", "group": "x", "__proto__": {}}) == {"theme": "light"}
        assert normalize_state({}) == {}

    def test_teams_keep_order_drop_invalid_and_convert_espn_abbreviations(self) -> None:
        raw = ["GS", "LAL", "gsw", "XYZ", 7, None, "lal", "NY", "UTAH", "' OR 1=1", "LAL" * 10]
        assert normalize_state({"teams": raw})["teams"] == ["GSW", "LAL", "NYK", "UTA"]

    def test_lists_are_cut_to_their_limits(self) -> None:
        teams = sorted(state_module.TEAMS) * 2
        players = [str(1000 + i) for i in range(150)]
        normalized = normalize_state({"teams": teams, "players": players})
        assert normalized["teams"] == sorted(state_module.TEAMS)
        assert normalized["players"] == players[:100]

    def test_players_accept_only_espn_ids(self) -> None:
        raw = ["3975", "0123", "1234567890123", "12a", "../1", "", 3975, "3975"]
        assert normalize_state({"players": raw})["players"] == ["3975"]

    def test_votes_keep_the_500_highest_game_ids(self) -> None:
        votes = {str(400_000_000 + i): "home" for i in range(600)}
        votes.update({"x1": "home", "401": "draw", "402": "HOME"})
        kept = normalize_state({"votes": votes})["votes"]
        assert len(kept) == 500 and min(int(k) for k in kept) == 400_000_100

    def test_daily_keeps_the_400_most_recent_valid_days(self) -> None:
        days = {(FIXTURE_NOW.date() - timedelta(days=i)).isoformat(): {"votes": 1} for i in range(450)}
        days["2026-02-30"] = {"votes": 1}
        days["ontem"] = {"votes": 1}
        kept = normalize_state({"daily": days})["daily"]
        assert len(kept) == 400 and max(kept) == "2026-11-25"
        assert kept["2026-11-25"] == {"votes": 1, "challenge": False, "picks": 0}

    def test_streak_clamps_counts_and_drops_bad_days(self) -> None:
        streak = normalize_state({"streak": {"current": -5, "best": 99_999, "lastDay": "2026-13-01"}})["streak"]
        assert streak == {"current": 0, "best": 10_000, "lastDay": None}

    def test_unknown_theme_is_dropped(self) -> None:
        assert normalize_state({"theme": "neon"}) == {}

    @pytest.mark.parametrize(
        "raw",
        [
            [],
            "estado",
            {"teams": "LAL"},
            {"players": {"a": 1}},
            {"theme": 1},
            {"votes": ["401"]},
            {"streak": []},
            {"streak": {"current": "3"}},
            {"streak": {"best": 1.5}},
            {"streak": {"current": True}},
            {"streak": {"lastDay": 20261125}},
            {"daily": []},
            {"daily": {"2026-11-25": []}},
            {"daily": {"2026-11-25": {"votes": "2"}}},
            {"daily": {"2026-11-25": {"challenge": 1}}},
            {"flags": []},
            {"flags": {"intro": "sim"}},
        ],
    )
    def test_wrong_types_are_rejected(self, raw: Any) -> None:
        with pytest.raises(InvalidState):
            normalize_state(raw)


class TestEndpoints:
    def test_state_is_saved_and_follows_the_account_to_another_device(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            phone = Browser(api)
            phone.sign_up()
            empty = phone.get("/api/v1/me/state")
            assert empty.status_code == 200 and empty.json() == {"state": None, "updatedAt": None}
            saved = put(phone, {**FULL, "teams": ["GS", "LAL", "XYZ"], "unknown": 1})
            assert saved.status_code == 200
            TypeAdapter(models.StateResponse).validate_python(saved.json())
            assert saved.json() == {
                "state": {**FULL, "teams": ["GSW", "LAL"]},
                "updatedAt": "2026-11-25T20:00:00.000Z",
            }
            assert saved.headers["cache-control"] == "no-store"
            code = phone.post("/api/v1/me/recovery").json()["code"]
            laptop = Browser(api)
            laptop.post("/api/v1/auth/recovery", {"code": code})
            read = laptop.get("/api/v1/me/state")
        assert read.json() == saved.json()
        assert read.headers["cache-control"] == "private, no-store"

    def test_put_replaces_the_whole_state(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            put(browser, FULL)
            api.clock[0] = FIXTURE_NOW + timedelta(minutes=5)
            second = put(browser, {"theme": "light"})
            read = browser.get("/api/v1/me/state").json()
        assert second.json() == {"state": {"theme": "light"}, "updatedAt": "2026-11-25T20:05:00.000Z"}
        assert read == second.json()

    def test_other_account_never_sees_this_state(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            owner = Browser(api)
            owner.sign_up()
            put(owner, FULL)
            other = Browser(api)
            other.sign_up()
            assert other.get("/api/v1/me/state").json() == {"state": None, "updatedAt": None}
            put(other, {"theme": "light"})
            assert owner.get("/api/v1/me/state").json()["state"] == FULL
            for query in ("?user=1", "?user_id=x", "?id=1"):
                assert other.get(f"/api/v1/me/state{query}").status_code == 400

    @pytest.mark.parametrize("cookie", [None, "A" * 43, "naoehtoken"])
    def test_without_a_valid_session_is_401(self, store: PostgresStore, cookie: str | None) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            if cookie is not None:
                browser.cookies["gsid"] = cookie
            assert browser.get("/api/v1/me/state").status_code == 401
            assert put(browser, FULL).status_code == 401

    @pytest.mark.parametrize("origin", [None, "https://evil.test", "https://garrafao-app.vercel.app.evil.test"])
    def test_write_from_another_origin_is_403(self, store: PostgresStore, origin: str | None) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            headers = {"Origin": origin} if origin else {}
            res = put(browser, FULL, headers=headers, origin=False)
            assert res.status_code == 403
            assert browser.get("/api/v1/me/state").json()["state"] is None

    def test_body_over_48kb_is_413(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            big = {"players": [str(10**11 + i) for i in range(4000)]}
            res = put(browser, big)
            assert res.status_code == 413
            assert browser.get("/api/v1/me/state").json()["state"] is None

    def test_body_under_48kb_with_cut_lists_is_accepted(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            res = put(browser, {"players": [str(10**11 + i) for i in range(900)], "teams": ["LAL"] * 40})
        assert res.status_code == 200
        assert len(res.json()["state"]["players"]) == 100 and res.json()["state"]["teams"] == ["LAL"]

    @pytest.mark.parametrize("body", [{"state": "x"}, {"state": []}, {"state": None}, {}, {"estado": {}}, []])
    def test_malformed_body_is_400(self, store: PostgresStore, body: Any) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            res = browser.request("PUT", "/api/v1/me/state", body)
        assert res.status_code == 400

    def test_wrong_field_type_is_400_and_nothing_is_saved(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            res = put(browser, {**FULL, "streak": {"current": "3"}})
            assert res.status_code == 400
            assert res.json() == {"error": state_module.STATE_MESSAGES["invalid"]}
            assert browser.get("/api/v1/me/state").json()["state"] is None

    def test_writes_are_limited_to_60_a_minute(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            statuses = [put(browser, {"theme": "dark"}).status_code for _ in range(61)]
            last = put(browser, {"theme": "dark"})
            api.clock[0] = FIXTURE_NOW + timedelta(minutes=1)
            later = put(browser, {"theme": "light"})
        assert statuses[:60] == [200] * 60 and statuses[60] == 429
        assert int(last.headers["retry-after"]) >= 1
        assert later.status_code == 200

    def test_without_database_is_503(self, api: Api) -> None:
        assert Browser(api).get("/api/v1/me/state").status_code == 503

    def test_state_is_deleted_with_the_account(self, store: PostgresStore, database_url: str) -> None:
        import psycopg

        with account_api(store) as api:
            browser = Browser(api)
            account = browser.sign_up()
            put(browser, FULL)
        with psycopg.connect(database_url, autocommit=True) as conn:
            conn.execute("delete from garrafao.users where id = %s", (account["id"],))
            assert conn.execute("select count(*) from garrafao.user_state").fetchone() == (0,)
