"""
Grava respostas reais da ESPN em api/tests/fixtures/espn, reduzidas aos campos que a API lê, para as operações
novas da v2 (destaques da noite e brasileiros). O manifesto liga cada URL de origem ao arquivo, como no v1.
Uso (em api/): uv run python -m scripts.record_fixtures AAAAMMDD
"""

import asyncio
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.espn import origin
from app.espn.client import create_client, fetch_json
from app.normalize.athlete import normalize_teams
from app.normalize.game import normalize_game_list
from app.normalize.raw import arr, obj

ROOT = Path(__file__).resolve().parents[1] / "tests" / "fixtures"
TEAM_KEYS = ("id", "abbreviation", "displayName", "shortDisplayName", "name", "color", "alternateColor", "logo")


def pick(value: Any, keys: tuple[str, ...]) -> dict[str, Any]:
    source = obj(value)
    return {key: source[key] for key in keys if key in source}


def _team(raw: Any) -> dict[str, Any]:
    out = pick(raw, TEAM_KEYS)
    logos = arr(obj(raw).get("logos"))[:1]
    if logos:
        out["logos"] = [pick(logo, ("href", "rel")) for logo in logos]
    return out


def _status(raw: Any) -> dict[str, Any]:
    return {
        **pick(raw, ("period", "displayClock")),
        "type": pick(obj(raw).get("type"), ("name", "state", "detail", "shortDetail")),
    }


def _competition(raw: Any) -> dict[str, Any]:
    out = pick(raw, ("id", "date", "timeValid", "type", "notes", "venue"))
    if "status" in obj(raw):
        out["status"] = _status(obj(raw)["status"])
    out["competitors"] = [
        {
            **pick(c, ("id", "homeAway", "winner", "score")),
            "linescores": [pick(line, ("value", "displayValue")) for line in arr(obj(c).get("linescores"))],
            "records": [pick(r, ("type", "name", "summary")) for r in arr(obj(c).get("records"))[:1]],
            "team": _team(obj(c).get("team")),
        }
        for c in arr(obj(raw).get("competitors"))
    ]
    return out


def _event(raw: Any) -> dict[str, Any]:
    out = pick(raw, ("id", "date", "timeValid", "season"))
    if "status" in obj(raw):
        out["status"] = _status(obj(raw)["status"])
    out["competitions"] = [_competition(c) for c in arr(obj(raw).get("competitions"))[:1]]
    return out


def prune_scoreboard(raw: Any) -> dict[str, Any]:
    return {"events": [_event(event) for event in arr(obj(raw).get("events"))]}


def prune_summary(raw: Any) -> dict[str, Any]:
    def group(raw_group: Any) -> dict[str, Any]:
        return {
            **pick(raw_group, ("keys", "labels")),
            "athletes": [
                {
                    **pick(entry, ("didNotPlay", "stats")),
                    "athlete": pick(obj(entry).get("athlete"), ("id", "displayName", "headshot")),
                }
                for entry in arr(obj(raw_group).get("athletes"))
            ],
        }

    players = [
        {
            "team": pick(obj(entry).get("team"), ("id", "abbreviation", "displayName")),
            "statistics": [group(g) for g in arr(obj(entry).get("statistics"))[:1]],
        }
        for entry in arr(obj(obj(raw).get("boxscore")).get("players"))
    ]
    return {"header": _event(obj(raw).get("header")), "boxscore": {"players": players}}


def prune_teams(raw: Any) -> dict[str, Any]:
    teams = arr(obj(arr(obj(arr(obj(raw).get("sports"))[0]).get("leagues"))[0]).get("teams"))
    return {"sports": [{"leagues": [{"teams": [{"team": _team(obj(e).get("team"))} for e in teams]}]}]}


def prune_roster(raw: Any) -> dict[str, Any]:
    keys = ("id", "displayName", "fullName", "jersey", "position", "headshot", "birthPlace")
    athletes = [pick(a, keys) for a in arr(obj(raw).get("athletes"))]
    for athlete in athletes:
        if "position" in athlete:
            athlete["position"] = pick(athlete["position"], ("abbreviation",))
        if "headshot" in athlete:
            athlete["headshot"] = pick(athlete["headshot"], ("href",))
    return {"team": _team(obj(raw).get("team")), "athletes": athletes}


async def record(date: str) -> None:
    (ROOT / "espn").mkdir(parents=True, exist_ok=True)
    manifest_path = ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {"entries": {}}
    captured = datetime.now(UTC).isoformat(timespec="seconds")

    def save(url: str, file: str, body: Any) -> None:
        (ROOT / "espn" / file).write_text(json.dumps(body, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        manifest["entries"][url] = {"file": file, "capturedAt": captured}

    async with create_client() as client:
        board = await fetch_json(client, origin.scoreboard_day(date))
        save(origin.scoreboard_day(date), f"scoreboard-{date}.json", prune_scoreboard(board))
        for game in normalize_game_list(board):
            if game["status"] == "final":
                summary = await fetch_json(client, origin.summary(game["id"]))
                save(origin.summary(game["id"]), f"summary-{game['id']}.json", prune_summary(summary))
        teams = await fetch_json(client, origin.teams())
        save(origin.teams(), "teams.json", prune_teams(teams))
        for team in normalize_teams(teams):
            roster = await fetch_json(client, origin.roster(team["id"]))
            save(origin.roster(team["id"]), f"roster-{team['id']}.json", prune_roster(roster))

    manifest["capturedAt"] = captured
    manifest["entries"] = dict(sorted(manifest["entries"].items()))
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    asyncio.run(record(sys.argv[1]))
