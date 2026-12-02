import copy
import re

import pytest

from app.normalize.athlete import (
    normalize_athlete,
    normalize_overview,
    normalize_roster,
    normalize_search,
    normalize_teams,
    parse_draft,
    parse_height,
)
from app.normalize.awards import AWARDS, build_award, find_finals, normalize_leaders, parse_award_refs
from app.normalize.game import normalize_game, normalize_game_list, normalize_scoreboard, normalize_team_ref
from app.normalize.news import normalize_news
from app.normalize.raw import http_url, num, text
from app.normalize.season import build_season_events, normalize_draft, normalize_season, season_months
from app.normalize.standings import normalize_standings
from app.normalize.summary import normalize_summary
from tests.support import fixture_json, manifest

FEATURED_IDS = [
    "4278073",
    "3112335",
    "3032977",
    "3945274",
    "3975",
    "1966",
    "5104157",
    "4065648",
    "4594268",
    "3202",
    "3934672",
    "4432166",
    "3136193",
    "4432573",
    "3908809",
    "3136195",
    "4277905",
    "4432816",
    "3059318",
    "4279888",
    "6450",
    "4593803",
    "4396993",
    "4871144",
    "4432158",
]
"""Mesmos ids de src/config/featured.ts do v1."""

ROY = next(award for award in AWARDS if award.key == "roy")


class TestScoreboard:
    def test_finished_games_with_quarters_winner_and_cup_note(self) -> None:
        board = normalize_scoreboard(fixture_json("scoreboard-20261124.json"), "20261124")
        assert len(board["games"]) == 3
        assert board["hasLive"] is False
        det = board["games"][0]
        assert (det["id"], det["state"], det["status"], det["kind"]) == ("401909314", "post", "final", "cup")
        assert (det["note"], det["timeValid"]) == ("NBA Cup - Group Play", True)
        assert (det["away"]["score"], det["away"]["winner"], det["away"]["linescores"]) == (104, True, [16, 32, 25, 31])
        assert (det["away"]["team"]["abbr"], det["away"]["team"]["name"], det["away"]["team"]["tbd"]) == (
            "DET",
            "Detroit Pistons",
            False,
        )
        assert (det["home"]["score"], det["home"]["winner"], det["home"]["linescores"]) == (86, False, [22, 14, 25, 25])
        assert sum(det["away"]["linescores"]) == det["away"]["score"]

    def test_scheduled_games_without_clock_sorted_by_time(self) -> None:
        board = normalize_scoreboard(fixture_json("scoreboard-20261125.json"), "20261125")
        assert len(board["games"]) == 9
        assert all(g["state"] == "pre" and g["status"] == "scheduled" and g["clock"] is None for g in board["games"])
        dates = [g["date"] for g in board["games"]]
        assert sorted(dates) == dates
        assert board["games"][0]["home"]["record"] == "14-4"

    def test_day_without_games_is_empty(self) -> None:
        assert normalize_scoreboard(fixture_json("scoreboard-20261126.json"), "20261126") == {
            "date": "20261126",
            "games": [],
            "hasLive": False,
        }

    def test_knockout_slot_without_team_is_tbd_and_time_undefined(self) -> None:
        month = normalize_game_list(fixture_json("month-202612.json"))
        final = next(g for g in month if g["note"] == "NBA Cup Championship")
        assert final["timeValid"] is False
        assert final["home"]["team"]["tbd"] is True
        assert final["kind"] == "cup"

    def test_drops_event_without_both_teams_and_tolerates_garbage(self) -> None:
        assert normalize_game({"id": "1", "competitions": [{"competitors": []}]}) is None
        assert normalize_game(None) is None
        assert normalize_scoreboard("nada", "20261124")["games"] == []

    def test_live_halftime_and_overtime_states(self) -> None:
        base = copy.deepcopy(fixture_json("scoreboard-20261124.json")["events"][0])
        live = normalize_game(
            {
                **base,
                "status": {"period": 3, "displayClock": "5:32", "type": {"name": "STATUS_IN_PROGRESS", "state": "in"}},
            }
        )
        assert (live["state"], live["status"], live["period"], live["clock"]) == ("in", "live", 3, "5:32")
        half = normalize_game(
            {**base, "status": {"period": 2, "displayClock": "0.0", "type": {"name": "STATUS_HALFTIME", "state": "in"}}}
        )
        assert half["status"] == "halftime"
        ot = normalize_game({**base, "status": {"period": 5, "type": {"name": "STATUS_FINAL", "state": "post"}}})
        assert (ot["status"], ot["period"], ot["clock"]) == ("final", 5, None)

    def test_team_ref_accepts_logo_list_and_rejects_bad_color(self) -> None:
        team = normalize_team_ref(
            {
                "id": "1",
                "abbreviation": "atl",
                "displayName": "Atlanta Hawks",
                "color": "zzz",
                "logos": [{"href": "https://x.test/a.png", "rel": ["default"]}],
            }
        )
        assert (team["abbr"], team["color"], team["logo"]) == ("ATL", None, "https://x.test/a.png")
        assert normalize_team_ref({"id": "-1", "abbreviation": "TBD"})["tbd"] is True


