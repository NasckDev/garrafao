"""
Inscrição em avisos de jogo por Web Push (por times) e o aviso diário "Hoje tem X x Y às HH:MM" (horário de
Brasília), no máximo um por inscrição por dia. Inscrição que o serviço de push dá como morta (404/410) é apagada.
"""

import asyncio
import time
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from fastapi import Request
from fastapi.responses import JSONResponse, Response

from app.espn import origin
from app.espn.client import fetch_json
from app.jscompat import parse_date
from app.limits import Limit, client_of, rate_limited
from app.normalize.athlete import normalize_teams
from app.normalize.game import normalize_scoreboard
from app.ops.base import league_day
from app.push.sender import (
    PushHostRefused,
    create_push_client,
    push_endpoint_allowed,
    send_push,
    valid_keys,
    vapid_from_env,
    vapid_signer,
)
from app.push.sql import PushStore, PushSub
from app.service import NO_STORE, Deps, error_response, reject_extra_query
from app.store import DB_TIMEOUT_S

BRASILIA = ZoneInfo("America/Sao_Paulo")
SUBSCRIBE_PER_CLIENT: Limit = (20, 3600)
TEAMS_TTL_S = 24 * 3600
MAX_PUSH_PER_RUN = 300
PUSH_CONCURRENCY = 10
NOTIFY_BUDGET_S = 40.0
KEY_CACHE = "public, max-age=0, s-maxage=3600"
PUSH_MESSAGES = {
    "invalidEndpoint": "Inscrição inválida: endpoint fora dos serviços de push aceitos.",
    "invalidKeys": "Inscrição inválida: chaves p256dh e auth malformadas.",
    "invalidTeams": "Times inválidos: envie de 1 a 30 siglas da NBA.",
    "unavailable": "Avisos indisponíveis no momento.",
}
NOTIFICATION_TITLE = "Garrafão"
NOTIFICATION_URL = "/"


async def _team_abbrs(deps: Deps) -> set[str]:
    """Siglas dos 30 times pela ESPN, guardadas por 1 dia em cada instância."""
    cached = deps.memo.get("team-abbrs")
    if cached is not None and time.monotonic() - cached[0] < TEAMS_TTL_S:
        return cached[1]
    abbrs = {team["abbr"] for team in normalize_teams(await fetch_json(deps.client, origin.teams()))}
    if abbrs:
        deps.memo["team-abbrs"] = (time.monotonic(), abbrs)
    return abbrs


async def subscribe(
    request: Request, endpoint: str, p256dh: str, auth: str, teams: list[str], device: str
) -> JSONResponse | Response:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    if not push_endpoint_allowed(endpoint):
        return error_response(400, PUSH_MESSAGES["invalidEndpoint"])
    if not valid_keys(p256dh, auth):
        return error_response(400, PUSH_MESSAGES["invalidKeys"])
    wanted = sorted({team.upper() for team in teams})
    if not 1 <= len(wanted) <= 30:
        return error_response(400, PUSH_MESSAGES["invalidTeams"])
    if deps.database is None:
        return error_response(503, PUSH_MESSAGES["unavailable"])
    db = deps.database
    if limited := await rate_limited(deps, db, [(f"push:{client_of(request)}", SUBSCRIBE_PER_CLIENT)]):
        return limited
    try:
        known = await _team_abbrs(deps)
    except Exception as error:
        deps.log(f"[api/v1] op=push-teams origin failure: {type(error).__name__}")
        return error_response(503, PUSH_MESSAGES["unavailable"])
    if not known or any(team not in known for team in wanted):
        return error_response(400, PUSH_MESSAGES["invalidTeams"])
    try:
        async with asyncio.timeout(DB_TIMEOUT_S):
            await db.save_subscription(endpoint, p256dh, auth, wanted, device)
    except Exception as error:
        deps.log(f"[api/v1] push subscribe failed: {type(error).__name__}")
        return error_response(503, PUSH_MESSAGES["unavailable"])
    return Response(status_code=204, headers={"Cache-Control": NO_STORE})


