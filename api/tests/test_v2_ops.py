"""Operações novas da v2 sobre respostas reais gravadas (scripts/record_fixtures.py): destaques e brasileiros."""

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
from pydantic import TypeAdapter

from app import models
from app.espn import origin
from app.normalize.athlete import roster_brazilians
from app.normalize.boxscore import box_score_performances, rank_performances
from tests.support import Api, Override, api_fixture_json, api_fixtures, api_manifest, open_api, respond

RECORDED_NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)
NIGHT = "20261201"


def finished_summaries() -> list[str]:
    return [url for url in api_manifest()["entries"] if "/summary?event=" in url]


def failing(predicate: Callable[[str], bool]) -> Override:
    def override(url: str) -> httpx.Response | None:
        return respond(500) if predicate(url) else api_fixtures(url)

    return override


def raw_totals() -> list[tuple[int, int, str]]:
    """Recalcula, direto do box score gravado, (pts+reb+ast, pts, id) de quem jogou."""
    totals = []
    for url in finished_summaries():
        summary = api_fixture_json(api_manifest()["entries"][url]["file"])
        for team in summary["boxscore"]["players"]:
            group = team["statistics"][0]
            keys = group["keys"]
            for entry in group["athletes"]:
                if entry.get("didNotPlay") or not entry["stats"]:
                    continue
                pts, reb, ast = (int(entry["stats"][keys.index(k)]) for k in ("points", "rebounds", "assists"))
                totals.append((pts + reb + ast, pts, entry["athlete"]["id"]))
    return totals


class TestHighlights:
    def test_best_performances_of_the_night(self) -> None:
        with open_api(api_fixtures, now=RECORDED_NOW) as api:
            res = api.get(f"/api/v1/highlights?date={NIGHT}")
        body = res.json()
        assert res.status_code == 200
        assert res.headers["cache-control"] == "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400"
        TypeAdapter(models.Highlights).validate_python(body)
        assert body["date"] == NIGHT and body["failed"] == []
        items = body["highlights"]
        assert len(items) == 10
        keys = [(-(h["pts"] + h["reb"] + h["ast"]), -h["pts"]) for h in items]
        assert keys == sorted(keys)
        best = max(raw_totals(), key=lambda t: (t[0], t[1]))
        assert (items[0]["pts"] + items[0]["reb"] + items[0]["ast"], items[0]["pts"]) == best[:2]
        first = items[0]
        assert first["athlete"]["headshot"].startswith("https://a.espncdn.com/")
        assert first["team"]["id"] != first["game"]["opponent"]["id"]
        assert isinstance(first["game"]["teamScore"], int) and isinstance(first["game"]["opponentScore"], int)

    def test_every_finished_game_is_read_once(self) -> None:
        with open_api(api_fixtures, now=RECORDED_NOW) as api:
            api.get(f"/api/v1/highlights?date={NIGHT}")
            summaries = [url for url in api.origin.calls if "/summary?event=" in url]
        assert sorted(summaries) == sorted(finished_summaries())

    def test_one_box_score_failing_is_partial(self) -> None:
        broken = finished_summaries()[0]
        with open_api(failing(lambda url: url == broken), now=RECORDED_NOW) as api:
            res = api.get(f"/api/v1/highlights?date={NIGHT}")
        assert res.status_code == 200
        assert res.json()["failed"] == [broken.rsplit("=", 1)[1]]
        assert "s-maxage=300," in res.headers["cache-control"]

    def test_all_box_scores_failing_is_502(self) -> None:
        with open_api(failing(lambda url: "/summary?" in url), now=RECORDED_NOW) as api:
            assert api.get(f"/api/v1/highlights?date={NIGHT}").status_code == 502

    def test_day_without_finished_games_is_empty(self, api: Api) -> None:
        res = api.get("/api/v1/highlights?date=20261126")
        assert res.status_code == 200
        assert res.json() == {"date": "20261126", "highlights": [], "failed": []}

    def test_date_is_validated_like_the_scoreboard(self, api: Api) -> None:
        assert api.get("/api/v1/highlights").json() == {"error": "Parâmetro obrigatório ausente: date"}
        assert api.get("/api/v1/highlights?date=2026-12-01").status_code == 400
        assert api.origin.calls == []

    def test_did_not_play_and_unreadable_lines_are_skipped(self) -> None:
        summary = api_fixture_json(api_manifest()["entries"][finished_summaries()[0]]["file"])
        group = summary["boxscore"]["players"][0]["statistics"][0]
        played = [entry for entry in group["athletes"] if entry["stats"]]
        group["athletes"] = [
            {**played[0], "didNotPlay": True},
            {**played[1], "stats": ["--"] * len(played[1]["stats"])},
            {**played[2], "athlete": {**played[2]["athlete"], "id": "../1"}},
            played[3],
        ]
        summary["boxscore"]["players"] = summary["boxscore"]["players"][:1]
        lines = box_score_performances(summary)
        assert [line["athlete"]["id"] for line in lines] == [played[3]["athlete"]["id"]]
        assert box_score_performances({"boxscore": {}}) is None

    def test_ranking_ties_break_by_points(self) -> None:
        def line(athlete_id: str, pts: int, reb: int, ast: int) -> dict[str, Any]:
            return {"athlete": {"id": athlete_id}, "pts": pts, "reb": reb, "ast": ast}

        ranked = rank_performances([line("1", 10, 10, 10), line("2", 20, 5, 5), line("3", 40, 0, 0)], 2)
        assert [item["athlete"]["id"] for item in ranked] == ["3", "2"]


class TestBrazilians:
    def test_players_born_in_brazil_from_the_30_rosters(self) -> None:
        with open_api(api_fixtures, now=RECORDED_NOW) as api:
            res = api.get("/api/v1/brazilians")
            rosters = [url for url in api.origin.calls if url.endswith("/roster")]
        assert res.status_code == 200
        assert res.headers["cache-control"] == "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800"
        body = res.json()
        TypeAdapter(list[models.Brazilian]).validate_python(body)
        assert [(p["name"], p["teamAbbr"], p["team"]["abbr"]) for p in body] == [("Gui Santos", "GS", "GS")]
        assert len(rosters) == 30

    def test_one_roster_failing_shortens_the_cache(self) -> None:
        with open_api(failing(lambda url: url == origin.roster("1")), now=RECORDED_NOW) as api:
            res = api.get("/api/v1/brazilians")
        assert res.status_code == 200
        assert "s-maxage=300," in res.headers["cache-control"]

    def test_all_rosters_failing_is_502(self) -> None:
        with open_api(failing(lambda url: url.endswith("/roster")), now=RECORDED_NOW) as api:
            assert api.get("/api/v1/brazilians").status_code == 502

    def test_only_brazil_as_published_by_the_source(self) -> None:
        roster = {
            "team": {"id": "9", "abbreviation": "GS", "displayName": "Golden State Warriors"},
            "athletes": [
                {"id": "1", "displayName": "A", "birthPlace": {"country": "Brazil"}},
                {"id": "2", "displayName": "B", "birthPlace": {"country": "USA"}},
                {"id": "3", "displayName": "C", "birthPlace": {"country": "brasil"}},
                {"id": "4", "displayName": "D"},
                {"id": "x", "displayName": "E", "birthPlace": {"country": "Brazil"}},
            ],
        }
        assert [hit["id"] for hit in roster_brazilians(roster)] == ["1"]
        assert roster_brazilians({"athletes": roster["athletes"]}) == []