class TestSummary:
    def test_score_team_leaders_attendance_and_venue(self) -> None:
        detail = normalize_summary(fixture_json("summary-401909314.json"))
        assert (detail["game"]["id"], detail["game"]["state"], detail["game"]["venue"]) == (
            "401909314",
            "post",
            "Kia Center",
        )
        assert detail["attendance"] == 19352
        assert [entry["teamAbbr"] for entry in detail["leaders"]] == ["ORL", "DET"]
        top = detail["leaders"][0]["leaders"][0]
        assert (top["category"], top["value"], top["name"], top["athleteId"]) == (
            "points",
            "21",
            "Desmond Bane",
            "4066320",
        )
        assert detail["game"]["home"]["linescores"] == [22, 14, 25, 25]

    def test_before_the_game_leaders_are_season_averages(self) -> None:
        detail = normalize_summary(fixture_json("summary-401909317.json"))
        assert detail["game"]["state"] == "pre"
        assert "pointsPerGame" in [leader["category"] for leader in detail["leaders"][0]["leaders"]]


class TestStandings:
    standings = normalize_standings(fixture_json("standings.json"))

    def test_east_and_west_with_15_teams_ordered_by_seed(self) -> None:
        assert self.standings["season"] == "2026-27"
        assert [c["id"] for c in self.standings["conferences"]] == ["east", "west"]
        for conference in self.standings["conferences"]:
            assert [t["seed"] for t in conference["teams"]] == list(range(1, 16))

    def test_leader_is_zero_games_behind(self) -> None:
        leader = self.standings["conferences"][0]["teams"][0]
        assert leader["gamesBehind"] == 0
        assert (leader["team"]["abbr"], leader["wins"], leader["losses"]) == ("PHI", 14, 4)
        assert (leader["streak"], leader["lastTen"]) == ("L1", "7-3")
        assert leader["pct"] == pytest.approx(14 / 18, abs=1e-3)


class TestNews:
    def test_only_http_links_without_duplicates(self) -> None:
        news = normalize_news(fixture_json("news.json"))
        assert len(news) > 5
        assert all(item["url"].startswith("https://") for item in news)
        assert len({item["url"] for item in news}) == len(news)
        assert (
            normalize_news({"articles": [{"headline": "x", "links": {"web": {"href": "javascript:alert(1)"}}}]}) == []
        )


