"""
Contrato com o v1 e com o front: mesmo JSON (texto idêntico) que o proxy v1 sobre as mesmas fixtures,
modelos Pydantic que aceitam cada resposta, OpenAPI exportado em dia e migração igual ao esquema da API.
"""

import json
import re
from pathlib import Path
from typing import Any

import pytest
from pydantic import TypeAdapter

from app import models
from app.pg import SCHEMA_STATEMENTS
from scripts import export_openapi, migrate
from tests.support import Api

GOLDEN = Path(__file__).parent / "golden"
V1 = json.loads((GOLDEN / "v1.json").read_text(encoding="utf-8"))
"""Gerado por api/scripts/golden_v1.mts a partir de server/handler.ts."""

RESPONSE_MODELS: list[tuple[str, Any]] = [
    ("/api/v1/scoreboard?date=", models.Scoreboard),
    ("/api/v1/games/", models.GameDetail),
    ("/api/v1/standings", models.Standings),
    ("/api/v1/news", list[models.NewsItem]),
    ("/api/v1/teams/25/roster", models.Roster),
    ("/api/v1/teams", list[models.TeamRef]),
    ("/api/v1/players?ids=", models.PlayersBatch),
    ("/overview", models.AthleteStats),
    ("/api/v1/players/", models.Athlete),
    ("/api/v1/search?q=", list[models.SearchHit]),
    ("/api/v1/seasons/", models.SeasonInfo),
    ("/api/v1/draft/", models.DraftInfo),
    ("/api/v1/events/", models.SeasonEvents),
    ("/api/v1/awards/", models.SeasonAwards),
    ("/api/v1/leaders/", models.SeasonLeaders),
]


ACCOUNT_PREFIXES = ("/api/v1/me", "/api/v1/auth/", "/api/v1/challenge/", "/api/v1/nicknames/")


def compact(body: Any) -> str:
    return json.dumps(body, ensure_ascii=False, separators=(",", ":"))


def model_for(path: str) -> Any:
    return next(model for marker, model in RESPONSE_MODELS if marker in path)


@pytest.mark.parametrize("path", list(V1))
def test_same_json_status_and_cache_as_v1(api: Api, path: str) -> None:
    expected = V1[path]
    res = api.get(path)
    assert res.status_code == expected["status"]
    assert res.headers["cache-control"] == expected["cache"]
    assert compact(res.json()) == compact(expected["body"])


@pytest.mark.parametrize("path", [path for path, case in V1.items() if case["status"] == 200])
def test_every_response_fits_its_model(path: str) -> None:
    TypeAdapter(model_for(path)).validate_python(V1[path]["body"])


def test_error_bodies_fit_api_error() -> None:
    for case in V1.values():
        if case["status"] != 200:
            models.ApiError.model_validate(case["body"])


def test_openapi_lists_every_route_with_its_model(api: Api) -> None:
    schema = api.get("/api/v1/openapi.json").json()
    assert len(schema["paths"]) == 43
    draft = schema["components"]["schemas"]["DraftAthlete"]
    assert "from" in draft["properties"] and "from_" not in draft["properties"]
    assert "HTTPValidationError" not in schema["components"]["schemas"]
    for path, operations in schema["paths"].items():
        if not path.startswith(("/api/v1/polls/", "/api/v1/groups", "/api/v1/push/", *ACCOUNT_PREFIXES)):
            assert set(operations["get"]["responses"]) == {"200", "400", "404", "502"}
    vote = schema["paths"]["/api/v1/polls/{gameId}"]["post"]
    assert set(vote["responses"]) == {"200", "400", "403", "404", "409", "413", "415", "429", "502", "503"}
    assert vote["requestBody"]["content"]["application/json"]["schema"]["$ref"].endswith("/PollVote")


def test_openapi_has_nothing_sensitive(api: Api) -> None:
    text = api.get("/api/v1/openapi.json").text.lower()
    for secret in ("espn.com", "database_url", "rate_limit_secret", "postgres", "select ", "insert "):
        assert secret not in text


def test_exported_openapi_is_up_to_date() -> None:
    assert export_openapi.OUTPUT.read_text(encoding="utf-8") == export_openapi.render()


def _statements(sql: str) -> list[str]:
    without_comments = "\n".join(line for line in sql.splitlines() if not line.lstrip().startswith("--"))
    return [re.sub(r"\s+", " ", part).strip() for part in without_comments.split(";") if part.strip()]


def test_migration_file_matches_the_schema_the_api_ensures() -> None:
    files = migrate.migration_files()
    names = [path.name for path in files]
    assert names == [
        "001_last_good.sql",
        "002_poll_votes.sql",
        "003_rate_limits.sql",
        "004_groups.sql",
        "005_push_subs.sql",
        "006_accounts.sql",
        "007_challenge.sql",
        "008_google_profile.sql",
        "009_user_state.sql",
    ]
    statements = [statement for path in files for statement in _statements(path.read_text(encoding="utf-8"))]
    assert statements == [re.sub(r"\s+", " ", s) for s in SCHEMA_STATEMENTS]
    assert migrate.pending(set(names)) == []
