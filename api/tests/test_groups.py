import hashlib
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from pydantic import TypeAdapter

from app import models
from app.espn import origin
from app.groups import service as groups
from app.groups.service import GROUP_MESSAGES
from app.groups.settle import game_row
from app.groups.tokens import CODE_PATTERN, TOKEN_PATTERN, bearer_hash
from app.normalize.summary import normalize_summary
from tests.support import FIXTURE_NOW, Api, MemoryStore, fixture_for, open_api, respond

SITE = {"Origin": "https://garrafao-app.vercel.app"}
PREGAME = "401909317"
PREGAME_START = datetime(2026, 11, 25, 22, 0, tzinfo=UTC)
FINISHED = "401909314"


def create(api: Api, name: str = "Os do grupo", nickname: str = "Ale") -> httpx.Response:
    return api.http.post("/api/v1/groups", json={"name": name, "nickname": nickname}, headers=SITE)


def join(api: Api, code: str, nickname: str) -> httpx.Response:
    return api.http.post(f"/api/v1/groups/{code}/join", json={"nickname": nickname}, headers=SITE)


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def view(api: Api, code: str, token: str, query: str = "") -> httpx.Response:
    return api.http.get(f"/api/v1/groups/{code}{query}", headers=bearer(token))


def pick(api: Api, code: str, token: str, game: str = PREGAME, side: str = "home") -> httpx.Response:
    return api.http.put(f"/api/v1/groups/{code}/picks/{game}", json={"side": side}, headers={**SITE, **bearer(token)})


def group_with_two(api: Api) -> tuple[str, str, str]:
    owner = create(api).json()
    friend = join(api, owner["group"]["code"], "Bia").json()
    return owner["group"]["code"], owner["token"], friend["token"]


