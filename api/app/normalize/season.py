import re
from datetime import UTC, datetime
from typing import Any

from app.jscompat import parse_date
from app.normalize.game import normalize_team_ref
from app.normalize.raw import arr, at, first_defined, http_url, num, obj, text

_PHASES = {
    "preseason": ("preseason", "Pré-temporada"),
    "regular-season": ("regular", "Temporada regular"),
    "play-in-season": ("playin", "Play-in"),
    "post-season": ("playoffs", "Playoffs"),
    "off-season": ("offseason", "Entressafra"),
}
_DRAFT_STATUS = {"SCHEDULED": "Agendado", "IN_PROGRESS": "Em andamento", "COMPLETED": "Encerrado"}
_MAX_SEASON_MONTHS = 14
_QUARTER = re.compile("quarter", re.IGNORECASE)
_SEMI = re.compile("semi", re.IGNORECASE)
_FINAL = re.compile("championship|final", re.IGNORECASE)
_GROUP = re.compile("group", re.IGNORECASE)


def season_label(year: int | float) -> str:
    return f"{year - 1}-{str(year)[2:]}"


def month_stamp(moment: datetime) -> str:
    return f"{moment.year}{moment.month:02d}"


def _phase(raw: dict[str, Any]) -> dict[str, Any]:
    slug = first_defined(text(raw.get("slug")), "")
    known = _PHASES.get(slug)
    return {
        "id": first_defined(text(raw.get("id")), slug),
        "slug": known[0] if known else "other",
        "name": known[1] if known else first_defined(text(raw.get("name")), slug),
        "start": text(raw.get("startDate")),
        "end": text(raw.get("endDate")),
    }


def normalize_season(raw: Any) -> dict[str, Any] | None:
    season = obj(raw)
    year = num(season.get("year"))
    if year is None:
        return None
    phases = sorted(
        (_phase(obj(item)) for item in arr(at(season, "types", "items"))),
        key=lambda phase: phase["start"] or "",
    )
    return {
        "year": year,
        "label": first_defined(text(season.get("displayName")), season_label(year)),
        "start": text(season.get("startDate")),
        "end": text(season.get("endDate")),
        "phases": phases,
    }


def season_months(season: dict[str, Any]) -> list[str]:
    """Meses (YYYYMM) cobertos pela temporada, do início ao fim publicados pela fonte."""
    if not season["start"] or not season["end"]:
        return []
    start = parse_date(season["start"])
    end = parse_date(season["end"])
    if start is None or end is None or end < start:
        return []
    months: list[str] = []
    cursor = datetime(start.year, start.month, 1, tzinfo=UTC)
    while cursor <= end and len(months) < _MAX_SEASON_MONTHS:
        months.append(month_stamp(cursor))
        cursor = datetime(cursor.year + cursor.month // 12, cursor.month % 12 + 1, 1, tzinfo=UTC)
    return months


def _draft_state(value: Any) -> str | None:
    state = text(value)
    return state if state in ("pre", "in", "post") else None


def _draft_pick(pick: dict[str, Any], teams: dict[str, Any], positions: dict[str, str | None]) -> dict[str, Any] | None:
    overall = num(pick.get("overall"))
    round_number = num(pick.get("round"))
    number = num(pick.get("pick"))
    if overall is None or round_number is None or number is None:
        return None
    athlete = obj(pick.get("athlete"))
    name = text(athlete.get("displayName"))
    return {
        "overall": overall,
        "round": round_number,
        "pick": number,
        "team": teams.get(first_defined(text(pick.get("teamId")), "")),
        "athlete": (
            {
                "name": name,
                "position": positions.get(first_defined(text(at(athlete, "position", "id")), "")),
                "from": first_defined(
                    text(at(athlete, "team", "shortDisplayName")),
                    text(at(athlete, "team", "location")),
                    text(athlete.get("leagueAffiliation")),
                ),
                "headshot": http_url(at(athlete, "headshot", "href")),
            }
            if name
            else None
        ),
        "traded": pick.get("traded") is True,
        "tradeNote": text(pick.get("tradeNote")),
    }


def normalize_draft(core_raw: Any, site_raw: Any) -> dict[str, Any] | None:
    """
    Draft: datas, rodadas e situação vêm da API core; as escolhas (com nome do atleta,
    já resolvido) vêm do endpoint `site/draft`, o mesmo que alimenta a página da ESPN.
    """
    core = obj(core_raw)
    site = obj(site_raw)
    year = first_defined(num(core.get("year")), num(site.get("year")))
    if year is None:
        return None

    teams = {team["id"]: team for team in map(normalize_team_ref, arr(site.get("teams"))) if not team["tbd"]}
    positions = {
        first_defined(text(pos.get("id")), ""): text(pos.get("abbreviation"))
        for pos in map(obj, arr(site.get("positions")))
    }
    picks = [
        pick for pick in (_draft_pick(obj(p), teams, positions) for p in arr(site.get("picks"))) if pick is not None
    ]
    picks.sort(key=lambda pick: pick["overall"])

    status = obj(site.get("status"))
    status_name = text(status.get("name"))
    return {
        "year": year,
        "name": first_defined(
            text(core.get("shortDisplayName")), text(site.get("shortDisplayName")), f"{year} NBA Draft"
        ),
        "start": text(core.get("startDate")),
        "end": text(core.get("endDate")),
        "rounds": first_defined(num(core.get("numberOfRounds")), num(site.get("rounds"))),
        "state": _draft_state(status.get("state")),
        "statusText": (
            first_defined(_DRAFT_STATUS.get(status_name), text(status.get("description"))) if status_name else None
        ),
        "picks": picks,
    }


def _stage_of(game: dict[str, Any]) -> str | None:
    note = game["note"] or ""
    if game["kind"] == "allstar":
        return "allstar"
    if game["kind"] != "cup":
        return None
    if _QUARTER.search(note):
        return "quarterfinal"
    if _SEMI.search(note):
        return "semifinal"
    if _FINAL.search(note):
        return "final"
    if _GROUP.search(note):
        return "group"
    return None


def build_season_events(
    season: dict[str, Any],
    cup_tournament: Any,
    cup_season: Any,
    months: list[tuple[str, list[dict[str, Any]] | None]],
) -> dict[str, Any]:
    """
    Monta a aba de eventos só com o que a fonte publica: fases da temporada (core),
    NBA Cup e All-Star identificados pelas notas oficiais dos jogos no calendário mês a mês.
    """
    events: list[dict[str, Any]] = []
    seen: set[str] = set()
    for _, games in months:
        for game in games or []:
            stage = _stage_of(game)
            if not stage or game["id"] in seen:
                continue
            seen.add(game["id"])
            events.append({"stage": stage, "label": game["note"] or "", "game": game})
    events.sort(key=lambda event: event["game"]["date"])
    group = [event for event in events if event["stage"] == "group"]
    return {
        "season": season,
        "cup": {
            "name": text(obj(cup_tournament).get("displayName")),
            "rounds": num(obj(cup_season).get("numberOfRounds")),
            "group": (
                {"count": len(group), "first": group[0]["game"]["date"], "last": group[-1]["game"]["date"]}
                if group
                else None
            ),
            "knockout": [event for event in events if event["stage"] in ("quarterfinal", "semifinal", "final")],
        },
        "allStar": [event for event in events if event["stage"] == "allstar"],
        "months": {
            "scanned": [month for month, games in months if games is not None],
            "failed": [month for month, games in months if games is None],
        },
    }
