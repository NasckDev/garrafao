from typing import Any

from app.normalize.game import normalize_team_ref
from app.normalize.raw import arr, at, first_defined, num, obj, text

_CONFERENCE_NAME = {"east": "Conferência Leste", "west": "Conferência Oeste"}


class _Stats:
    def __init__(self, entry: dict[str, Any]) -> None:
        self._by_name: dict[str, dict[str, Any]] = {}
        for stat in map(obj, arr(entry.get("stats"))):
            name = text(stat.get("name"))
            if name:
                self._by_name[name] = stat
            stat_type = text(stat.get("type"))
            if stat_type and stat_type not in self._by_name:
                self._by_name[stat_type] = stat

    def value(self, name: str) -> int | float | None:
        stat = self._by_name.get(name)
        return num(stat.get("value")) if stat is not None else None

    def display(self, name: str) -> str | None:
        stat = self._by_name.get(name)
        return first_defined(text(stat.get("displayValue")), text(stat.get("summary"))) if stat is not None else None


def _team_standing(raw: Any) -> dict[str, Any] | None:
    entry = obj(raw)
    team = normalize_team_ref(entry.get("team"))
    if team["tbd"]:
        return None
    stats = _Stats(entry)
    wins = stats.value("wins")
    losses = stats.value("losses")
    if wins is None or losses is None:
        return None
    games_behind_text = stats.display("gamesBehind")
    return {
        "team": team,
        "seed": stats.value("playoffSeed"),
        "wins": wins,
        "losses": losses,
        "pct": stats.value("winPercent"),
        "gamesBehind": 0 if games_behind_text == "-" else stats.value("gamesBehind"),
        "streak": stats.display("streak"),
        "lastTen": first_defined(stats.display("lasttengames"), stats.display("Last Ten Games")),
        "home": first_defined(stats.display("home"), stats.display("Home")),
        "road": first_defined(stats.display("road"), stats.display("Road")),
        "pointDiff": stats.value("pointDifferential"),
    }


def _conference_id(child: dict[str, Any]) -> str | None:
    label = f"{text(child.get('abbreviation')) or ''} {text(child.get('name')) or ''}".lower()
    if "east" in label:
        return "east"
    if "west" in label:
        return "west"
    return None


def _standing_order(team: dict[str, Any]) -> tuple[float, float]:
    seed = team["seed"] if team["seed"] is not None else 99
    pct = team["pct"] if team["pct"] is not None else 0
    return seed, -pct


def normalize_standings(raw: Any) -> dict[str, Any]:
    children = [obj(child) for child in arr(obj(raw).get("children"))]
    conferences = []
    for child in children:
        conference_id = _conference_id(child)
        if not conference_id:
            continue
        teams = [team for team in map(_team_standing, arr(at(child, "standings", "entries"))) if team is not None]
        teams.sort(key=_standing_order)
        conferences.append({"id": conference_id, "name": _CONFERENCE_NAME[conference_id], "teams": teams})
    conferences.sort(key=lambda conference: 0 if conference["id"] == "east" else 1)
    season = text(at(children[0] if children else None, "standings", "seasonDisplayName"))
    return {"season": season, "conferences": conferences}
