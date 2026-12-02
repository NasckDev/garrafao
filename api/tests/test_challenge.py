"""'Quem é o cara?' no servidor: resposta escondida, uma partida por dia, pistas iguais às do front e rankings."""

from datetime import date, timedelta
from typing import Any
from uuid import UUID

import psycopg
import pytest
from pydantic import TypeAdapter

from app import models
from app.challenge import players as challenge_players
from app.challenge.players import CHALLENGE_IDS, answer_for, clues, hint_list
from app.challenge.service import CHALLENGE_MESSAGES, season_of
from app.espn import origin
from app.normalize.athlete import normalize_athlete
from app.store import PostgresStore
from tests.accounts_support import Browser, account_api
from tests.support import FIXTURE_NOW, Api, fixture_for

DAY = "2026-11-25"


@pytest.fixture(autouse=True)
def secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CHALLENGE_SECRET", "segredo-de-teste")


def answer() -> str:
    return answer_for(DAY)


def wrong(count: int) -> list[str]:
    return [pid for pid in CHALLENGE_IDS if pid != answer()][:count]


def guess(browser: Browser, player_id: str) -> Any:
    return browser.post("/api/v1/challenge/guess", {"playerId": player_id})


def player(**fields: Any) -> dict[str, Any]:
    base = {"id": "1", "name": "A B", "last": "B", "teamAbbr": "BOS", "posAbbr": "PG", "posGroup": "G"}
    base.update({"posName": "Armador", "heightIn": 75, "age": 25, "jersey": "7", "headshot": None})
    return {**base, **fields}


class TestRules:
    def test_answer_depends_on_the_secret_and_the_day(self, monkeypatch: pytest.MonkeyPatch) -> None:
        days = [(date(2026, 11, 1) + timedelta(days=i)).isoformat() for i in range(60)]
        first = [answer_for(day) for day in days]
        assert len(set(first)) > 10 and all(pid in CHALLENGE_IDS for pid in first)
        monkeypatch.setenv("CHALLENGE_SECRET", "outro-segredo")
        assert [answer_for(day) for day in days] != first

    def test_clues_match_the_front(self) -> None:
        target = player(teamAbbr="BOS", posAbbr="PG", heightIn=75, age=25, jersey="7")
        same = clues(target, target)
        assert [c["mark"] for c in same] == ["hit"] * 6
        near = clues(player(teamAbbr="MIA", posAbbr="SG", heightIn=77, age=23, jersey="9"), target)
        assert [(c["label"], c["mark"], c["arrow"]) for c in near] == [
            ("Time", "miss", ""),
            ("Conf.", "hit", ""),
            ("Posição", "near", ""),
            ("Altura", "near", "↓"),
            ("Idade", "near", "↑"),
            ("Camisa", "near", "↓"),
        ]
        far = clues(player(teamAbbr="LAL", posAbbr="C", posGroup="C", heightIn=84, age=35, jersey=None), target)
        assert [c["mark"] for c in far] == ["miss"] * 6
        assert near[3]["value"] == "1,96"

    def test_hints_go_from_vague_to_strong(self) -> None:
        assert hint_list(player(last="Curry", jersey="30")) == [
            "Joga no Leste.",
            "Joga de armador.",
            "Tem 25 anos.",
            "Usa a camisa 30.",
            "O sobrenome começa com C.",
        ]

    def test_season_runs_september_to_august(self) -> None:
        assert season_of(date(2026, 11, 25)) == (2027, date(2026, 9, 1), date(2027, 8, 31))
        assert season_of(date(2027, 8, 31))[0] == 2027 and season_of(date(2027, 9, 1))[0] == 2028

    def test_list_is_the_front_list(self) -> None:
        assert len(challenge_players.CHALLENGE_IDS) == 25 and len(set(CHALLENGE_IDS)) == 25


