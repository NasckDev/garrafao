"""Atuações individuais do box score do resumo do jogo (`summary.boxscore.players`)."""

from typing import Any

from app.normalize.athlete import is_numeric_id
from app.normalize.game import normalize_game
from app.normalize.raw import arr, at, http_url, num, obj, text

Sides = tuple[dict[str, Any], dict[str, Any]]
_STAT_COLUMNS = {"pts": ("points", "PTS"), "reb": ("rebounds", "REB"), "ast": ("assists", "AST")}


def _column_indexes(group: dict[str, Any]) -> dict[str, int] | None:
    """Posição de cada estatística pelo nome estável (`keys`); o rótulo curto (`labels`) serve de reserva."""
    keys = [text(key) for key in arr(group.get("keys"))]
    labels = [text(label) for label in arr(group.get("labels"))]
    indexes = {}
    for field, (key, label) in _STAT_COLUMNS.items():
        if key in keys:
            indexes[field] = keys.index(key)
        elif label in labels:
            indexes[field] = labels.index(label)
        else:
            return None
    return indexes


def _side(game: dict[str, Any], team_id: str | None) -> Sides | None:
    if team_id == game["home"]["team"]["id"]:
        return game["home"], game["away"]
    if team_id == game["away"]["team"]["id"]:
        return game["away"], game["home"]
    return None


def _performance(
    entry: dict[str, Any], indexes: dict[str, int], game: dict[str, Any], sides: Sides
) -> dict[str, Any] | None:
    if entry.get("didNotPlay") is True:
        return None
    athlete = obj(entry.get("athlete"))
    athlete_id = text(athlete.get("id"))
    name = text(athlete.get("displayName"))
    stats = arr(entry.get("stats"))
    values = {field: num(stats[i]) if i < len(stats) else None for field, i in indexes.items()}
    if not is_numeric_id(athlete_id) or not name or any(value is None for value in values.values()):
        return None
    own, rival = sides
    return {
        "athlete": {"id": athlete_id, "name": name, "headshot": http_url(at(athlete, "headshot", "href"))},
        "team": {"id": own["team"]["id"], "abbr": own["team"]["abbr"]},
        **values,
        "game": {
            "id": game["id"],
            "opponent": {"id": rival["team"]["id"], "abbr": rival["team"]["abbr"]},
            "teamScore": own["score"],
            "opponentScore": rival["score"],
        },
    }


def box_score_performances(raw: Any) -> list[dict[str, Any]] | None:
    """Uma linha por jogador que entrou em quadra. `None` quando o resumo não traz o jogo."""
    summary = obj(raw)
    game = normalize_game(summary.get("header"))
    if game is None:
        return None
    performances = []
    for team_entry in map(obj, arr(at(summary, "boxscore", "players"))):
        sides = _side(game, text(at(team_entry, "team", "id")))
        group = obj(at(team_entry, "statistics", 0))
        indexes = _column_indexes(group)
        if sides is None or indexes is None:
            continue
        for entry in map(obj, arr(group.get("athletes"))):
            performance = _performance(entry, indexes, game, sides)
            if performance is not None:
                performances.append(performance)
    return performances


def rank_performances(performances: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    """Melhores atuações: pontos + rebotes + assistências; empate por pontos, depois pelo id do jogador."""

    def order(item: dict[str, Any]) -> tuple[float, float, str]:
        return -(item["pts"] + item["reb"] + item["ast"]), -item["pts"], item["athlete"]["id"]

    return sorted(performances, key=order)[:limit]
