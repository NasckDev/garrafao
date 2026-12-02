import asyncio

import httpx
import pytest

from app.espn import client as espn_client
from app.espn import origin
from app.espn.client import OriginError, create_client, fetch_json
from app.ops import OPERATIONS
from app.service import MESSAGES
from tests.support import Api, fixture_for, fixture_json, open_api, respond


def cache_of(api: Api, path: str) -> str:
    return api.get(path).headers["cache-control"]


class TestClosedOperations:
    def test_exposes_the_v1_operations_plus_the_new_ones(self) -> None:
        assert sorted(OPERATIONS) == sorted(
            [
                "athlete",
                "awards",
                "draft",
                "events",
                "leaders",
                "news",
                "overview",
                "players",
                "roster",
                "scoreboard",
                "search",
                "season",
                "standings",
                "summary",
                "teams",
                "highlights",
                "brazilians",
            ]
        )

    @pytest.mark.parametrize("path", ["/api/v1/nada", "/api/v1/__proto__", "/api/v1/players/1/x", "/api/nba"])
    def test_unknown_route_is_json_404_without_cache(self, api: Api, path: str) -> None:
        res = api.get(path)
        assert res.status_code == 404
        assert res.json() == {"error": MESSAGES["notFound"]}
        assert res.headers["cache-control"] == "no-store"
        assert api.origin.calls == []

    @pytest.mark.parametrize(
        "path",
        [
            "/api/v1/standings?url=https://evil.test/x",
            "/api/v1/players/4278073?ids=1",
            "/api/v1/scoreboard?date=20261124&op=x",
            "/api/v1/teams/25/roster?team=1",
        ],
    )
    def test_rejects_extra_parameters_including_url_attempts(self, api: Api, path: str) -> None:
        res = api.get(path)
        assert res.status_code == 400
        assert res.json() == {"error": MESSAGES["unknownParam"]}
        assert api.origin.calls == []

    def test_only_get_and_head(self, api: Api) -> None:
        res = api.http.post("/api/v1/standings", json={}, headers={"Origin": "https://garrafao-app.vercel.app"})
        assert res.status_code == 405
        assert res.headers["allow"] == "GET, HEAD"
        assert res.json() == {"error": MESSAGES["method"]}
        assert res.headers["cache-control"] == "no-store"

    def test_head_answers_like_get_without_body(self, api: Api) -> None:
        res = api.http.head("/api/v1/standings")
        assert res.status_code == 200
        assert res.content == b""
        assert res.headers["cache-control"] == "public, max-age=0, s-maxage=300, stale-while-revalidate=900"

    def test_nosniff_on_every_response(self, api: Api) -> None:
        assert api.get("/api/v1/standings").headers["x-content-type-options"] == "nosniff"
        assert api.get("/api/v1/nada").headers["x-content-type-options"] == "nosniff"
        assert api.get("/api/v1/seasons/1990").headers["x-content-type-options"] == "nosniff"

    def test_first_occurrence_wins_when_parameter_repeats(self, api: Api) -> None:
        res = api.get("/api/v1/scoreboard?date=20261124&date=20261125")
        assert res.status_code == 200
        assert res.json()["date"] == "20261124"