class TestEntry:
    def test_create_returns_invite_member_and_token_once(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = create(api, "  Os   brabos  ", "Ale")
        body = res.json()
        assert res.status_code == 201
        assert res.headers["cache-control"] == "no-store"
        TypeAdapter(models.GroupJoined).validate_python(body)
        assert body["group"]["name"] == "Os brabos"
        assert CODE_PATTERN.fullmatch(body["group"]["code"]) and TOKEN_PATTERN.fullmatch(body["token"])
        stored = next(iter(memory.members.values()))[1]
        assert stored.token_hash == bearer_hash(f"Bearer {body['token']}")
        assert (
            body["token"].encode() not in stored.token_hash and len(stored.token_hash) == hashlib.sha256().digest_size
        )

    def test_join_by_invite(self) -> None:
        with open_api(store=MemoryStore()) as api:
            code = create(api).json()["group"]["code"]
            res = join(api, code, "Bia")
        assert res.status_code == 201
        assert res.json()["member"]["nickname"] == "Bia"

    def test_nickname_is_unique_per_group_ignoring_case(self) -> None:
        with open_api(store=MemoryStore()) as api:
            code = create(api, nickname="Ale").json()["group"]["code"]
            res = join(api, code, "ALE")
            assert res.status_code == 409
            assert res.json() == {"error": GROUP_MESSAGES["nicknameTaken"]}
            assert create(api, nickname="Ale").status_code == 201

    def test_group_is_limited_to_50_members(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(groups, "MAX_MEMBERS", 2)
        with open_api(store=MemoryStore()) as api:
            code = create(api).json()["group"]["code"]
            assert join(api, code, "Bia").status_code == 201
            res = join(api, code, "Caio")
        assert res.status_code == 409
        assert res.json() == {"error": GROUP_MESSAGES["full"]}

    def test_invite_collision_is_retried(self, monkeypatch: pytest.MonkeyPatch) -> None:
        codes = iter(["A" * 16, "A" * 16, "B" * 16])
        monkeypatch.setattr(groups, "new_code", lambda: next(codes))
        memory = MemoryStore(taken_codes={"A" * 16})
        with open_api(store=memory) as api:
            assert create(api).json()["group"]["code"] == "B" * 16

    @pytest.mark.parametrize("code", ["nao-existe-12345", "short", "..%2F..%2Fx", "a" * 16 + "%00", "' OR 1=1 --xxxxx"])
    def test_unknown_or_malformed_invite_is_404(self, code: str) -> None:
        with open_api(store=MemoryStore()) as api:
            assert join(api, code, "Bia").status_code == 404

    @pytest.mark.parametrize(
        ("name", "nickname", "message"),
        [
            ("", "Ale", "invalidName"),
            ("   ", "Ale", "invalidName"),
            ("x" * 41, "Ale", "invalidName"),
            ("<script>alert(1)</script>", "Ale", "invalidName"),
            ("Grupo", "", "invalidNickname"),
            ("Grupo", "y" * 25, "invalidNickname"),
            ("Grupo", "Ale'; DROP TABLE garrafao.members;--", "invalidNickname"),
            ("Grupo", "🏀", "invalidNickname"),
            ("Grupo", "a\u0000b", "invalidNickname"),
        ],
    )
    def test_labels_are_validated(self, name: str, nickname: str, message: str) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = create(api, name, nickname)
        assert res.status_code == 400
        assert res.json() == {"error": GROUP_MESSAGES[message]}
        assert memory.groups == {}

    @pytest.mark.parametrize(
        "body", [{}, {"name": "G"}, {"name": "G", "nickname": "A", "admin": True}, [], {"name": 1}]
    )
    def test_malformed_body_is_400(self, body: Any) -> None:
        with open_api(store=MemoryStore()) as api:
            res = api.http.post("/api/v1/groups", json=body, headers=SITE)
        assert res.status_code == 400
        assert res.json() == {"error": "Dados inválidos: confira os campos enviados."}

    def test_without_database_is_503(self, api: Api) -> None:
        assert create(api).status_code == 503

    def test_creation_needs_the_own_site(self) -> None:
        with open_api(store=MemoryStore()) as api:
            res = api.http.post(
                "/api/v1/groups", json={"name": "G", "nickname": "A"}, headers={"Origin": "https://evil.test"}
            )
        assert res.status_code == 403

    def test_creation_is_rate_limited(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(groups, "CREATE_PER_CLIENT", (2, 3600))
        with open_api(store=MemoryStore()) as api:
            statuses = [create(api).status_code for _ in range(3)]
            last = create(api)
        assert statuses == [201, 201, 429]
        assert int(last.headers["retry-after"]) >= 1


class TestAccess:
    def test_member_sees_group_ranking_and_games_of_the_day(self) -> None:
        with open_api(store=MemoryStore()) as api:
            code, token, _ = group_with_two(api)
            res = view(api, code, token)
        body = res.json()
        assert res.status_code == 200
        assert res.headers["cache-control"] == "private, no-store"
        TypeAdapter(models.GroupView).validate_python(body)
        assert body["me"]["nickname"] == "Ale"
        assert [m["nickname"] for m in body["members"]] == ["Ale", "Bia"]
        assert body["date"] == "20261125"
        assert len(body["games"]) == 9
        assert all(entry["picks"] is None and entry["locked"] is False for entry in body["games"])

    @pytest.mark.parametrize(
        "authorization",
        [
            None,
            "",
            "Bearer",
            "Bearer x",
            "Basic abc",
            "Bearer " + "A" * 43,
            "Bearer " + "A" * 44,
            "bearer " + "A" * 43,
            "Bearer ../../../../etc/passwd/xxxxxxxxxxxxxxxxxxxxxxxxx",
        ],
    )
    def test_wrong_or_missing_token_is_404_without_revealing_the_group(self, authorization: str | None) -> None:
        with open_api(store=MemoryStore()) as api:
            code, _, _ = group_with_two(api)
            headers = {} if authorization is None else {"Authorization": authorization}
            res = api.http.get(f"/api/v1/groups/{code}", headers=headers)
            missing = api.http.get("/api/v1/groups/naoexiste123456", headers=headers)
        assert res.status_code == 404 and missing.status_code == 404
        assert res.json() == missing.json() == {"error": "Não encontrado"}

    def test_member_of_another_group_cannot_read_write_or_leave(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            code_a, token_a, _ = group_with_two(api)
            code_b = create(api, "Outro", "Caio").json()["group"]["code"]
            assert view(api, code_b, token_a).status_code == 404
            assert pick(api, code_b, token_a).status_code == 404
            leave = api.http.delete(f"/api/v1/groups/{code_b}/members/me", headers={**SITE, **bearer(token_a)})
            assert leave.status_code == 404
            assert view(api, code_a, token_a).status_code == 200
        assert memory.picks == {}

    def test_invalid_date_and_extra_parameters_are_400(self) -> None:
        with open_api(store=MemoryStore()) as api:
            code, token, _ = group_with_two(api)
            assert view(api, code, token, "?date=2026-11-25").status_code == 400
            assert view(api, code, token, "?date=20261125&member=1").status_code == 400
            assert view(api, code, token, "?date=20261124").json()["date"] == "20261124"

    def test_source_down_keeps_ranking_and_reports_no_games(self) -> None:
        with open_api(lambda url: respond(500) if "/scoreboard" in url else None, store=MemoryStore()) as api:
            code, token, _ = group_with_two(api)
            res = view(api, code, token)
        assert res.status_code == 200
        assert res.json()["games"] is None
        assert len(res.json()["ranking"]) == 2


class TestPicks:
    def test_pick_before_kickoff_is_private_until_the_game_starts(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            code, owner, friend = group_with_two(api)
            res = pick(api, code, owner, side="home")
            assert res.status_code == 200
            assert res.json() == {"gameId": PREGAME, "side": "home"}
            assert pick(api, code, friend, side="away").status_code == 200
            before = next(e for e in view(api, code, owner).json()["games"] if e["game"]["id"] == PREGAME)
            assert (before["myPick"], before["picks"], before["locked"]) == ("home", None, False)
            api.clock[0] = PREGAME_START
            after = next(e for e in view(api, code, owner).json()["games"] if e["game"]["id"] == PREGAME)
        assert after["locked"] is True
        assert sorted((p["nickname"], p["side"]) for p in after["picks"]) == [("Ale", "home"), ("Bia", "away")]
        assert memory.games[PREGAME].start_at == PREGAME_START

    def test_changing_the_pick_before_kickoff(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            code, owner, _ = group_with_two(api)
            pick(api, code, owner, side="home")
            api.clock[0] = FIXTURE_NOW + timedelta(minutes=5)
            pick(api, code, owner, side="away")
        assert list(memory.picks.values()) == ["away"]

    def test_pick_at_or_after_kickoff_is_409(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory, now=PREGAME_START) as api:
            code, owner, _ = group_with_two(api)
            res = pick(api, code, owner)
            assert res.status_code == 409
            assert res.json() == {"error": GROUP_MESSAGES["closed"]}
            assert pick(api, code, owner, game=FINISHED).status_code == 409
        assert memory.picks == {}

    def test_live_game_is_closed_even_before_the_scheduled_time(self) -> None:
        live = fixture_for(origin.summary(PREGAME))
        live["header"]["competitions"][0]["status"] = {"type": {"name": "STATUS_IN_PROGRESS", "state": "in"}}
        with open_api(
            lambda url: respond(200, live) if url == origin.summary(PREGAME) else None, store=MemoryStore()
        ) as api:
            code, owner, _ = group_with_two(api)
            assert pick(api, code, owner).status_code == 409

    @pytest.mark.parametrize(
        ("game", "status"),
        [("abc", 400), ("0123", 400), ("1%00", 400), ("1;DROP", 400), ("1234567890123", 400), ("..%2F1", 404)],
    )
    def test_invalid_game_id_never_reaches_the_origin(self, game: str, status: int) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            code, owner, _ = group_with_two(api)
            assert pick(api, code, owner, game=game).status_code == status
            assert not any("/summary" in url for url in api.origin.calls)
        assert memory.picks == {}

    @pytest.mark.parametrize("side", ["draw", "HOME", "", "home'"])
    def test_invalid_side_is_400(self, side: str) -> None:
        with open_api(store=MemoryStore()) as api:
            code, owner, _ = group_with_two(api)
            assert pick(api, code, owner, side=side).status_code == 400

    def test_unknown_game_is_404_and_source_down_is_502(self) -> None:
        with open_api(lambda url: respond(404) if "/summary" in url else None, store=MemoryStore()) as api:
            code, owner, _ = group_with_two(api)
            assert pick(api, code, owner).status_code == 404
        with open_api(lambda url: respond(500) if "/summary" in url else None, store=MemoryStore()) as api:
            code, owner, _ = group_with_two(api)
            res = pick(api, code, owner)
            assert res.status_code == 502 and "espn" not in res.text.lower()

    def test_picks_are_rate_limited_per_member(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(groups, "PICKS_PER_MEMBER", (1, 60))
        with open_api(store=MemoryStore()) as api:
            code, owner, _ = group_with_two(api)
            assert pick(api, code, owner).status_code == 200
            assert pick(api, code, owner, side="away").status_code == 429

    def test_pick_needs_the_own_site(self) -> None:
        with open_api(store=MemoryStore()) as api:
            code, owner, _ = group_with_two(api)
            res = api.http.put(f"/api/v1/groups/{code}/picks/{PREGAME}", json={"side": "home"}, headers=bearer(owner))
        assert res.status_code == 403


class TestLeave:
    def test_leaving_removes_member_and_picks_and_empty_group(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            code, owner, friend = group_with_two(api)
            pick(api, code, friend)
            res = api.http.delete(f"/api/v1/groups/{code}/members/me", headers={**SITE, **bearer(friend)})
            assert res.status_code == 204
            assert res.headers["cache-control"] == "no-store"
            assert view(api, code, friend).status_code == 404
            assert memory.picks == {}
            api.http.delete(f"/api/v1/groups/{code}/members/me", headers={**SITE, **bearer(owner)})
        assert memory.groups == {}


def seed_finished_pick(memory: MemoryStore, member_id: int, side: str, game_id: str = FINISHED) -> None:
    game = normalize_summary(fixture_for(origin.summary(FINISHED)))["game"]
    memory.games[game_id] = game_row({**game, "id": game_id, "status": "scheduled"})
    memory.picks[(member_id, game_id)] = side


class TestSettlement:
    def test_viewing_the_group_settles_finished_games_and_scores(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            code, owner, _ = group_with_two(api)
            ids = sorted(memory.members)
            seed_finished_pick(memory, ids[0], "away")
            seed_finished_pick(memory, ids[1], "home")
            ranking = view(api, code, owner).json()["ranking"]
        assert memory.games[FINISHED].winner == "away" and memory.games[FINISHED].settled_at == FIXTURE_NOW
        assert [(r["member"]["nickname"], r["points"], r["hits"], r["picks"]) for r in ranking] == [
            ("Ale", 1, 1, 1),
            ("Bia", 0, 0, 1),
        ]

    def test_canceled_game_closes_without_points_and_postponed_waits(self) -> None:
        def status(name: str) -> dict[str, Any]:
            raw = fixture_for(origin.summary(FINISHED))
            raw["header"]["competitions"][0]["status"] = {"type": {"name": name, "state": "post"}}
            return raw

        for name, settled in (("STATUS_CANCELED", True), ("STATUS_POSTPONED", False)):
            memory = MemoryStore()
            body = status(name)
            with open_api(lambda url, b=body: respond(200, b) if "/summary" in url else None, store=memory) as api:
                code, owner, _ = group_with_two(api)
                seed_finished_pick(memory, min(memory.members), "away")
                ranking = view(api, code, owner).json()["ranking"]
            assert (memory.games[FINISHED].settled_at is not None) is settled
            assert memory.games[FINISHED].winner is None
            assert ranking[0]["points"] == 0

    def test_games_are_not_queried_while_they_are_probably_still_being_played(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory, now=PREGAME_START + timedelta(hours=1)) as api:
            code, owner, _ = group_with_two(api)
            game = normalize_summary(fixture_for(origin.summary(PREGAME)))["game"]
            memory.games[PREGAME] = game_row(game)
            memory.picks[(min(memory.members), PREGAME)] = "home"
            view(api, code, owner)
            summaries = [url for url in api.origin.calls if "/summary" in url]
        assert summaries == []
