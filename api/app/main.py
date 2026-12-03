import json
import logging
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, FastAPI, Path, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException

from app import cron, models
from app.accounts import google, passkeys, recovery
from app.accounts import groups as account_groups_service
from app.accounts import service as accounts
from app.accounts import state as account_state_service
from app.challenge import service as challenge
from app.espn.client import create_client
from app.groups import service as groups
from app.polls import POLL_MESSAGES, cast_vote, poll_counts
from app.push import service as push
from app.security import ERROR_MESSAGES, EdgeGuard, RateLimiter
from app.service import MESSAGES, NO_STORE, STALE_HEADER, Deps, DepsHolder, error_response, run_operation
from app.store import Database, LastGood, store_from_env

logger = logging.getLogger("garrafao.api")
INVALID_BODY = "Dados inválidos: confira os campos enviados."

ERRORS: dict[int | str, dict[str, Any]] = {
    400: {"model": models.ApiError, "description": "Parâmetro inválido ou não aceito."},
    404: {"model": models.ApiError, "description": "Id inexistente na origem."},
    502: {"model": models.ApiError, "description": "A ESPN falhou e não há último dado bom."},
}
SUCCESS_HEADERS = {
    "Cache-Control": {
        "description": "Política de CDN da operação (s-maxage e stale-while-revalidate).",
        "schema": {"type": "string"},
    },
    STALE_HEADER: {
        "description": "Presente só quando a ESPN falhou e a resposta é o último dado bom; data ISO da cópia.",
        "schema": {"type": "string", "format": "date-time"},
    },
}

POLL_ERRORS: dict[int | str, dict[str, Any]] = {
    400: {"model": models.ApiError, "description": "Id do jogo ou voto inválido."},
    404: {"model": models.ApiError, "description": "Jogo inexistente na origem."},
    403: {"model": models.ApiError, "description": "Origem não permitida."},
    409: {"model": models.ApiError, "description": "O jogo já começou: votação encerrada."},
    413: {"model": models.ApiError, "description": "Corpo maior que 1 KB."},
    415: {"model": models.ApiError, "description": "Corpo que não é application/json."},
    429: {"model": models.ApiError, "description": "Limite de votos estourado (ver Retry-After)."},
    502: {"model": models.ApiError, "description": "A ESPN falhou ao confirmar se o jogo já começou."},
    503: {"model": models.ApiError, "description": "Sem banco configurado ou banco indisponível."},
}

YearPath = Annotated[str, Path(description="Ano em que a temporada termina (2027 = 2026-27).")]
GamePath = Annotated[str, Path(description="Id do jogo na ESPN.")]
CodePath = Annotated[str, Path(description="Convite do grupo.")]

WRITE_ERRORS: dict[int | str, dict[str, Any]] = {
    403: {"model": models.ApiError, "description": "Origem não permitida."},
    413: {"model": models.ApiError, "description": "Corpo maior que 1 KB."},
    415: {"model": models.ApiError, "description": "Corpo que não é application/json."},
    429: {"model": models.ApiError, "description": "Limite de taxa estourado (ver Retry-After)."},
    503: {"model": models.ApiError, "description": "Sem banco configurado ou banco indisponível."},
}
BEARER = {"security": [{"memberToken": []}, {"session": []}]}
SESSION = {"security": [{"session": []}]}
SESSION_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": models.ApiError, "description": "Sem sessão (cookie gsid ausente, forjado ou expirado)."},
    503: {"model": models.ApiError, "description": "Sem banco configurado ou banco indisponível."},
}
SESSION_WRITE = {**WRITE_ERRORS, 401: SESSION_ERRORS[401]}
DATE_QUERY = {
    "name": "date",
    "in": "query",
    "required": False,
    "schema": {"type": "string"},
    "description": "AAAAMMDD.",
}


def _error(description: str) -> dict[str, Any]:
    return {"model": models.ApiError, "description": description}


PlayerPath = Annotated[str, Path(description="Id do jogador na ESPN.")]


def _doc(model: Any, summary: str, query: tuple[str, str] | None = None) -> dict[str, Any]:
    doc: dict[str, Any] = {
        "response_model": model,
        "summary": summary,
        "responses": {200: {"headers": SUCCESS_HEADERS}, **ERRORS},
    }
    if query:
        name, description = query
        parameter = {
            "name": name,
            "in": "query",
            "required": True,
            "description": description,
            "schema": {"type": "string"},
        }
        doc["openapi_extra"] = {"parameters": [parameter]}
    return doc


