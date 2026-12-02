import re
from typing import Any

from app.jscompat import locale_key
from app.normalize.game import normalize_team_ref
from app.normalize.raw import arr, at, first_defined, http_url, num, obj, text

_HEIGHT = re.compile(r"([0-9]+)'\s*([0-9]+)?")
_DRAFT = re.compile(r"([0-9]{4}).*?Rd\s*([0-9]+).*?Pk\s*([0-9]+)", re.IGNORECASE)
_DIGITS = re.compile(r"[0-9]+")
_REGULAR = re.compile("regular", re.IGNORECASE)
_CAREER = re.compile("career", re.IGNORECASE)

_STAT_KEYS = {
    "gamesPlayed": "gp",
    "GP": "gp",
    "avgMinutes": "min",
    "MIN": "min",
    "avgPoints": "pts",
    "PTS": "pts",
    "avgRebounds": "reb",
    "REB": "reb",
    "avgAssists": "ast",
    "AST": "ast",
    "avgSteals": "stl",
    "STL": "stl",
    "avgBlocks": "blk",
    "BLK": "blk",
    "fieldGoalPct": "fg",
    "FG%": "fg",
    "threePointPct": "tp",
    "3P%": "tp",
    "freeThrowPct": "ft",
    "FT%": "ft",
    "avgTurnovers": "tov",
    "TO": "tov",
}

EMPTY_STATS: dict[str, Any] = dict.fromkeys(("gp", "min", "pts", "reb", "ast", "stl", "blk", "fg", "tp", "ft", "tov"))


def is_numeric_id(value: str | None) -> bool:
    return value is not None and _DIGITS.fullmatch(value) is not None


def parse_height(display: Any) -> int | None:
    """`6' 6"` -> 78 polegadas."""
    match = _HEIGHT.search(text(display) or "")
    return int(match.group(1)) * 12 + int(match.group(2) or 0) if match else None


def parse_draft(display: Any) -> dict[str, int] | None:
    """`2018: Rd 1, Pk 11 (CHA)` -> {year: 2018, round: 1, pick: 11}."""
    match = _DRAFT.search(text(display) or "")
    if not match:
        return None
    return {"year": int(match.group(1)), "round": int(match.group(2)), "pick": int(match.group(3))}


def _position(raw: Any) -> dict[str, str] | None:
    pos = obj(raw)
    abbr = text(pos.get("abbreviation"))
    if not abbr:
        return None
    return {"abbr": abbr.upper(), "name": first_defined(text(pos.get("displayName")), text(pos.get("name")), abbr)}


def _optional_team(raw: Any) -> dict[str, Any] | None:
    team = normalize_team_ref(raw)
    return None if team["tbd"] else team


def normalize_athlete(raw: Any) -> dict[str, Any] | None:
    athlete = obj(first_defined(obj(raw).get("athlete"), raw))
    athlete_id = text(athlete.get("id"))
    name = first_defined(text(athlete.get("displayName")), text(athlete.get("fullName")))
    if not is_numeric_id(athlete_id) or not name:
        return None
    summary_stats = {
        first_defined(text(stat.get("name")), ""): first_defined(num(stat.get("value")), num(stat.get("displayValue")))
        for stat in map(obj, arr(at(athlete, "statsSummary", "statistics")))
    }
    summary = (
        {
            "label": text(at(athlete, "statsSummary", "displayName")),
            "pts": summary_stats.get("avgPoints"),
            "reb": summary_stats.get("avgRebounds"),
            "ast": summary_stats.get("avgAssists"),
            "fg": summary_stats.get("fieldGoalPct"),
        }
        if summary_stats
        else None
    )
    return {
        "id": athlete_id,
        "name": name,
        "first": text(athlete.get("firstName")),
        "last": text(athlete.get("lastName")),
        "jersey": text(athlete.get("jersey")),
        "position": _position(athlete.get("position")),
        "team": _optional_team(athlete.get("team")),
        "headshot": http_url(at(athlete, "headshot", "href")),
        "heightIn": first_defined(num(athlete.get("height")), parse_height(athlete.get("displayHeight"))),
        "weightLb": first_defined(num(athlete.get("weight")), num(athlete.get("displayWeight"))),
        "age": num(athlete.get("age")),
        "birthPlace": text(athlete.get("displayBirthPlace")),
        "college": text(at(athlete, "college", "name")),
        "draft": parse_draft(athlete.get("displayDraft")),
        "experience": text(athlete.get("displayExperience")),
        "active": athlete.get("active") is not False,
        "summary": summary,
    }


