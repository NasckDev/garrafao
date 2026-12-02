import re
from typing import Any

from app.normalize.raw import arr, at, first_defined, hex_color, http_url, num, obj, text

TBD_TEAM: dict[str, Any] = {
    "id": "0",
    "abbr": "A definir",
    "name": "A definir",
    "shortName": "A definir",
    "logo": None,
    "color": None,
    "altColor": None,
    "tbd": True,
}

_STATES = {"pre", "in", "post"}
_STATUS = {
    "STATUS_SCHEDULED": "scheduled",
    "STATUS_IN_PROGRESS": "live",
    "STATUS_HALFTIME": "halftime",
    "STATUS_END_PERIOD": "end-period",
    "STATUS_FINAL": "final",
    "STATUS_FINAL_OVERTIME": "final",
    "STATUS_POSTPONED": "postponed",
    "STATUS_CANCELED": "canceled",
    "STATUS_FORFEIT": "canceled",
    "STATUS_DELAYED": "delayed",
    "STATUS_RAIN_DELAY": "delayed",
}
_STATUS_BY_STATE = {"in": "live", "post": "final", "pre": "scheduled"}
_ALL_STAR = re.compile("all-star", re.IGNORECASE)
_NBA_CUP = re.compile("nba cup", re.IGNORECASE)


def _team_logo(team: dict[str, Any]) -> str | None:
    """Logo padrão: aceita `logo` (string) ou a lista `logos` (prefere a marcada como default)."""
    direct = http_url(team.get("logo"))
    if direct:
        return direct
    logos = [obj(logo) for logo in arr(team.get("logos"))]
    preferred = next((logo for logo in logos if "default" in arr(logo.get("rel"))), logos[0] if logos else None)
    return http_url(preferred.get("href")) if preferred is not None else None


def normalize_team_ref(raw: Any) -> dict[str, Any]:
    team = obj(raw)
    team_id = text(team.get("id"))
    abbr = text(team.get("abbreviation"))
    if not team_id or not abbr or team_id.startswith("-") or abbr == "TBD":
        return dict(TBD_TEAM)
    name = first_defined(text(team.get("displayName")), text(team.get("name")), abbr)
    return {
        "id": team_id,
        "abbr": abbr.upper(),
        "name": name,
        "shortName": first_defined(text(team.get("shortDisplayName")), text(team.get("name")), name),
        "logo": _team_logo(team),
        "color": hex_color(team.get("color")),
        "altColor": hex_color(team.get("alternateColor")),
        "tbd": False,
    }


def _game_status(name: str | None, state: str) -> str:
    """Traduz o código de status da ESPN para um estado nosso; o texto exibido é montado no cliente, em pt-BR."""
    if name in _STATUS:
        return _STATUS[name]
    return _STATUS_BY_STATE.get(state, "unknown")


def _game_kind(competition_type: str | None, note: str | None, season_slug: str | None) -> str:
    if competition_type == "ALLSTAR" or _ALL_STAR.search(note or ""):
        return "allstar"
    if competition_type == "CC" or _NBA_CUP.search(note or ""):
        return "cup"
    if season_slug == "preseason":
        return "preseason"
    if season_slug == "play-in-season":
        return "playin"
    if season_slug == "post-season":
        return "playoffs"
    return "regular"


def _competitor(raw: Any) -> dict[str, Any]:
    c = obj(raw)
    records = [obj(r) for r in arr(first_defined(c.get("records"), c.get("record")))]
    total = next(
        (r for r in records if r.get("type") == "total" or r.get("name") == "overall"),
        records[0] if records else None,
    )
    linescores = [
        first_defined(num(obj(line).get("value")), num(obj(line).get("displayValue")))
        for line in arr(c.get("linescores"))
    ]
    return {
        "team": normalize_team_ref(c.get("team")),
        "homeAway": "away" if c.get("homeAway") == "away" else "home",
        "score": num(c.get("score")),
        "linescores": [value for value in linescores if value is not None],
        "winner": c.get("winner") is True,
        "record": first_defined(text(total.get("summary")), text(total.get("displayValue")))
        if total is not None
        else None,
    }


def normalize_game(raw: Any) -> dict[str, Any] | None:
    """
    Normaliza um evento. Aceita tanto o item do placar (`scoreboard.events[]`) quanto o
    cabeçalho do resumo (`summary.header`), que trazem o mesmo núcleo com pequenas diferenças.
    """
    event = obj(raw)
    competition = obj(at(event, "competitions", 0))
    game_id = first_defined(text(event.get("id")), text(competition.get("id")))
    date = first_defined(text(competition.get("date")), text(event.get("date")))
    competitors = [_competitor(c) for c in arr(competition.get("competitors"))]
    home = next((c for c in competitors if c["homeAway"] == "home"), None)
    away = next((c for c in competitors if c["homeAway"] == "away"), None)
    if not game_id or not date or home is None or away is None:
        return None

    status = obj(first_defined(event.get("status"), competition.get("status")))
    status_type = obj(status.get("type"))
    raw_state = text(status_type.get("state"))
    state = raw_state if raw_state in _STATES else "pre"
    note = text(at(competition, "notes", 0, "headline"))
    season_slug = text(at(event, "season", "slug"))

    return {
        "id": game_id,
        "date": date,
        "timeValid": competition.get("timeValid") is not False and event.get("timeValid") is not False,
        "state": state,
        "status": _game_status(text(status_type.get("name")), state),
        "period": first_defined(num(status.get("period")), 0),
        "clock": text(status.get("displayClock")) if state == "in" else None,
        "detail": first_defined(text(status_type.get("shortDetail")), text(status_type.get("detail")), ""),
        "kind": _game_kind(text(at(competition, "type", "abbreviation")), note, season_slug),
        "note": note,
        "venue": text(at(competition, "venue", "fullName")),
        "home": home,
        "away": away,
    }


def normalize_game_list(raw: Any) -> list[dict[str, Any]]:
    """Lista de jogos de um mês inteiro (usada para achar NBA Cup e All-Star no calendário)."""
    games = (normalize_game(event) for event in arr(obj(raw).get("events")))
    return [game for game in games if game is not None]


def normalize_scoreboard(raw: Any, date: str) -> dict[str, Any]:
    games = sorted(normalize_game_list(raw), key=lambda game: (game["date"], game["id"]))
    return {"date": date, "games": games, "hasLive": any(game["state"] == "in" for game in games)}
