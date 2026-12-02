"""
Endereços de origem (porta de server/origin.ts). Cada URL é montada aqui a partir de parâmetros já validados:
o cliente nunca envia uma URL, só escolhe uma rota da lista fechada (sem SSRF).
"""

from urllib.parse import quote

SITE = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba"
STANDINGS = "https://site.api.espn.com/apis/v2/sports/basketball/nba/standings"
COMMON = "https://site.web.api.espn.com/apis/common/v3"
CORE = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba"
SITE_V3 = "https://site.api.espn.com/apis/site/v3/sports/basketball/nba"

ORIGIN_HOSTS = frozenset({"site.api.espn.com", "site.web.api.espn.com", "sports.core.api.espn.com"})

NBA_CUP_TOURNAMENT_ID = "1"
MONTH_LIMIT = 400
NEWS_LIMIT = 20
SEARCH_LIMIT = 10
LEADERS_LIMIT = 3
_URI_COMPONENT_SAFE = "-_.!~*'()"


def scoreboard_day(date: str) -> str:
    return f"{SITE}/scoreboard?dates={date}"


def scoreboard_month(month: str) -> str:
    return f"{SITE}/scoreboard?dates={month}&limit={MONTH_LIMIT}"


def summary(event_id: str) -> str:
    return f"{SITE}/summary?event={event_id}"


def standings() -> str:
    return STANDINGS


def news() -> str:
    return f"{SITE}/news?limit={NEWS_LIMIT}"


def teams() -> str:
    return f"{SITE}/teams"


def roster(team_id: str) -> str:
    return f"{SITE}/teams/{team_id}/roster"


def athlete(athlete_id: str) -> str:
    return f"{COMMON}/sports/basketball/nba/athletes/{athlete_id}"


def overview(athlete_id: str) -> str:
    return f"{COMMON}/sports/basketball/nba/athletes/{athlete_id}/overview"


def search(query: str) -> str:
    encoded = quote(query, safe=_URI_COMPONENT_SAFE)
    return f"{COMMON}/search?query={encoded}&limit={SEARCH_LIMIT}&type=player&sport=basketball&league=nba"


def season(year: int) -> str:
    return f"{CORE}/seasons/{year}"


def draft_core(year: int) -> str:
    return f"{CORE}/seasons/{year}/draft"


def draft_site(year: int) -> str:
    return f"{SITE}/draft?season={year}"


def cup_tournament() -> str:
    return f"{CORE}/tournaments/{NBA_CUP_TOURNAMENT_ID}"


def cup_season(year: int) -> str:
    return f"{CORE}/tournaments/{NBA_CUP_TOURNAMENT_ID}/seasons/{year}"


def award(year: int, award_id: str) -> str:
    return f"{CORE}/seasons/{year}/awards/{award_id}"


def leaders(season_year: int) -> str:
    return f"{SITE_V3}/leaders?season={season_year}&limit={LEADERS_LIMIT}"