def _routes() -> APIRouter:
    v1 = APIRouter(prefix="/api/v1")

    @v1.get("/health", include_in_schema=False)
    async def health() -> dict[str, bool]:
        return {"ok": True}

    @v1.get("/scoreboard", **_doc(models.Scoreboard, "Placar do dia", ("date", "Dia da rodada, AAAAMMDD.")))
    async def scoreboard(request: Request) -> JSONResponse:
        return await run_operation(request, "scoreboard")

    @v1.get(
        "/highlights",
        **_doc(models.Highlights, "Destaques da noite", ("date", "Dia da rodada, AAAAMMDD.")),
        description="Atuações dos jogos encerrados do dia: pontos + rebotes + assistências; empate por pontos.",
    )
    async def highlights(request: Request) -> JSONResponse:
        return await run_operation(request, "highlights")

    @v1.get("/games/{event}", **_doc(models.GameDetail, "Resumo do jogo"))
    async def summary(request: Request, event: Annotated[str, Path(description="Id do jogo na ESPN.")]) -> JSONResponse:
        return await run_operation(request, "summary", {"event": event})

    @v1.get("/standings", **_doc(models.Standings, "Classificação por conferência"))
    async def standings(request: Request) -> JSONResponse:
        return await run_operation(request, "standings")

    @v1.get("/news", **_doc(list[models.NewsItem], "Notícias"))
    async def news(request: Request) -> JSONResponse:
        return await run_operation(request, "news")

    @v1.get("/teams", **_doc(list[models.TeamRef], "Times"))
    async def teams(request: Request) -> JSONResponse:
        return await run_operation(request, "teams")

    @v1.get("/teams/{team}/roster", **_doc(models.Roster, "Elenco do time"))
    async def roster(request: Request, team: Annotated[str, Path(description="Id do time na ESPN.")]) -> JSONResponse:
        return await run_operation(request, "roster", {"team": team})

    @v1.get("/players", **_doc(models.PlayersBatch, "Perfis e médias em lote", ("ids", "Ids separados por vírgula.")))
    async def players(request: Request) -> JSONResponse:
        return await run_operation(request, "players")

    @v1.get("/players/{id}", **_doc(models.Athlete, "Perfil do jogador"))
    async def athlete(request: Request, id: PlayerPath) -> JSONResponse:
        return await run_operation(request, "athlete", {"id": id})

    @v1.get("/players/{id}/overview", **_doc(models.AthleteStats, "Médias do jogador"))
    async def overview(request: Request, id: PlayerPath) -> JSONResponse:
        return await run_operation(request, "overview", {"id": id})

    @v1.get("/search", **_doc(list[models.SearchHit], "Busca de jogadores", ("q", "De 2 a 40 caracteres.")))
    async def search(request: Request) -> JSONResponse:
        return await run_operation(request, "search")

    @v1.get("/seasons/{year}", **_doc(models.SeasonInfo, "Temporada e fases"))
    async def season(request: Request, year: YearPath) -> JSONResponse:
        return await run_operation(request, "season", {"year": year})

    @v1.get("/draft/{year}", **_doc(models.DraftInfo, "Draft"))
    async def draft(request: Request, year: Annotated[str, Path(description="Ano do draft.")]) -> JSONResponse:
        return await run_operation(request, "draft", {"year": year})

    @v1.get("/events/{season}", **_doc(models.SeasonEvents, "NBA Cup e All-Star da temporada"))
    async def events(request: Request, season: YearPath) -> JSONResponse:
        return await run_operation(request, "events", {"season": season})

    @v1.get("/awards/{year}", **_doc(models.SeasonAwards, "Prêmios e campeão da temporada"))
    async def awards(request: Request, year: YearPath) -> JSONResponse:
        return await run_operation(request, "awards", {"year": year})

    @v1.get("/leaders/{season}", **_doc(models.SeasonLeaders, "Líderes estatísticos"))
    async def leaders(request: Request, season: YearPath) -> JSONResponse:
        return await run_operation(request, "leaders", {"season": season})

    @v1.get(
        "/brazilians",
        **_doc(list[models.Brazilian], "Brasileiros na NBA"),
        description="Jogadores nascidos no Brasil nos elencos dos 30 times (local de nascimento publicado pela ESPN).",
    )
    async def brazilians(request: Request) -> JSONResponse:
        return await run_operation(request, "brazilians")

    @v1.get(
        "/polls/{gameId}",
        response_model=models.PollCounts,
        summary="Enquete do jogo",
        responses={
            200: {"description": "Contagem atual; zeros quando não há banco."},
            400: POLL_ERRORS[400],
            503: POLL_ERRORS[503],
        },
    )
    async def poll(request: Request, gameId: GamePath) -> JSONResponse:
        return await poll_counts(request, gameId)

    @v1.post(
        "/polls/{gameId}",
        response_model=models.PollCounts,
        summary="Votar na enquete do jogo",
        description="Um voto por dispositivo; votar de novo troca o lado. Só antes de o jogo começar. "
        "Exige Origin do próprio site e corpo JSON de até 1 KB. Limite: 1 voto por dispositivo a cada 2 s "
        "e 20 por cliente por minuto (429 com Retry-After).",
        responses=POLL_ERRORS,
    )
    async def vote(request: Request, gameId: GamePath, ballot: models.PollVote) -> JSONResponse:
        return await cast_vote(request, gameId, ballot.side, str(ballot.device))

    @v1.post(
        "/groups",
        response_model=models.GroupJoined,
        status_code=201,
        summary="Criar grupo de palpites",
        description="Entrada leve: nome do grupo e apelido, sem senha e sem e-mail. O token volta só nesta resposta.",
        responses={400: _error("Nome ou apelido inválido."), **WRITE_ERRORS},
    )
    async def create_group(request: Request, body: models.CreateGroup) -> JSONResponse:
        return await groups.create_group(request, body.name, body.nickname)

    @v1.post(
        "/groups/{code}/join",
        response_model=models.GroupJoined,
        status_code=201,
        summary="Entrar no grupo pelo convite",
        responses={
            400: _error("Apelido inválido."),
            404: _error("Convite inexistente."),
            409: _error("Apelido já usado no grupo ou grupo cheio (50 membros)."),
            **WRITE_ERRORS,
        },
    )
    async def join_group(request: Request, code: CodePath, body: models.JoinGroup) -> JSONResponse:
        return await groups.join_group(request, code, body.nickname)

    @v1.get(
        "/groups/{code}",
        response_model=models.GroupView,
        summary="Grupo, ranking e jogos do dia",
        description="Só para membros (Bearer). Os palpites dos outros aparecem depois do início do jogo. "
        "`date` é opcional; o padrão é hoje no dia da liga (Nova York).",
        responses={
            400: _error("Data inválida."),
            404: _error("Grupo inexistente ou token que não é de membro."),
            503: WRITE_ERRORS[503],
        },
        openapi_extra={**BEARER, "parameters": [DATE_QUERY]},
    )
    async def view_group(request: Request, code: CodePath) -> JSONResponse:
        return await groups.view_group(request, code)

    @v1.put(
        "/groups/{code}/picks/{gameId}",
        response_model=models.PickSaved,
        summary="Palpitar no vencedor",
        description="Só antes do início real do jogo, conferido na ESPN pelo servidor. 1 ponto por vencedor certo.",
        responses={
            400: _error("Id do jogo ou lado inválido."),
            404: _error("Grupo, membro ou jogo inexistente."),
            409: _error("O jogo já começou."),
            502: _error("A ESPN falhou ao confirmar o horário."),
            **WRITE_ERRORS,
        },
        openapi_extra=BEARER,
    )
    async def make_pick(request: Request, code: CodePath, gameId: GamePath, body: models.PickBody) -> JSONResponse:
        return await groups.make_pick(request, code, gameId, body.side)

    @v1.delete(
        "/groups/{code}/members/me",
        status_code=204,
        summary="Sair do grupo",
        description="Apaga o membro e os palpites dele; grupo que fica vazio é apagado.",
        responses={404: _error("Grupo ou membro inexistente."), **WRITE_ERRORS},
        openapi_extra=BEARER,
    )
    async def leave_group(request: Request, code: CodePath) -> Response:
        return await groups.leave_group(request, code)

    @v1.get(
        "/push/key",
        response_model=models.PushKey,
        summary="Chave pública VAPID",
        responses={503: _error("VAPID não configurado.")},
    )
    async def push_key(request: Request) -> JSONResponse:
        return push.public_key(request)

    @v1.post(
        "/push/subscribe",
        status_code=204,
        summary="Receber aviso dos jogos dos times",
        description="Endpoint só de serviços de push conhecidos (FCM, Mozilla, Windows, Apple). "
        "No máximo um aviso por dia, quando algum dos times joga.",
        responses={400: _error("Inscrição ou times inválidos."), **WRITE_ERRORS},
    )
    async def push_subscribe(request: Request, body: models.PushSubscribe) -> Response:
        sub = body.subscription
        return await push.subscribe(request, sub.endpoint, sub.keys.p256dh, sub.keys.auth, body.teams, str(body.device))

    @v1.delete(
        "/push/subscribe",
        status_code=204,
        summary="Parar os avisos",
        responses={400: _error("Endpoint inválido."), **WRITE_ERRORS},
    )
    async def push_unsubscribe(request: Request, body: models.PushUnsubscribe) -> Response:
        return await push.unsubscribe(request, body.endpoint)

    @v1.post(
        "/me",
        response_model=models.Profile,
        status_code=201,
        summary="Criar conta anônima (primeiro uso)",
        description="Sem corpo. Cria a conta com apelido de basquete e abre a sessão (cookie `gsid`). "
        "Com sessão válida, só devolve o perfil (200).",
        responses={200: {"model": models.Profile, "description": "Já tinha sessão."}, **WRITE_ERRORS},
    )
    async def account_start(request: Request) -> JSONResponse:
        return await accounts.start(request)

    @v1.get(
        "/me", response_model=models.Profile, summary="Perfil da conta", responses=SESSION_ERRORS, openapi_extra=SESSION
    )
    async def account_me(request: Request) -> JSONResponse:
        return await accounts.me(request)

    @v1.patch(
        "/me",
        response_model=models.Profile,
        summary="Trocar o apelido",
        description="Mantém a tag se der; se o par apelido+tag existe, sorteia outra tag livre. Até 5 trocas por dia.",
        responses={400: _error("Apelido inválido ou ofensivo."), 409: _error("Apelido esgotado."), **SESSION_WRITE},
        openapi_extra=SESSION,
    )
    async def account_rename(request: Request, body: models.RenameBody) -> JSONResponse:
        return await accounts.rename(request, body.nickname)

    @v1.delete("/me/session", status_code=204, summary="Sair (encerra esta sessão)", responses=WRITE_ERRORS)
    async def account_logout(request: Request) -> Response:
        return await accounts.logout(request)

    @v1.get("/nicknames/suggest", response_model=models.NicknameSuggestions, summary="Sugestões de apelido")
    async def nickname_suggest(request: Request) -> JSONResponse:
        return await accounts.suggest(request)

    @v1.get("/auth/providers", response_model=models.Providers, summary="Formas de entrar disponíveis")
    async def auth_providers(request: Request) -> JSONResponse:
        return accounts.providers(request)

    @v1.post(
        "/me/passkeys/options",
        response_model=dict[str, Any],
        summary="Começar o cadastro de passkey",
        description="Opções WebAuthn (PublicKeyCredentialCreationOptions em JSON) para navigator.credentials.create.",
        responses={400: _error("Origem sem suporte a passkey."), **SESSION_WRITE},
        openapi_extra=SESSION,
    )
    async def passkey_register_options(request: Request) -> JSONResponse:
        return await passkeys.register_options(request)

    @v1.post(
        "/me/passkeys/verify",
        response_model=models.Profile,
        summary="Concluir o cadastro de passkey",
        responses={
            400: _error("Credencial inválida ou pedido expirado."),
            409: _error("Passkey já cadastrada."),
            **SESSION_WRITE,
        },
        openapi_extra=SESSION,
    )
    async def passkey_register_verify(request: Request, credential: models.WebAuthnCredential) -> JSONResponse:
        return await passkeys.register_verify(request, credential.model_dump())

    @v1.post(
        "/auth/passkey/options",
        response_model=dict[str, Any],
        summary="Começar a entrada com passkey",
        responses={400: _error("Origem sem suporte a passkey."), **WRITE_ERRORS},
    )
    async def passkey_login_options(request: Request) -> JSONResponse:
        return await passkeys.login_options(request)

    @v1.post(
        "/auth/passkey/verify",
        response_model=models.Profile,
        summary="Entrar com passkey",
        responses={400: _error("Passkey não reconhecida, de outro site ou pedido expirado."), **WRITE_ERRORS},
    )
    async def passkey_login_verify(request: Request, credential: models.WebAuthnCredential) -> JSONResponse:
        return await passkeys.login_verify(request, credential.model_dump())

    @v1.post(
        "/me/recovery",
        response_model=models.RecoveryCode,
        status_code=201,
        summary="Gerar código de recuperação",
        description="Mostrado uma vez; substitui o anterior. Até 5 por dia.",
        responses=SESSION_WRITE,
        openapi_extra=SESSION,
    )
    async def recovery_create(request: Request) -> JSONResponse:
        return await recovery.create(request)

    @v1.post(
        "/auth/recovery",
        response_model=models.Profile,
        summary="Entrar com o código de recuperação",
        description="O código vale uma entrada. Limite forte de tentativas por cliente e por código (429).",
        responses={400: _error("Código inválido."), **WRITE_ERRORS},
    )
    async def recovery_login(request: Request, body: models.RecoveryLogin) -> JSONResponse:
        return await recovery.login(request, body.code)

    @v1.get(
        "/auth/google/start",
        status_code=302,
        summary="Entrar com Google",
        description="Redireciona ao Google (OAuth com PKCE, só escopo openid). Sem Google configurado, "
        "volta para /perfil?erro=google-indisponivel. `return` é um caminho do site (padrão /perfil).",
        response_class=RedirectResponse,
        openapi_extra={
            "parameters": [{"name": "return", "in": "query", "required": False, "schema": {"type": "string"}}]
        },
    )
    async def google_start(request: Request) -> RedirectResponse:
        return await google.start(request)

    @v1.get("/auth/google/callback", include_in_schema=False)
    async def google_callback(request: Request) -> RedirectResponse:
        return await google.callback(request)

    @v1.get(
        "/me/state",
        response_model=models.StateResponse,
        summary="Estado salvo na conta",
        description="Times, jogadores, tema, votos, sequência, atividade e avisos já vistos, para outro aparelho.",
        responses=SESSION_ERRORS,
        openapi_extra=SESSION,
    )
    async def account_state(request: Request) -> JSONResponse:
        return await account_state_service.read(request)

    @v1.put(
        "/me/state",
        response_model=models.StateResponse,
        summary="Salvar o estado na conta",
        description="Substitui o estado inteiro e devolve a versão normalizada. Até 60 gravações por minuto por conta.",
        responses={400: _error("Tipo errado num campo do estado."), **SESSION_WRITE},
        openapi_extra=SESSION,
    )
    async def account_state_save(request: Request, body: models.StateUpdate) -> JSONResponse:
        return await account_state_service.write(request, body.state)

    @v1.get(
        "/me/groups",
        response_model=models.MyGroups,
        summary="Grupos de palpites da conta",
        responses=SESSION_ERRORS,
        openapi_extra=SESSION,
    )
    async def account_groups(request: Request) -> JSONResponse:
        return await account_groups_service.my_groups(request)

    @v1.post(
        "/me/groups/claim",
        response_model=models.ClaimResult,
        summary="Vincular à conta os grupos deste aparelho",
        description="Recebe os pares convite+token guardados no aparelho; só vincula membro sem outra conta.",
        responses=SESSION_WRITE,
        openapi_extra=SESSION,
    )
    async def account_claim(request: Request, body: models.ClaimBody) -> JSONResponse:
        return await account_groups_service.claim(request, [(item.code, item.token) for item in body.items])

    @v1.get(
        "/challenge/today",
        response_model=models.ChallengeToday,
        summary="Quem é o cara? (desafio do dia)",
        description="Nunca revela a resposta antes do fim da partida. Com sessão, traz a partida da conta.",
        responses={502: _error("A ESPN falhou.")},
    )
    async def challenge_today(request: Request) -> JSONResponse:
        return await challenge.today_view(request)

    @v1.post(
        "/challenge/guess",
        response_model=models.GuessResult,
        summary="Palpitar no desafio do dia",
        description="Uma partida por dia por conta, até 8 palpites. Ao acertar ou esgotar, revela e grava o resultado.",
        responses={
            400: _error("Jogador fora do desafio."),
            409: _error("Partida do dia encerrada ou jogador repetido."),
            502: _error("A ESPN falhou."),
            **SESSION_WRITE,
        },
        openapi_extra=SESSION,
    )
    async def challenge_guess(request: Request, body: models.GuessBody) -> JSONResponse:
        return await challenge.guess(request, body.playerId)

    @v1.post(
        "/challenge/hint",
        response_model=models.HintResult,
        summary="Abrir mais uma dica",
        responses={409: _error("Partida do dia encerrada."), **SESSION_WRITE},
        openapi_extra=SESSION,
    )
    async def challenge_hint(request: Request) -> JSONResponse:
        return await challenge.hint(request)

    @v1.get(
        "/challenge/leaderboard",
        response_model=models.DayLeaderboard | models.SeasonLeaderboard,
        summary="Ranking do desafio",
        description="`scope=day` (padrão): resolvidos do dia por menos tentativas e menor tempo, top 50. "
        "`scope=season`: pontos (9 - tentativas por acerto), sequência atual e recorde. Mostra só Apelido#tag.",
        responses={400: _error("Dia ou escopo inválido."), 503: WRITE_ERRORS[503]},
        openapi_extra={
            "parameters": [
                {
                    "name": "scope",
                    "in": "query",
                    "required": False,
                    "schema": {"type": "string", "enum": ["day", "season"]},
                },
                {
                    "name": "day",
                    "in": "query",
                    "required": False,
                    "schema": {"type": "string"},
                    "description": "AAAA-MM-DD.",
                },
            ]
        },
    )
    async def challenge_leaderboard(request: Request) -> JSONResponse:
        return await challenge.leaderboard(request)

    @v1.get("/cron/daily", response_model=models.CronReport, include_in_schema=False)
    async def cron_daily(request: Request) -> JSONResponse:
        return await cron.daily(request)

    return v1