class TestToday:
    def test_today_never_reveals_the_answer(self, api: Api) -> None:
        athlete = normalize_athlete(fixture_for(origin.athlete(answer())))
        assert athlete is not None
        res = api.get("/api/v1/challenge/today")
        body = res.json()
        TypeAdapter(models.ChallengeToday).validate_python(body)
        assert body["day"] == DAY and body["maxGuesses"] == 8 and body["status"] is None
        assert len(body["hints"]) == 1 and body["hintsAvailable"] == 5
        assert sorted(body["playerIds"]) == sorted(CHALLENGE_IDS)
        assert res.headers["cache-control"] == "private, no-store"
        assert athlete["name"] not in res.text and athlete["last"] not in res.text
        assert "answer" not in res.text

    def test_source_down_is_502(self) -> None:
        from tests.support import open_api, respond

        with open_api(lambda url: respond(500)) as down:
            assert down.get("/api/v1/challenge/today").status_code == 502


@pytest.mark.usefixtures("database_url")
class TestPlaying:
    def test_guess_needs_a_session(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            res = guess(Browser(api), answer())
        assert res.status_code == 401

    @pytest.mark.parametrize("player_id", ["999", "../1", "' OR 1=1", "", "1" * 13])
    def test_player_outside_the_challenge_is_400(self, store: PostgresStore, player_id: str) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            res = guess(browser, player_id)
        assert res.status_code == 400

    def test_wrong_then_right_reveals_and_records(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            assert browser.get("/api/v1/challenge/today").json()["status"]["left"] == 8
            api.clock[0] = FIXTURE_NOW + timedelta(seconds=30)
            miss = guess(browser, wrong(1)[0])
            assert miss.status_code == 200
            TypeAdapter(models.GuessResult).validate_python(miss.json())
            assert miss.json()["status"]["answer"] is None and miss.json()["status"]["left"] == 7
            assert answer() not in miss.text.replace(f'"{wrong(1)[0]}"', "")
            api.clock[0] = FIXTURE_NOW + timedelta(seconds=75)
            hit = guess(browser, answer())
            status = hit.json()["status"]
            assert status["solved"] and status["over"] and status["answer"]["id"] == answer()
            assert [c["mark"] for c in hit.json()["clues"]] == ["hit"] * 6
            again = guess(browser, wrong(2)[1])
            assert again.status_code == 409
            assert again.json() == {"error": CHALLENGE_MESSAGES["over"]}
            today = browser.get("/api/v1/challenge/today").json()["status"]
            assert today["over"] and today["answer"]["id"] == answer() and len(today["guesses"]) == 2
        with psycopg.connect(database_url) as conn:
            row = conn.execute("select guesses, solved, ms from garrafao.challenge_results").fetchone()
        assert row == (2, True, 75_000)

    def test_eight_misses_end_the_day(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            results = [guess(browser, pid) for pid in wrong(8)]
            ninth = guess(browser, answer())
        assert [r.status_code for r in results] == [200] * 8
        final = results[-1].json()["status"]
        assert final["over"] and not final["solved"] and final["left"] == 0 and final["answer"]["id"] == answer()
        assert ninth.status_code == 409

    def test_repeated_player_is_409_and_does_not_count(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            first = wrong(1)[0]
            guess(browser, first)
            res = guess(browser, first)
            left = browser.get("/api/v1/challenge/today").json()["status"]["left"]
        assert res.status_code == 409 and res.json() == {"error": CHALLENGE_MESSAGES["repeated"]}
        assert left == 7

    def test_one_game_per_account_per_day_even_on_another_device(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            phone = Browser(api)
            phone.sign_up()
            guess(phone, answer())
            code = phone.post("/api/v1/me/recovery").json()["code"]
            laptop = Browser(api)
            laptop.post("/api/v1/auth/recovery", {"code": code})
            assert guess(laptop, wrong(1)[0]).status_code == 409
            api.clock[0] = FIXTURE_NOW + timedelta(days=1)
            assert guess(laptop, CHALLENGE_IDS[0]).status_code == 200

    def test_hints_open_one_at_a_time_until_the_end(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            opened = [len(browser.post("/api/v1/challenge/hint").json()["status"]["hints"]) for _ in range(6)]
            assert browser.post("/api/v1/challenge/hint", origin="https://evil.test").status_code == 403
            guess(browser, answer())
            after = browser.post("/api/v1/challenge/hint")
        assert opened == [2, 3, 4, 5, 5, 5]
        assert after.status_code == 409

    def test_guess_from_another_origin_is_403(self, store: PostgresStore) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            browser.sign_up()
            res = browser.post("/api/v1/challenge/guess", {"playerId": answer()}, origin="https://evil.test")
        assert res.status_code == 403


def finish(database_url: str, user_id: str, day: str, guesses: int, solved: bool, ms: int) -> None:
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(
            "insert into garrafao.challenge_results (user_id, day, guesses, solved, ms) values (%s, %s, %s, %s, %s)",
            (UUID(user_id), day, guesses, solved, ms),
        )


class TestLeaderboards:
    def test_day_ranking_by_fewest_guesses_then_time(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            people = [Browser(api) for _ in range(4)]
            accounts = [p.sign_up() for p in people]
            finish(database_url, accounts[0]["id"], DAY, 3, True, 90_000)
            finish(database_url, accounts[1]["id"], DAY, 2, True, 120_000)
            finish(database_url, accounts[2]["id"], DAY, 3, True, 40_000)
            finish(database_url, accounts[3]["id"], DAY, 8, False, 10_000)
            board = people[0].get("/api/v1/challenge/leaderboard").json()
            loser = people[3].get(f"/api/v1/challenge/leaderboard?day={DAY}").json()
            anonymous = Browser(api).get("/api/v1/challenge/leaderboard").json()
        TypeAdapter(models.DayLeaderboard).validate_python(board)
        assert [e["display"] for e in board["entries"]] == [accounts[i]["display"] for i in (1, 2, 0)]
        assert [e["rank"] for e in board["entries"]] == [1, 2, 3]
        assert board["me"] == {"rank": 3, "display": accounts[0]["display"], "guesses": 3, "ms": 90_000}
        assert loser["me"] is None and anonymous["me"] is None
        assert all(set(e) == {"rank", "display", "guesses", "ms"} for e in board["entries"])

    def test_season_points_streak_and_record(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            alice, bob = Browser(api), Browser(api)
            a, b = alice.sign_up(), bob.sign_up()
            for offset, guesses in ((0, 2), (1, 3), (3, 1), (4, 4), (5, 1)):
                finish(
                    database_url, a["id"], (date(2026, 11, 25) - timedelta(days=offset)).isoformat(), guesses, True, 1
                )
            for offset in range(10, 16):
                finish(database_url, b["id"], (date(2026, 11, 25) - timedelta(days=offset)).isoformat(), 4, True, 1)
            finish(database_url, b["id"], "2026-08-31", 1, True, 1)
            board = alice.get("/api/v1/challenge/leaderboard?scope=season").json()
        TypeAdapter(models.SeasonLeaderboard).validate_python(board)
        assert board["season"] == 2027
        rows = {e["display"]: (e["points"], e["solved"], e["streak"], e["best"]) for e in board["entries"]}
        assert rows[a["display"]] == (7 + 6 + 8 + 5 + 8, 5, 2, 3)
        assert rows[b["display"]] == (6 * 5, 6, 0, 6)
        assert [e["display"] for e in board["entries"]] == [a["display"], b["display"]]
        assert board["me"]["rank"] == 1

    @pytest.mark.parametrize(
        "query",
        ["?day=2026-13-01", "?day=25/11/2026", "?day=2026-11-26", "?day=2025-12-31", "?scope=all", "?day=x&user=1"],
    )
    def test_invalid_leaderboard_query_is_400(self, store: PostgresStore, query: str) -> None:
        with account_api(store) as api:
            assert Browser(api).get(f"/api/v1/challenge/leaderboard{query}").status_code == 400

    def test_profile_counts_challenges(self, store: PostgresStore, database_url: str) -> None:
        with account_api(store) as api:
            browser = Browser(api)
            account = browser.sign_up()
            finish(database_url, account["id"], "2026-11-24", 3, True, 1)
            finish(database_url, account["id"], DAY, 8, False, 1)
            stats = browser.get("/api/v1/me").json()["stats"]
        assert stats == {"challengesPlayed": 2, "challengesSolved": 1, "groups": 0}