def _stat_line(keys: list[Any], values: list[Any]) -> dict[str, Any] | None:
    line = dict(EMPTY_STATS)
    found = 0
    for index, key in enumerate(keys):
        field = _STAT_KEYS.get(first_defined(text(key), ""))
        value = num(values[index]) if index < len(values) else None
        if field and value is not None:
            line[field] = value
            found += 1
    return line if found > 0 else None


def normalize_overview(raw: Any) -> dict[str, Any] | None:
    statistics = obj(obj(raw).get("statistics"))
    names = arr(statistics.get("names"))
    keys = names if names else arr(statistics.get("labels"))
    splits = [obj(split) for split in arr(statistics.get("splits"))]
    if not keys or not splits:
        return None

    def pick(pattern: re.Pattern[str]) -> dict[str, Any] | None:
        split = next((item for item in splits if pattern.search(text(item.get("displayName")) or "")), None)
        return _stat_line(keys, arr(split.get("stats"))) if split is not None else None

    season = pick(_REGULAR)
    career = pick(_CAREER)
    return {"season": season, "career": career} if season or career else None


def _search_hit(item: dict[str, Any]) -> dict[str, Any] | None:
    hit_id = text(item.get("id"))
    name = text(item.get("displayName"))
    if not is_numeric_id(hit_id) or not name:
        return None
    team = obj(at(item, "teamRelationships", 0, "core"))
    pos = item.get("position")
    team_abbr = text(team.get("abbreviation"))
    return {
        "id": hit_id,
        "name": name,
        "teamAbbr": team_abbr.upper() if team_abbr else None,
        "position": text(pos) if isinstance(pos, str) else text(obj(pos).get("abbreviation")),
        "headshot": first_defined(http_url(at(item, "headshot", "href")), http_url(item.get("headshot"))),
    }


def normalize_search(raw: Any) -> list[dict[str, Any]]:
    items = [
        item
        for item in map(obj, arr(obj(raw).get("items")))
        if text(item.get("type")) == "player"
        and (text(item.get("league")) == "nba" or text(item.get("defaultLeagueSlug")) == "nba")
    ]
    return [hit for hit in map(_search_hit, items) if hit is not None]


def _roster_player(athlete: dict[str, Any]) -> dict[str, Any] | None:
    player_id = text(athlete.get("id"))
    name = first_defined(text(athlete.get("displayName")), text(athlete.get("fullName")))
    if not player_id or not name:
        return None
    return {
        "id": player_id,
        "name": name,
        "jersey": text(athlete.get("jersey")),
        "position": text(at(athlete, "position", "abbreviation")),
        "headshot": http_url(at(athlete, "headshot", "href")),
    }


def normalize_roster(raw: Any) -> dict[str, Any] | None:
    data = obj(raw)
    team = normalize_team_ref(data.get("team"))
    if team["tbd"]:
        return None
    players = [player for player in map(_roster_player, map(obj, arr(data.get("athletes")))) if player is not None]
    logo = first_defined(team["logo"], http_url(obj(data.get("team")).get("logo")))
    return {"team": {**team, "logo": logo}, "players": players}


def normalize_teams(raw: Any) -> list[dict[str, Any]]:
    teams = (normalize_team_ref(obj(entry).get("team")) for entry in arr(at(raw, "sports", 0, "leagues", 0, "teams")))
    return sorted((team for team in teams if not team["tbd"]), key=lambda team: locale_key(team["name"]))


BRAZIL = "Brazil"
"""País de nascimento como a ESPN publica em `roster.athletes[].birthPlace.country`."""


def roster_brazilians(raw: Any) -> list[dict[str, Any]]:
    """Jogadores do elenco nascidos no Brasil, no formato da busca mais o time."""
    roster = normalize_roster(raw)
    if roster is None:
        return []
    team = roster["team"]
    hits = []
    for athlete in map(obj, arr(obj(raw).get("athletes"))):
        athlete_id = text(athlete.get("id"))
        name = first_defined(text(athlete.get("displayName")), text(athlete.get("fullName")))
        if text(at(athlete, "birthPlace", "country")) != BRAZIL or not is_numeric_id(athlete_id) or not name:
            continue
        hits.append(
            {
                "id": athlete_id,
                "name": name,
                "teamAbbr": team["abbr"],
                "position": text(at(athlete, "position", "abbreviation")),
                "headshot": http_url(at(athlete, "headshot", "href")),
                "team": team,
            }
        )
    return hits