def _default_log(message: str) -> None:
    logger.error(json.dumps({"ts": datetime.now(UTC).isoformat(), "service": "garrafao-api", "msg": message}))


def _utc_now() -> datetime:
    return datetime.now(UTC)


def create_app(
    transport: httpx.AsyncBaseTransport | None = None,
    push_transport: httpx.AsyncBaseTransport | None = None,
    google_transport: httpx.AsyncBaseTransport | None = None,
    now: Callable[[], datetime] = _utc_now,
    log: Callable[[str], None] = _default_log,
    database: Callable[[], Database | None] = store_from_env,
) -> FastAPI:
    def build() -> Deps:
        db = database()
        return Deps(
            client=create_client(transport),
            now=now,
            log=log,
            last_good=LastGood(db, log),
            database=db,
            limiter=RateLimiter(),
            push_transport=push_transport,
            google_transport=google_transport,
        )

    holder = DepsHolder(build)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        yield
        await holder.close()

    app = FastAPI(
        title="Garrafão API",
        version="2.0.0",
        description="Dados da NBA a partir da ESPN: operações fechadas, normalizadas, com cache e último dado bom.",
        docs_url="/api/v1/docs",
        redoc_url=None,
        openapi_url="/api/v1/openapi.json",
        lifespan=lifespan,
    )

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        if exc.status_code == 405:
            return error_response(405, MESSAGES["method"], NO_STORE, {"Allow": "GET, HEAD"})
        if exc.status_code == 404:
            return error_response(404, MESSAGES["notFound"])
        return error_response(exc.status_code, ERROR_MESSAGES.get(exc.status_code, "Requisição inválida."))

    @app.exception_handler(Exception)
    async def unexpected(request: Request, exc: Exception) -> JSONResponse:
        log(f"[api/v1] unhandled {type(exc).__name__} on {request.method} {request.url.path}")
        return error_response(500, ERROR_MESSAGES[500])

    @app.exception_handler(RequestValidationError)
    async def invalid_body(request: Request, _exc: RequestValidationError) -> JSONResponse:
        if request.url.path.startswith("/api/v1/polls/"):
            return error_response(400, POLL_MESSAGES["invalidVote"])
        return error_response(400, INVALID_BODY)

    app.state.deps = holder
    app.include_router(_routes())
    app.add_middleware(EdgeGuard)
    app.openapi = _without_validation_errors(app)  # type: ignore[method-assign]
    return app


def _without_validation_errors(app: FastAPI) -> Callable[[], dict[str, Any]]:
    """Parâmetros e corpo inválidos viram 400 com mensagem em pt-BR: o 422 do FastAPI nunca chega ao cliente."""
    build = app.openapi

    def openapi() -> dict[str, Any]:
        if app.openapi_schema is None:
            schema = build()
            for operations in schema["paths"].values():
                for operation in operations.values():
                    operation["responses"].pop("422", None)
            for name in ("HTTPValidationError", "ValidationError"):
                schema["components"]["schemas"].pop(name, None)
            schema["components"]["securitySchemes"] = {
                "memberToken": {"type": "http", "scheme": "bearer", "description": "Token do membro do grupo."},
                "session": {"type": "apiKey", "in": "cookie", "name": "gsid", "description": "Sessão da conta."},
            }
        return app.openapi_schema

    return openapi


app = create_app()