async def unsubscribe(request: Request, endpoint: str) -> JSONResponse | Response:
    deps: Deps = request.app.state.deps.get()
    if rejected := reject_extra_query(request, ()):
        return rejected
    if not push_endpoint_allowed(endpoint):
        return error_response(400, PUSH_MESSAGES["invalidEndpoint"])
    if deps.database is None:
        return error_response(503, PUSH_MESSAGES["unavailable"])
    db = deps.database
    if limited := await rate_limited(deps, db, [(f"push:{client_of(request)}", SUBSCRIBE_PER_CLIENT)]):
        return limited
    try:
        async with asyncio.timeout(DB_TIMEOUT_S):
            await db.delete_subscription(endpoint)
    except Exception as error:
        deps.log(f"[api/v1] push unsubscribe failed: {type(error).__name__}")
        return error_response(503, PUSH_MESSAGES["unavailable"])
    return Response(status_code=204, headers={"Cache-Control": NO_STORE})


def public_key(request: Request) -> JSONResponse:
    if rejected := reject_extra_query(request, ()):
        return rejected
    config = vapid_from_env()
    if config is None:
        return error_response(503, PUSH_MESSAGES["unavailable"])
    return JSONResponse({"publicKey": config.public_key}, headers={"Cache-Control": KEY_CACHE})


def _kickoff(game: dict[str, Any]) -> str:
    start = parse_date(game["date"])
    if not game["timeValid"] or start is None:
        return "(horário a definir)"
    return f"às {start.astimezone(BRASILIA).strftime('%H:%M')}"


def message_for(sub: PushSub, games: list[dict[str, Any]]) -> dict[str, str] | None:
    """Um aviso com todos os jogos do dia dos times da inscrição; mandante primeiro, como no Brasil."""
    teams = set(sub.teams)
    mine = [g for g in games if g["home"]["team"]["abbr"] in teams or g["away"]["team"]["abbr"] in teams]
    if not mine:
        return None
    lines = [f"{g['home']['team']['abbr']} x {g['away']['team']['abbr']} {_kickoff(g)}" for g in mine]
    return {"title": NOTIFICATION_TITLE, "body": "Hoje tem " + "; ".join(lines), "url": NOTIFICATION_URL}


async def notify_today(deps: Deps, db: PushStore, now: datetime) -> dict[str, int]:
    """Avisa as inscrições cujos times jogam hoje (dia da liga). Limite de envios e prazo total por execução."""
    report = {"notified": 0, "removed": 0, "failed": 0}
    config = vapid_from_env()
    if config is None:
        deps.log("[api/v1] push skipped: VAPID not configured")
        return report
    day = league_day(now)
    board = normalize_scoreboard(await fetch_json(deps.client, origin.scoreboard_day(day)), day)
    games = [game for game in board["games"] if game["state"] == "pre" and not game["home"]["team"]["tbd"]]
    teams = sorted({game[side]["team"]["abbr"] for game in games for side in ("home", "away")})
    if not teams:
        return report
    subs = await db.subscriptions_to_notify(day, teams, MAX_PUSH_PER_RUN)
    signer = vapid_signer(config)
    semaphore = asyncio.Semaphore(PUSH_CONCURRENCY)

    async def deliver(sub: PushSub, client: httpx.AsyncClient) -> None:
        message = message_for(sub, games)
        if message is None:
            return
        async with semaphore:
            try:
                status = await send_push(
                    client, signer, config.subject, sub.endpoint, sub.p256dh, sub.auth, message, now
                )
            except (httpx.HTTPError, PushHostRefused) as error:
                deps.log(f"[api/v1] push send failed: {type(error).__name__}")
                report["failed"] += 1
                return
        try:
            if status in (404, 410):
                await db.delete_subscription(sub.endpoint)
                report["removed"] += 1
            elif 200 <= status < 300:
                await db.mark_notified(sub.endpoint, day, now)
                report["notified"] += 1
            else:
                deps.log(f"[api/v1] push send failed: status {status}")
                report["failed"] += 1
        except Exception as error:
            deps.log(f"[api/v1] push bookkeeping failed: {type(error).__name__}")
            report["failed"] += 1

    async with create_push_client(deps.push_transport) as client:
        try:
            async with asyncio.timeout(NOTIFY_BUDGET_S):
                await asyncio.gather(*(deliver(sub, client) for sub in subs))
        except TimeoutError:
            deps.log("[api/v1] push run hit its time budget")
    return report
