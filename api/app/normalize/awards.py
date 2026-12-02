import re
from dataclasses import dataclass
from typing import Any

from app.normalize.athlete import is_numeric_id
from app.normalize.game import normalize_team_ref
from app.normalize.raw import arr, at, first_defined, http_url, num, obj, text
from app.normalize.season import season_label


@dataclass(frozen=True)
class AwardDef:
    id: str
    key: str
    name: str


AWARDS: tuple[AwardDef, ...] = (
    AwardDef("33", "mvp", "MVP da temporada"),
    AwardDef("43", "finals-mvp", "MVP das Finais"),
    AwardDef("35", "roy", "Calouro do ano"),
    AwardDef("39", "dpoy", "Defensor do ano"),
    AwardDef("40", "sixth", "Sexto homem do ano"),
    AwardDef("36", "mip", "Jogador que mais evoluiu"),
    AwardDef("297", "clutch", "Jogador decisivo do ano"),
    AwardDef("377", "cup-mvp", "MVP da Copa NBA"),
    AwardDef("53", "allstar-mvp", "MVP do All-Star"),
)
"""Prêmios individuais lidos na API core (`seasons/{ano}/awards/{id}`). Só prêmios de um vencedor."""

FINALS_WINS = 4
_FINALS_NOTE = re.compile(r"^NBA Finals\b", re.IGNORECASE)
_REF = {kind: re.compile(rf"/{kind}/([0-9]+)") for kind in ("athletes", "teams")}

_LEADER_CATEGORIES = (
    ("pointsPerGame", "pts", "Pontos por jogo"),
    ("reboundsPerGame", "reb", "Rebotes por jogo"),
    ("assistsPerGame", "ast", "Assistências por jogo"),
    ("stealsPerGame", "stl", "Roubos de bola por jogo"),
    ("blocksPerGame", "blk", "Tocos por jogo"),
    ("3PointsMadePerGame", "3pm", "Cestas de 3 por jogo"),
)
_LEADERS_PER_CATEGORY = 3


def _ref_id(ref: Any, kind: str) -> str | None:
    match = _REF[kind].search(text(obj(ref).get("$ref")) or "")
    return match.group(1) if match else None


def parse_award_refs(raw: Any) -> dict[str, Any] | None:
    """Prêmio como a core publica: só referências ($ref) ao atleta e ao time, sem nome."""
    award = obj(raw)
    if not text(award.get("id")):
        return None
    winners = [
        {"athleteId": _ref_id(winner.get("athlete"), "athletes"), "teamId": _ref_id(winner.get("team"), "teams")}
        for winner in map(obj, arr(award.get("winners")))
    ]
    return {"sourceName": text(award.get("name")), "winners": [w for w in winners if w["athleteId"] is not None]}


def athlete_brief(athlete: dict[str, Any]) -> dict[str, Any]:
    position = athlete["position"]
    return {
        "id": athlete["id"],
        "name": athlete["name"],
        "headshot": athlete["headshot"],
        "position": position["abbr"] if position else None,
    }


def build_award(
    definition: AwardDef,
    refs: dict[str, Any],
    athletes: dict[str, dict[str, Any]],
    teams: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    """Vencedor que não pôde ser resolvido devolve `None`: o chamador marca falha parcial, nunca um nome inventado."""
    winners = []
    for winner in refs["winners"]:
        athlete = athletes.get(winner["athleteId"])
        if athlete is None:
            return None
        winners.append({"athlete": athlete, "team": teams.get(winner["teamId"]) if winner["teamId"] else None})
    if not winners:
        return None
    return {"key": definition.key, "name": definition.name, "sourceName": refs["sourceName"], "winners": winners}


def find_finals(games: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Campeão pelas vitórias nos jogos "NBA Finals - Game N" encerrados; sem time com 4 vitórias, não há campeão."""
    finals = sorted(
        (
            game
            for game in games
            if game["state"] == "post"
            and _FINALS_NOTE.search(game["note"] or "")
            and not game["home"]["team"]["tbd"]
            and not game["away"]["team"]["tbd"]
        ),
        key=lambda game: game["date"],
    )
    if not finals:
        return None
    teams: dict[str, dict[str, Any]] = {}
    wins: dict[str, int] = {}
    for game in finals:
        for side in (game["home"], game["away"]):
            teams[side["team"]["id"]] = side["team"]
            if side["winner"]:
                wins[side["team"]["id"]] = wins.get(side["team"]["id"], 0) + 1
    if len(teams) != 2:
        return None
    a, b = teams
    if wins.get(a, 0) >= FINALS_WINS:
        champion_id = a
    elif wins.get(b, 0) >= FINALS_WINS:
        champion_id = b
    else:
        return None
    runner_up_id = b if champion_id == a else a
    return {
        "champion": teams[champion_id],
        "runnerUp": teams[runner_up_id],
        "wins": wins.get(champion_id, 0),
        "losses": wins.get(runner_up_id, 0),
        "decidedAt": finals[-1]["date"],
    }


def _leader_athlete(raw: Any) -> dict[str, Any] | None:
    athlete = obj(raw)
    athlete_id = text(athlete.get("id"))
    name = first_defined(text(athlete.get("displayName")), text(athlete.get("fullName")))
    if not is_numeric_id(athlete_id) or not name:
        return None
    position = text(at(athlete, "position", "abbreviation"))
    return {
        "id": athlete_id,
        "name": name,
        "headshot": http_url(at(athlete, "headshot", "href")),
        "position": position.upper() if position else None,
    }


def _leader_entry(leader: dict[str, Any]) -> dict[str, Any] | None:
    athlete = _leader_athlete(leader.get("athlete"))
    if athlete is None:
        return None
    team = normalize_team_ref(leader.get("team"))
    return {"athlete": athlete, "team": None if team["tbd"] else team, "value": num(leader.get("value"))}


def normalize_leaders(raw: Any) -> dict[str, Any] | None:
    """Líderes estatísticos da temporada (`site/v3/.../leaders`), que já trazem atleta e time resolvidos."""
    root = obj(raw)
    categories_raw = at(root, "leaders", "categories")
    year = num(at(root, "requestedSeason", "year"))
    if not isinstance(categories_raw, list) or year is None:
        return None
    by_name = {first_defined(text(category.get("name")), ""): category for category in map(obj, categories_raw)}
    categories = []
    for source, key, name in _LEADER_CATEGORIES:
        category = by_name.get(source)
        if category is None:
            continue
        entries = (_leader_entry(obj(leader)) for leader in arr(category.get("leaders")))
        leaders = [entry for entry in entries if entry is not None][:_LEADERS_PER_CATEGORY]
        if leaders:
            categories.append({"key": key, "name": name, "leaders": leaders})
    return {
        "year": year,
        "label": first_defined(text(at(root, "requestedSeason", "displayName")), season_label(year)),
        "categories": categories,
    }
