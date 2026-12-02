from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest

from app import polls
from app.polls import POLL_MESSAGES
from tests.support import FIXTURE_NOW, Api, MemoryStore, open_api, respond

SITE = {"Origin": "https://garrafao-app.vercel.app"}
PREGAME = "401909317"
FINISHED = "401909314"
DEVICE = "6f1c1e9a-1d2b-4c3d-8e4f-5a6b7c8d9e0f"
OTHER = "0b7d5f4e-3c2a-4b1d-9e8f-7a6b5c4d3e2f"


def vote(api: Api, game: str = PREGAME, side: str = "home", device: str = DEVICE) -> httpx.Response:
    return api.http.post(f"/api/v1/polls/{game}", json={"side": side, "device": device}, headers=SITE)


class TestCounts:
    def test_without_database_counts_are_zero(self, api: Api) -> None:
        res = api.get(f"/api/v1/polls/{PREGAME}")
        assert res.status_code == 200
        assert res.json() == {"gameId": PREGAME, "home": 0, "away": 0, "total": 0}
        assert res.headers["cache-control"] == "public, max-age=0, s-maxage=10, stale-while-revalidate=30"

    def test_counts_come_from_the_database(self) -> None:
        memory = MemoryStore(votes={(PREGAME, DEVICE): "home", (PREGAME, OTHER): "away", ("1", "x"): "home"})
        with open_api(store=memory) as api:
            assert api.get(f"/api/v1/polls/{PREGAME}").json() == {"gameId": PREGAME, "home": 1, "away": 1, "total": 2}

    def test_database_down_is_503_without_detail(self) -> None:
        with open_api(store=MemoryStore(broken=True)) as api:
            res = api.get(f"/api/v1/polls/{PREGAME}")
            assert res.status_code == 503
            assert res.json() == {"error": POLL_MESSAGES["unavailable"]}
            assert api.logs == ["[api/v1] poll counts failed: ConnectionError"]

    @pytest.mark.parametrize("game", ["abc", "0123", "1%00", "1%27%20OR%20%271%27=%271", "1234567890123", "-1"])
    def test_game_id_is_validated(self, api: Api, game: str) -> None:
        res = api.get(f"/api/v1/polls/{game}")
        assert res.status_code == 400
        assert res.json() == {"error": "Identificador inválido: gameId"}

    def test_query_parameters_are_refused(self, api: Api) -> None:
        assert api.get(f"/api/v1/polls/{PREGAME}?x=1").status_code == 400


class TestVoting:
    def test_without_database_vote_is_503(self, api: Api) -> None:
        res = vote(api)
        assert res.status_code == 503
        assert res.headers["cache-control"] == "no-store"

    def test_vote_before_the_game_and_change_side_later(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = vote(api)
            assert res.status_code == 200
            assert res.json() == {"gameId": PREGAME, "home": 1, "away": 0, "total": 1}
            assert res.headers["cache-control"] == "no-store"
            api.clock[0] = FIXTURE_NOW + timedelta(seconds=3)
            assert vote(api, side="away").json() == {"gameId": PREGAME, "home": 0, "away": 1, "total": 1}
            assert vote(api, device=OTHER, side="away").json()["total"] == 2
        assert memory.votes == {(PREGAME, DEVICE): "away", (PREGAME, OTHER): "away"}

    def test_device_is_stored_normalized(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            assert vote(api, device=DEVICE.upper()).status_code == 200
        assert list(memory.votes) == [(PREGAME, DEVICE)]

    def test_game_already_started_is_409(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = vote(api, game=FINISHED)
            assert res.status_code == 409
            assert res.json() == {"error": POLL_MESSAGES["closed"]}
        assert memory.votes == {}

    def test_unknown_game_is_404_and_origin_down_is_502(self) -> None:
        with open_api(lambda url: respond(404), store=MemoryStore()) as api:
            assert vote(api).status_code == 404
        with open_api(lambda url: respond(500), store=MemoryStore()) as api:
            res = vote(api)
            assert res.status_code == 502
            assert "espn" not in res.text.lower()

    @pytest.mark.parametrize(
        "body",
        [
            {"side": "draw", "device": DEVICE},
            {"side": "home", "device": "not-a-uuid"},
            {"side": "home", "device": "' OR 1=1 --"},
            {"side": "home"},
            {"device": DEVICE},
            {"side": "home", "device": DEVICE, "admin": True},
            {"side": ["home"], "device": DEVICE},
            [],
            "home",
        ],
    )
    def test_invalid_ballot_is_400(self, body: Any) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = api.http.post(f"/api/v1/polls/{PREGAME}", json=body, headers=SITE)
            assert res.status_code == 400
            assert res.json() == {"error": POLL_MESSAGES["invalidVote"]}
        assert memory.votes == {}

    def test_malformed_json_is_400(self) -> None:
        with open_api(store=MemoryStore()) as api:
            headers = {**SITE, "Content-Type": "application/json"}
            res = api.http.post(f"/api/v1/polls/{PREGAME}", content=b'{"side": ', headers=headers)
            assert res.status_code == 400

    def test_invalid_game_id_on_vote_is_400(self) -> None:
        with open_api(store=MemoryStore()) as api:
            assert vote(api, game="1;drop").status_code == 400


class TestVoteRateLimits:
    def test_second_vote_from_the_same_device_within_2s_is_429(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            assert vote(api).status_code == 200
            api.clock[0] = FIXTURE_NOW + timedelta(seconds=1)
            res = vote(api, side="away")
            assert res.status_code == 429
            assert int(res.headers["retry-after"]) >= 1
            assert res.json() == {"error": POLL_MESSAGES["tooMany"]}
        assert memory.votes == {(PREGAME, DEVICE): "home"}

    def test_shared_counter_blocks_across_instances(self) -> None:
        memory = MemoryStore()
        now = datetime(2026, 11, 25, 20, 0, 1, tzinfo=UTC)
        window = datetime(2026, 11, 25, 20, 0, 0, tzinfo=UTC)
        memory.rates[(f"poll-device:{DEVICE}", window)] = 1
        with open_api(store=memory, now=now) as api:
            res = vote(api)
            assert res.status_code == 429
            assert res.headers["retry-after"] == "1"
        assert memory.votes == {}

    def test_client_limit_across_devices(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(polls, "VOTES_PER_CLIENT", (2, 60))
        with open_api(store=MemoryStore()) as api:
            devices = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", OTHER]
            statuses = [vote(api, device=device).status_code for device in devices]
        assert statuses == [200, 200, 429]

    def test_rate_store_down_falls_back_to_memory_and_logs(self) -> None:
        class NoRates(MemoryStore):
            async def rate_hit(self, bucket: str, window_start: datetime) -> int:
                raise ConnectionError("banco fora")

        with open_api(store=NoRates()) as api:
            assert vote(api).status_code == 200
            assert "[api/v1] rate limit store failed: ConnectionError" in api.logs
            assert vote(api).status_code == 429