class TestParameterValidation:
    @pytest.mark.parametrize(
        ("path", "message"),
        [
            ("/api/v1/scoreboard", "Parâmetro obrigatório ausente: date"),
            ("/api/v1/scoreboard?date=", "Parâmetro obrigatório ausente: date"),
            ("/api/v1/scoreboard?date=2026-11-24", "Data inválida: use o formato AAAAMMDD"),
            ("/api/v1/scoreboard?date=20260230", "Data inválida: dia inexistente"),
            ("/api/v1/scoreboard?date=19991231", "Data fora do intervalo disponível"),
            ("/api/v1/scoreboard?date=20301231", "Data fora do intervalo disponível"),
            ("/api/v1/games/abc", "Identificador inválido: event"),
            ("/api/v1/games/0123", "Identificador inválido: event"),
            ("/api/v1/players/1234567890123", "Identificador inválido: id"),
            ("/api/v1/players/12a/overview", "Identificador inválido: id"),
            ("/api/v1/teams/100/roster", "Time inválido"),
            ("/api/v1/seasons/1990", "Ano fora do intervalo disponível"),
            ("/api/v1/seasons/20x7", "Ano inválido"),
            ("/api/v1/draft/2028", "Ano fora do intervalo disponível"),
            ("/api/v1/events/27", "Ano inválido"),
            ("/api/v1/search?q=a", "A busca precisa de pelo menos 2 letras"),
            ("/api/v1/search", "A busca precisa de pelo menos 2 letras"),
            (f"/api/v1/search?q={'a' * 41}", "A busca aceita no máximo 40 caracteres"),
            ("/api/v1/search?q=%3Cscript%3E", "A busca aceita só letras, números, espaço, ponto, hífen e apóstrofo"),
            (
                f"/api/v1/players?ids={','.join(str(i) for i in range(1, 32))}",
                "No máximo 30 identificadores por chamada",
            ),
            ("/api/v1/players?ids=1,,2", "Identificador inválido: ids"),
            ("/api/v1/players", "Parâmetro obrigatório ausente: ids"),
            ("/api/v1/awards/2001", "Ano fora do intervalo disponível"),
            ("/api/v1/awards/2028", "Ano fora do intervalo disponível"),
            ("/api/v1/leaders/abcd", "Ano inválido"),
        ],
    )
    def test_invalid_parameter_is_400_before_any_origin_call(self, api: Api, path: str, message: str) -> None:
        res = api.get(path)
        assert res.status_code == 400
        assert res.json() == {"error": message}
        assert res.headers["cache-control"] == "no-store"
        assert api.origin.calls == []

    def test_search_accepts_accents_and_apostrophe(self) -> None:
        with open_api(lambda url: respond(200, {"items": []})) as api:
            res = api.get("/api/v1/search", params={"q": "Jokić D'Angelo"})
            assert res.status_code == 200
            assert "query=Joki%C4%87%20D'Angelo" in api.origin.calls[0]

    def test_search_collapses_whitespace(self) -> None:
        with open_api(lambda url: respond(200, {"items": []})) as api:
            assert api.get("/api/v1/search", params={"q": "  steph \t curry "}).status_code == 200
            assert "query=steph%20curry&" in api.origin.calls[0]

    def test_duplicate_ids_count_once(self, api: Api) -> None:
        res = api.get("/api/v1/players?ids=4278073,4278073")
        assert [p["athlete"]["id"] for p in res.json()["players"]] == ["4278073"]


