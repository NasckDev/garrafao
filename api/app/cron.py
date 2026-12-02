"""
Tarefa diária (Vercel Cron, `Authorization: Bearer $CRON_SECRET`): apura os palpites pendentes e manda o aviso
de jogo do dia. Sem `CRON_SECRET` configurado, ninguém executa (401).
"""

import hmac
import os

from fastapi import Request
from fastapi.responses import JSONResponse

from app.groups.settle import settle_pending
from app.push.service import notify_today
from app.service import NO_STORE, Deps, error_response, reject_extra_query

CRON_SETTLE_LIMIT = 100
UNAUTHORIZED = "Não autorizado."
UNAVAILABLE = "Tarefa indisponível: banco não configurado."


def _authorized(request: Request) -> bool:
    secret = os.environ.get("CRON_SECRET", "")
    received = request.headers.get("authorization", "")
    return bool(secret) and hmac.compare_digest(received.encode(), f"Bearer {secret}".encode())


async def daily(request: Request) -> JSONResponse:
    if not _authorized(request):
        return error_response(401, UNAUTHORIZED)
    if rejected := reject_extra_query(request, ()):
        return rejected
    deps: Deps = request.app.state.deps.get()
    if deps.database is None:
        return error_response(503, UNAVAILABLE)
    now = deps.now()
    report = {"settled": 0, "notified": 0, "removed": 0, "failed": 0}
    try:
        report["settled"] = await settle_pending(deps, deps.database, now, CRON_SETTLE_LIMIT, None)
    except Exception as error:
        deps.log(f"[api/v1] cron settle failed: {type(error).__name__}")
    try:
        report.update(await notify_today(deps, deps.database, now))
    except Exception as error:
        deps.log(f"[api/v1] cron notify failed: {type(error).__name__}")
    return JSONResponse(report, headers={"Cache-Control": NO_STORE})