class TestAthlete:
    def test_profile_with_team_measures_draft_and_summary(self) -> None:
        athlete = normalize_athlete(fixture_json("athlete-4278073.json"))
        assert (athlete["id"], athlete["name"], athlete["jersey"]) == ("4278073", "Shai Gilgeous-Alexander", "2")
        assert (athlete["position"]["abbr"], athlete["team"]["abbr"]) == ("G", "OKC")
        assert (athlete["heightIn"], athlete["weightLb"], athlete["college"]) == (78, 195, "Kentucky")
        assert athlete["draft"] == {"year": 2018, "round": 1, "pick": 11}
        assert athlete["summary"]["label"] == "2026-27 regular season stats"

    def test_overview_splits_regular_season_and_career(self) -> None:
        stats = normalize_overview(fixture_json("overview-4278073.json"))
        expected = {
            "gp": 17,
            "pts": 32.1,
            "reb": 4.1,
            "ast": 4.6,
            "stl": 0.8,
            "blk": 0.9,
            "fg": 47.9,
            "tp": 37.5,
            "ft": 82.4,
        }
        assert {key: stats["season"][key] for key in expected} == expected
        assert stats["career"]["gp"] == 547

    def test_height_and_draft_parsers(self) -> None:
        assert parse_height("6' 11\"") == 83
        assert parse_height("") is None
        assert parse_draft("2003: Rd 1, Pk 1 (CLE)") == {"year": 2003, "round": 1, "pick": 1}
        assert parse_draft("Undrafted") is None

    def test_all_25_featured_players_normalize_with_season_averages(self) -> None:
        files = {entry["file"] for entry in manifest()["entries"].values()}
        for athlete_id in FEATURED_IDS:
            assert f"athlete-{athlete_id}.json" in files
            assert normalize_athlete(fixture_json(f"athlete-{athlete_id}.json"))["name"]
            season = normalize_overview(fixture_json(f"overview-{athlete_id}.json"))["season"]
            assert isinstance(season["pts"], (int, float))

    def test_search_keeps_only_nba_players(self) -> None:
        first = normalize_search(fixture_json("search-curry.json"))[0]
        assert (first["id"], first["name"], first["teamAbbr"]) == ("3975", "Stephen Curry", "GS")

    def test_roster_and_teams(self) -> None:
        roster = normalize_roster(fixture_json("roster-25.json"))
        assert roster["team"]["abbr"] == "OKC"
        assert len(roster["players"]) > 12
        teams = normalize_teams(fixture_json("teams.json"))
        assert len(teams) == 30
        assert all(t["color"] is None or re.fullmatch(r"[0-9a-f]{6}", t["color"]) for t in teams)
        assert [t["name"] for t in teams] == sorted((t["name"] for t in teams), key=str.casefold)


class TestSeasonDraftEvents:
    season = normalize_season(fixture_json("season-2027.json"))

    def test_phases_in_chronological_order_with_portuguese_names(self) -> None:
        assert (self.season["year"], self.season["label"]) == (2027, "2026-27")
        assert [p["slug"] for p in self.season["phases"]] == ["preseason", "regular", "playin", "playoffs", "offseason"]
        regular = self.season["phases"][1]
        assert (regular["name"], regular["start"], regular["end"]) == (
            "Temporada regular",
            "2026-10-20T07:00Z",
            "2027-04-12T06:59Z",
        )

    def test_calendar_months_cover_the_whole_season(self) -> None:
        assert season_months(self.season) == [
            "202609",
            "202610",
            "202611",
            "202612",
            "202701",
            "202702",
            "202703",
            "202704",
            "202705",
            "202706",
        ]

    def test_finished_draft_has_60_picks_and_scheduled_draft_has_core_date(self) -> None:
        done = normalize_draft(fixture_json("draft-core-2026.json"), fixture_json("draft-site-2026.json"))
        assert (done["year"], done["state"], done["statusText"], done["rounds"]) == (2026, "post", "Encerrado", 2)
        assert len(done["picks"]) == 60
        first = done["picks"][0]
        assert (first["overall"], first["team"]["abbr"]) == (1, "WSH")
        assert (first["athlete"]["name"], first["athlete"]["position"], first["athlete"]["from"]) == (
            "AJ Dybantsa",
            "F",
            "BYU",
        )
        upcoming = normalize_draft(fixture_json("draft-core-2027.json"), fixture_json("draft-site-2027.json"))
        assert (upcoming["year"], upcoming["state"], upcoming["statusText"]) == (2027, "pre", "Agendado")
        assert (upcoming["start"], upcoming["picks"]) == ("2027-06-25T00:00Z", [])

    def test_draft_without_site_part_keeps_only_core_data(self) -> None:
        draft = normalize_draft(fixture_json("draft-core-2027.json"), None)
        assert (draft["statusText"], draft["state"], draft["picks"]) == (None, None, [])

    def test_events_from_game_notes_with_partial_failures(self) -> None:
        months = [
            (month, None if month == "202703" else normalize_game_list(fixture_json(f"month-{month}.json")))
            for month in season_months(self.season)
        ]
        events = build_season_events(
            self.season, fixture_json("cup-tournament.json"), fixture_json("cup-season-2027.json"), months
        )
        assert (events["cup"]["name"], events["cup"]["rounds"], events["cup"]["group"]["count"]) == ("NBA Cup", 3, 60)
        assert [e["stage"] for e in events["cup"]["knockout"]] == [
            "quarterfinal",
            "quarterfinal",
            "quarterfinal",
            "quarterfinal",
            "semifinal",
            "final",
        ]
        assert events["allStar"] == []
        assert events["months"]["failed"] == ["202703"]
        assert len(events["months"]["scanned"]) == 9


