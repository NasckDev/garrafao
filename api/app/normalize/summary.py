from typing import Any

from app.normalize.game import normalize_game
from app.normalize.raw import arr, at, first_defined, http_url, num, obj, text


def _leader(category_raw: Any) -> dict[str, Any] | None:
    category = obj(category_raw)
    top = obj(at(category, "leaders", 0))
    athlete = obj(top.get("athlete"))
    name = first_defined(text(athlete.get("displayName")), text(athlete.get("fullName")))
    value = text(top.get("displayValue"))
    key = text(category.get("name"))
    if not name or not value or not key:
        return None
    return {
        "category": key,
        "value": value,
        "athleteId": text(athlete.get("id")),
        "name": name,
        "shortName": first_defined(text(athlete.get("shortName")), name),
        "headshot": first_defined(http_url(at(athlete, "headshot", "href")), http_url(athlete.get("headshot"))),
    }


def normalize_summary(raw: Any) -> dict[str, Any] | None:
    summary = obj(raw)
    game = normalize_game(summary.get("header"))
    if game is None:
        return None
    leaders = []
    for entry in map(obj, arr(summary.get("leaders"))):
        team_leaders = [item for item in map(_leader, arr(entry.get("leaders"))) if item is not None]
        team_id = first_defined(text(at(entry, "team", "id")), "")
        if team_id == "" or not team_leaders:
            continue
        leaders.append(
            {
                "teamId": team_id,
                "teamAbbr": first_defined(text(at(entry, "team", "abbreviation")), "").upper(),
                "leaders": team_leaders,
            }
        )
    return {
        "game": {**game, "venue": first_defined(game["venue"], text(at(summary, "gameInfo", "venue", "fullName")))},
        "leaders": leaders,
        "attendance": num(at(summary, "gameInfo", "attendance")),
    }