class TestOriginFailures:
    def test_origin_error_is_generic_502_without_leaking_status_or_url(self) -> None:
        with open_api(lambda url: respond(500, {"secret": "stack trace"})) as api:
            res = api.get("/api/v1/standings")
            assert res.status_code == 502
            assert res.json() == {"error": MESSAGES["origin"]}
            assert "500" not in res.text and "espn" not in res.text.lower() and "stack" not in res.text
            assert res.headers["cache-control"] == "no-store"
            assert api.logs == ["[api/v1] op=standings origin failure: status 500"]

    def test_network_failure_is_502(self) -> None:
        def broken(url: str) -> httpx.Response:
            raise httpx.ConnectError("fetch failed")

        with open_api(broken) as api:
            res = api.get("/api/v1/news")
            assert res.status_code == 502
            assert api.logs == ["[api/v1] op=news origin failure: network"]

    def test_hanging_origin_hits_the_timeout_and_is_502(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(espn_client, "ORIGIN_TIMEOUT_S", 0.05)

        async def hanging(request: httpx.Request) -> httpx.Response:
            await asyncio.sleep(5)
            return respond(200)

        with open_api(transport=httpx.MockTransport(hanging)) as api:
            res = api.get("/api/v1/teams")
            assert res.status_code == 502
            assert api.logs == ["[api/v1] op=teams origin failure: timeout"]

    def test_unexpected_shape_is_502(self) -> None:
        with open_api(lambda url: respond(200, {"children": []})) as api:
            assert api.get("/api/v1/standings").status_code == 502

    def test_invalid_json_is_502(self) -> None:
        with open_api(lambda url: httpx.Response(200, content=b"<html>")) as api:
            assert api.get("/api/v1/news").status_code == 502
            assert api.logs == ["[api/v1] op=news origin failure: payload"]

    def test_missing_id_on_origin_is_404_with_short_cache(self) -> None:
        with open_api(lambda url: respond(404)) as api:
            res = api.get("/api/v1/players/999999999")
            assert res.status_code == 404
            assert res.json() == {"error": MESSAGES["notFound"]}
            assert res.headers["cache-control"] == "public, max-age=0, s-maxage=60"

    async def test_fetch_json_only_talks_to_espn_hosts(self) -> None:
        calls: list[str] = []
        async with create_client(httpx.MockTransport(lambda r: calls.append(str(r.url)) or respond(200))) as client:
            with pytest.raises(OriginError):
                await fetch_json(client, "https://evil.test/x")
            with pytest.raises(OriginError) as error:
                await fetch_json(client, "http://169.254.169.254/latest/meta-data")
            assert error.value.reason == "host"
        assert calls == []

    async def test_redirect_out_of_espn_is_refused(self) -> None:
        def redirect(request: httpx.Request) -> httpx.Response:
            return httpx.Response(302, headers={"Location": "http://169.254.169.254/latest"})

        async with create_client(httpx.MockTransport(redirect)) as client:
            with pytest.raises(OriginError) as error:
                await fetch_json(client, origin.teams())
        assert error.value.reason == "host"

    async def test_refuses_declared_oversized_response(self) -> None:
        def big(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, headers={"Content-Length": str(10 * 1024 * 1024)}, content=b"{}")

        async with create_client(httpx.MockTransport(big)) as client:
            with pytest.raises(OriginError) as error:
                await fetch_json(client, "https://site.api.espn.com/x")
        assert error.value.reason == "payload"


class TestCachePerDataType:
    def test_past_settled_day_is_one_hour(self, api: Api) -> None:
        expected = "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400"
        assert cache_of(api, "/api/v1/scoreboard?date=20261124") == expected

    def test_today_without_live_game_is_60s(self, api: Api) -> None:
        expected = "public, max-age=0, s-maxage=60, stale-while-revalidate=120"
        assert cache_of(api, "/api/v1/scoreboard?date=20261125") == expected

    def test_live_game_is_15s(self) -> None:
        raw = fixture_for(origin.scoreboard_day("20261125"))
        raw["events"][0]["status"] = {
            "period": 2,
            "displayClock": "3:10",
            "type": {"name": "STATUS_IN_PROGRESS", "state": "in"},
        }
        with open_api(lambda url: respond(200, raw)) as api:
            res = api.get("/api/v1/scoreboard?date=20261125")
            assert res.json()["hasLive"] is True
            assert res.headers["cache-control"] == "public, max-age=0, s-maxage=15, stale-while-revalidate=30"

    def test_future_day_is_pregame(self) -> None:
        with open_api(lambda url: respond(200, {"events": []})) as api:
            assert "s-maxage=300," in cache_of(api, "/api/v1/scoreboard?date=20261201")

    @pytest.mark.parametrize(
        ("path", "seconds"),
        [
            ("/api/v1/standings", 300),
            ("/api/v1/news", 600),
            ("/api/v1/teams", 86400),
            ("/api/v1/teams/25/roster", 3600),
            ("/api/v1/players/4278073", 3600),
            ("/api/v1/players/4278073/overview", 900),
            ("/api/v1/players?ids=4278073", 900),
            ("/api/v1/search?q=curry", 3600),
            ("/api/v1/seasons/2027", 86400),
            ("/api/v1/draft/2026", 86400),
            ("/api/v1/draft/2027", 3600),
            ("/api/v1/games/401909314", 3600),
            ("/api/v1/games/401909317", 300),
            ("/api/v1/events/2027", 21600),
            ("/api/v1/awards/2026", 86400),
            ("/api/v1/awards/2027", 3600),
            ("/api/v1/leaders/2027", 900),
        ],
    )
    def test_s_maxage_per_operation(self, api: Api, path: str, seconds: int) -> None:
        res = api.get(path)
        assert res.status_code == 200
        assert f"s-maxage={seconds}," in res.headers["cache-control"]

    def test_partial_player_batch_returns_what_came_and_caches_little(self, api: Api) -> None:
        res = api.get("/api/v1/players?ids=4278073,123456789")
        assert res.status_code == 200
        assert res.json()["missing"] == ["123456789"]
        assert "s-maxage=300," in res.headers["cache-control"]

    def test_player_batch_with_nothing_found_is_502(self, api: Api) -> None:
        assert api.get("/api/v1/players?ids=123456789").status_code == 502

    def test_overview_without_stats_is_empty_shape(self) -> None:
        with open_api(lambda url: respond(200, {})) as api:
            assert api.get("/api/v1/players/4278073/overview").json() == {"season": None, "career": None}

    def test_events_with_failed_month_is_partial(self) -> None:
        with open_api(lambda url: respond(500) if "dates=202703" in url else None) as api:
            res = api.get("/api/v1/events/2027")
            assert res.json()["months"]["failed"] == ["202703"]
            assert "s-maxage=300," in res.headers["cache-control"]


class TestAwards:
    def test_finished_season_has_named_winners_and_champion(self, api: Api) -> None:
        res = api.get("/api/v1/awards/2026")
        body = res.json()
        assert res.status_code == 200
        assert body["label"] == "2025-26"
        assert [award["key"] for award in body["awards"]] == [
            "mvp",
            "finals-mvp",
            "roy",
            "dpoy",
            "sixth",
            "mip",
            "clutch",
            "cup-mvp",
            "allstar-mvp",
        ]
        assert body["awards"][0]["winners"][0]["athlete"]["name"] == "Shai Gilgeous-Alexander"
        assert body["awards"][0]["winners"][0]["athlete"]["headshot"].startswith("https://a.espncdn.com/")
        assert body["finals"]["champion"]["abbr"] == "NY"
        assert (body["finals"]["wins"], body["finals"]["losses"]) == (4, 1)
        assert body["failed"] == []

    def test_award_not_given_yet_is_left_out(self, api: Api) -> None:
        res = api.get("/api/v1/awards/2027")
        assert res.status_code == 200
        assert res.json() == {"year": 2027, "label": "2026-27", "awards": [], "finals": None, "failed": []}

    def test_one_award_failing_is_partial_with_short_cache(self) -> None:
        with open_api(lambda url: respond(500) if url.endswith("/awards/35") else None) as api:
            res = api.get("/api/v1/awards/2026")
            assert res.status_code == 200
            assert res.json()["failed"] == ["roy"]
            assert "s-maxage=300," in res.headers["cache-control"]

    def test_unresolved_winner_is_partial_never_an_invented_name(self) -> None:
        with open_api(lambda url: respond(503) if url.endswith("/athletes/5041939") else None) as api:
            body = api.get("/api/v1/awards/2026").json()
            assert body["failed"] == ["roy"]
            assert all(award["key"] != "roy" for award in body["awards"])

    def test_origin_down_everywhere_is_502(self) -> None:
        with open_api(lambda url: respond(500)) as api:
            res = api.get("/api/v1/awards/2026")
            assert res.status_code == 502
            assert res.json() == {"error": MESSAGES["origin"]}

    def test_leaders_url_is_built_on_the_server_with_fixed_limit(self, api: Api) -> None:
        assert api.get("/api/v1/leaders/2027").status_code == 200
        assert (
            api.origin.calls[0]
            == "https://site.api.espn.com/apis/site/v3/sports/basketball/nba/leaders?season=2027&limit=3"
        )


class TestLiveGame:
    LIVE = {
        origin.scoreboard_day("20261125"): "scoreboard-20261125-live.json",
        origin.summary("401909317"): "summary-401909317-live.json",
    }

    def live(self, url: str) -> httpx.Response | None:
        file = self.LIVE.get(url)
        return respond(200, fixture_json(file)) if file else None

    def test_live_scoreboard_and_summary_cache_15s(self) -> None:
        with open_api(self.live) as api:
            expected = "public, max-age=0, s-maxage=15, stale-while-revalidate=30"
            assert cache_of(api, "/api/v1/scoreboard?date=20261125") == expected
            assert cache_of(api, "/api/v1/games/401909317") == expected


def test_search_url_encoding_matches_encode_uri_component() -> None:
    assert "query=a%2Fb%3Fc%26d%20(x)!*~&" in origin.search("a/b?c&d (x)!*~")