class TestAwardsChampionLeaders:
    def test_award_refs_read_athlete_and_team_ids(self) -> None:
        assert parse_award_refs(fixture_json("award-2026-35.json")) == {
            "sourceName": "Rookie of the Year",
            "winners": [{"athleteId": "5041939", "teamId": "6"}],
        }
        assert parse_award_refs({"winners": []}) is None
        assert parse_award_refs({"id": "1", "winners": [{"athlete": {"$ref": "https://evil.test/x"}}]}) == {
            "sourceName": None,
            "winners": [],
        }

    def test_award_with_resolved_names_or_nothing(self) -> None:
        refs = parse_award_refs(fixture_json("award-2026-35.json"))
        teams = {team["id"]: team for team in normalize_teams(fixture_json("teams.json"))}
        flagg = {"id": "5041939", "name": "Cooper Flagg", "headshot": None, "position": "F"}
        award = build_award(ROY, refs, {flagg["id"]: flagg}, teams)
        assert (award["key"], award["sourceName"]) == ("roy", "Rookie of the Year")
        assert award["winners"][0]["athlete"]["name"] == "Cooper Flagg"
        assert award["winners"][0]["team"]["abbr"] == "DAL"
        assert build_award(ROY, refs, {}, teams) is None

    def test_champion_counted_by_finals_wins(self) -> None:
        games = [g for month in ("202605", "202606") for g in normalize_game_list(fixture_json(f"month-{month}.json"))]
        finals = find_finals(games)
        assert (finals["champion"]["abbr"], finals["runnerUp"]["abbr"]) == ("NY", "SA")
        assert (finals["wins"], finals["losses"]) == (4, 1)
        assert finals["decidedAt"].startswith("2026-06-14")

    def test_no_champion_without_four_wins(self) -> None:
        games = [g for g in normalize_game_list(fixture_json("month-202606.json")) if "Game 5" not in (g["note"] or "")]
        assert find_finals(games) is None
        assert find_finals([]) is None

    def test_leaders_only_chosen_categories_three_each(self) -> None:
        leaders = normalize_leaders(fixture_json("leaders-2027.json"))
        assert (leaders["year"], leaders["label"]) == (2027, "2026-27")
        assert [c["key"] for c in leaders["categories"]] == ["pts", "reb", "ast", "stl", "blk", "3pm"]
        top = leaders["categories"][0]["leaders"]
        assert len(top) == 3
        assert (top[0]["athlete"]["id"], top[0]["athlete"]["name"], top[0]["athlete"]["position"]) == (
            "3945274",
            "Luka Doncic",
            "G",
        )
        assert top[0]["team"]["abbr"] == "LAL"
        assert top[0]["value"] == pytest.approx(36.6, abs=0.05)
        assert normalize_leaders({"leaders": {}}) is None


class TestLiveRecording:
    def test_live_period_clock_and_partial_score(self) -> None:
        board = normalize_scoreboard(fixture_json("scoreboard-20261125-live.json"), "20261125")
        assert board["hasLive"] is True
        live = next(g for g in board["games"] if g["state"] == "in")
        assert (live["id"], live["status"]) == ("401909317", "live")
        assert live["period"] >= 1
        assert len(live["home"]["linescores"]) == live["period"]
        assert re.fullmatch(r"[0-9]{1,2}:[0-9]{2}", live["clock"])
        assert normalize_summary(fixture_json("summary-401909317-live.json"))["game"]["state"] == "in"


class TestJsonReaders:
    def test_numbers_follow_parse_float(self) -> None:
        assert num("195 lbs") == 195
        assert num("47,9") == 47.9
        assert num("-") is None
        assert num(True) is None
        assert num(float("inf")) is None
        assert isinstance(num("17"), int)

    def test_text_trims_and_stringifies_numbers(self) -> None:
        assert text("  x ") == "x"
        assert text("   ") is None
        assert text(12) == "12"
        assert text(12.5) == "12.5"
        assert text(False) is None

    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("https://a.espncdn.com/i/x.png", "https://a.espncdn.com/i/x.png"),
            ("http://a.espncdn.com/i/x.png", "https://a.espncdn.com/i/x.png"),
            ("https://X.test", "https://x.test/"),
            ("https://x.test:443/a b", "https://x.test/a%20b"),
            ("javascript:alert(1)", None),
            ("data:text/html,x", None),
            ("https://", None),
            ("//x.test/a", None),
        ],
    )
    def test_http_url(self, raw: str, expected: str | None) -> None:
        assert http_url(raw) == expected
