"""
Contrato JSON das respostas, espelhando server/types.ts (mesmos nomes de campo).
Todo campo que a fonte pode omitir é `null`, nunca um valor inventado.
"""

from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

GameState = Literal["pre", "in", "post"]
GameStatus = Literal[
    "scheduled", "live", "halftime", "end-period", "final", "postponed", "canceled", "delayed", "unknown"
]
GameKind = Literal["regular", "cup", "allstar", "preseason", "playin", "playoffs"]
SeasonEventStage = Literal["group", "quarterfinal", "semifinal", "final", "allstar"]
AwardKey = Literal["mvp", "finals-mvp", "roy", "dpoy", "sixth", "mip", "clutch", "cup-mvp", "allstar-mvp"]
LeaderCategoryKey = Literal["pts", "reb", "ast", "stl", "blk", "3pm"]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class TeamRef(Model):
    id: str
    abbr: str = Field(description="Sigla como a ESPN publica (ex.: GS, NY, SA).")
    name: str
    shortName: str
    logo: str | None
    color: str | None = Field(description="Cor em hex sem `#`.")
    altColor: str | None
    tbd: bool = Field(description="Vaga ainda sem time definido (ex.: mata-mata da NBA Cup).")


class GameCompetitor(Model):
    team: TeamRef
    homeAway: Literal["home", "away"]
    score: float | None
    linescores: list[float] = Field(description="Pontos por período (quartos e prorrogações), na ordem.")
    winner: bool
    record: str | None


class Game(Model):
    id: str
    date: str = Field(description="ISO 8601 em UTC, como a fonte publica.")
    timeValid: bool = Field(description="Falso quando a fonte ainda não definiu o horário.")
    state: GameState
    status: GameStatus
    period: float
    clock: str | None
    detail: str = Field(description="Texto curto original da fonte, usado só como último recurso.")
    kind: GameKind
    note: str | None
    venue: str | None
    home: GameCompetitor
    away: GameCompetitor


class Scoreboard(Model):
    date: str = Field(description="Dia da rodada (YYYYMMDD, horário de Nova York).")
    games: list[Game]
    hasLive: bool


class GameLeader(Model):
    category: str
    value: str
    athleteId: str | None
    name: str
    shortName: str
    headshot: str | None


class TeamLeaders(Model):
    teamId: str
    teamAbbr: str
    leaders: list[GameLeader]


class GameDetail(Model):
    game: Game
    leaders: list[TeamLeaders]
    attendance: float | None


class TeamStanding(Model):
    team: TeamRef
    seed: float | None
    wins: float
    losses: float
    pct: float | None = Field(description="Aproveitamento de 0 a 1.")
    gamesBehind: float | None = Field(description="0 para o líder da conferência.")
    streak: str | None
    lastTen: str | None
    home: str | None
    road: str | None
    pointDiff: float | None


class ConferenceStandings(Model):
    id: Literal["east", "west"]
    name: str
    teams: list[TeamStanding]


class Standings(Model):
    season: str | None
    conferences: list[ConferenceStandings]


class NewsImage(Model):
    url: str
    alt: str


class NewsItem(Model):
    id: str
    headline: str
    description: str | None
    published: str | None
    url: str
    image: NewsImage | None
    byline: str | None


class StatLine(Model):
    gp: float | None
    min: float | None
    pts: float | None
    reb: float | None
    ast: float | None
    stl: float | None
    blk: float | None
    fg: float | None
    tp: float | None
    ft: float | None
    tov: float | None


class Position(Model):
    abbr: str
    name: str


class DraftSlot(Model):
    year: int
    round: int
    pick: int


class AthleteSummary(Model):
    label: str | None
    pts: float | None
    reb: float | None
    ast: float | None
    fg: float | None


class Athlete(Model):
    id: str
    name: str
    first: str | None
    last: str | None
    jersey: str | None
    position: Position | None
    team: TeamRef | None
    headshot: str | None
    heightIn: float | None
    weightLb: float | None
    age: float | None
    birthPlace: str | None
    college: str | None
    draft: DraftSlot | None
    experience: str | None
    active: bool
    summary: AthleteSummary | None = Field(description="Resumo da temporada publicado junto ao perfil.")


class AthleteStats(Model):
    season: StatLine | None = Field(description="Médias da temporada regular corrente.")
    career: StatLine | None


class PlayerProfile(Model):
    athlete: Athlete
    stats: AthleteStats | None


class PlayersBatch(Model):
    players: list[PlayerProfile]
    missing: list[str] = Field(description="Ids que a origem não devolveu.")


class SearchHit(Model):
    id: str
    name: str
    teamAbbr: str | None
    position: str | None
    headshot: str | None


class RosterPlayer(Model):
    id: str
    name: str
    jersey: str | None
    position: str | None
    headshot: str | None


class Roster(Model):
    team: TeamRef
    players: list[RosterPlayer]


class SeasonPhase(Model):
    id: str
    slug: Literal["preseason", "regular", "playin", "playoffs", "offseason", "other"]
    name: str
    start: str | None
    end: str | None


class SeasonInfo(Model):
    year: float
    label: str
    start: str | None
    end: str | None
    phases: list[SeasonPhase]


class DraftAthlete(Model):
    name: str
    position: str | None
    from_: str | None = Field(alias="from")
    headshot: str | None


class DraftPick(Model):
    overall: float
    round: float
    pick: float
    team: TeamRef | None
    athlete: DraftAthlete | None
    traded: bool
    tradeNote: str | None


class DraftInfo(Model):
    year: float
    name: str
    start: str | None
    end: str | None
    rounds: float | None
    state: GameState | None
    statusText: str | None
    picks: list[DraftPick]


class SeasonEvent(Model):
    stage: SeasonEventStage
    label: str = Field(description="Nota original da fonte, que identificou o jogo como parte do evento.")
    game: Game


class CupGroup(Model):
    count: int
    first: str
    last: str


class CupInfo(Model):
    name: str | None
    rounds: float | None
    group: CupGroup | None
    knockout: list[SeasonEvent]


class MonthsScan(Model):
    scanned: list[str]
    failed: list[str]


class SeasonEvents(Model):
    season: SeasonInfo
    cup: CupInfo
    allStar: list[SeasonEvent]
    months: MonthsScan = Field(description="Meses lidos (YYYYMM) e os que falharam: falha parcial vira aviso.")


class AthleteBrief(Model):
    id: str
    name: str
    headshot: str | None
    position: str | None


class AwardWinner(Model):
    athlete: AthleteBrief
    team: TeamRef | None = Field(description="Time pelo qual o prêmio foi dado.")


class Award(Model):
    key: AwardKey
    name: str = Field(description="Nome em pt-BR.")
    sourceName: str | None = Field(description="Nome original na fonte (inglês).")
    winners: list[AwardWinner]


class FinalsResult(Model):
    champion: TeamRef
    runnerUp: TeamRef
    wins: int
    losses: int
    decidedAt: str = Field(description="Data (ISO, UTC) do último jogo da série.")


class SeasonAwards(Model):
    year: int
    label: str
    awards: list[Award]
    finals: FinalsResult | None
    failed: list[AwardKey | Literal["finals"]] = Field(description="Partes que falharam na origem.")


class LeaderEntry(Model):
    athlete: AthleteBrief
    team: TeamRef | None
    value: float | None


class LeaderCategory(Model):
    key: LeaderCategoryKey
    name: str
    leaders: list[LeaderEntry]


class SeasonLeaders(Model):
    year: float
    label: str
    categories: list[LeaderCategory]


class Brazilian(Model):
    id: str
    name: str
    teamAbbr: str | None
    position: str | None
    headshot: str | None
    team: TeamRef


class HighlightAthlete(Model):
    id: str
    name: str
    headshot: str | None


class TeamBrief(Model):
    id: str
    abbr: str


class HighlightGame(Model):
    id: str
    opponent: TeamBrief
    teamScore: float | None
    opponentScore: float | None


class Highlight(Model):
    athlete: HighlightAthlete
    team: TeamBrief
    pts: float
    reb: float
    ast: float
    game: HighlightGame


class Highlights(Model):
    date: str = Field(description="Dia da rodada (YYYYMMDD).")
    highlights: list[Highlight] = Field(
        description="Até 10 atuações dos jogos encerrados, por pontos + rebotes + assistências; empate por pontos."
    )
    failed: list[str] = Field(description="Ids dos jogos encerrados cujo box score não veio: falha parcial.")


class PollCounts(Model):
    gameId: str
    home: int
    away: int
    total: int


class PollVote(Model):
    side: Literal["home", "away"]
    device: UUID = Field(description="Identificador do dispositivo (UUID gerado pelo cliente).")


Side = Literal["home", "away"]


class GroupInfo(Model):
    code: str = Field(description="Convite do grupo (16 caracteres url-safe).")
    name: str


class MemberInfo(Model):
    id: int
    nickname: str


class GroupJoined(Model):
    group: GroupInfo
    member: MemberInfo
    token: str = Field(description="Token do membro: devolvido só agora; guarde no aparelho e mande como Bearer.")


class CreateGroup(Model):
    name: str = Field(max_length=200, description="De 1 a 40 letras, números, espaço, ponto, hífen, apóstrofo ou _.")
    nickname: str = Field(max_length=200, description="De 1 a 24 caracteres, mesmas regras do nome.")


class JoinGroup(Model):
    nickname: str = Field(max_length=200, description="De 1 a 24 caracteres; único no grupo (sem diferenciar caixa).")


class RankEntry(Model):
    member: MemberInfo
    points: int = Field(description="1 ponto por vencedor certo.")
    hits: int
    picks: int


class MemberPick(Model):
    memberId: int
    nickname: str
    side: Side


class GroupGame(Model):
    game: Game
    locked: bool = Field(description="Jogo começou: palpites fechados e visíveis para o grupo.")
    myPick: Side | None
    picks: list[MemberPick] | None = Field(description="Palpites do grupo; `null` até o jogo começar.")
    winner: Side | None


class GroupView(Model):
    group: GroupInfo
    me: MemberInfo
    members: list[MemberInfo]
    ranking: list[RankEntry]
    date: str
    games: list[GroupGame] | None = Field(description="Jogos do dia; `null` quando a fonte não respondeu.")


class PickBody(Model):
    side: Side


class PickSaved(Model):
    gameId: str
    side: Side


class PushKeys(Model):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class PushSubscriptionInfo(Model):
    model_config = ConfigDict(extra="ignore")

    endpoint: str = Field(max_length=1024)
    keys: PushKeys


class PushSubscribe(Model):
    subscription: PushSubscriptionInfo
    teams: list[Annotated[str, Field(max_length=5)]] = Field(
        min_length=1, max_length=30, description="Siglas da NBA como a ESPN publica (ex.: GS)."
    )
    device: UUID


class PushUnsubscribe(Model):
    endpoint: str = Field(max_length=1024)


class PushKey(Model):
    publicKey: str = Field(description="Chave pública VAPID (applicationServerKey).")


class CronReport(Model):
    settled: int
    notified: int
    removed: int
    failed: int


class Linked(Model):
    google: bool
    passkeys: int
    recovery: bool = Field(description="Há um código de recuperação ativo (vale uma entrada).")


class AccountStats(Model):
    challengesPlayed: int
    challengesSolved: int
    groups: int


class GoogleProfile(Model):
    name: str | None = Field(description="Nome do Google em texto puro (até 80 caracteres).")
    picture: str | None = Field(description="Foto do Google: só https de *.googleusercontent.com.")


class Profile(Model):
    id: str
    nickname: str
    tag: int = Field(description="0 a 9999; exibido com 4 dígitos.")
    display: str = Field(description="Apelido com a tag, ex.: MãoQuente#0042.")
    linked: Linked
    google: GoogleProfile | None = Field(
        description="Só no próprio perfil e só com Google vinculado; nunca para outros."
    )
    stats: AccountStats


class RenameBody(Model):
    nickname: str = Field(max_length=64, description="3 a 20 letras, números ou _; sem palavrão.")


class NicknameSuggestions(Model):
    suggestions: list[str]


class Providers(Model):
    google: bool
    passkey: bool
    recovery: bool


class RecoveryCode(Model):
    code: str = Field(description="Mostrado só agora: XXXXX-XXXXX-XXXXX-XXXXX. Vale uma entrada.")


class RecoveryLogin(Model):
    code: str = Field(max_length=64)


class WebAuthnCredential(Model):
    """Credencial do navegador serializada (PublicKeyCredential.toJSON())."""

    model_config = ConfigDict(extra="allow")

    id: str = Field(max_length=1400)
    rawId: str = Field(max_length=1400)
    type: Literal["public-key"]
    response: dict[str, Any]


class MyGroup(Model):
    group: GroupInfo
    member: MemberInfo


class MyGroups(Model):
    groups: list[MyGroup]


class ClaimItem(Model):
    code: str = Field(max_length=32)
    token: str = Field(max_length=64)


class ClaimBody(Model):
    items: list[ClaimItem] = Field(min_length=1, max_length=20)


class ClaimResult(Model):
    claimed: list[str] = Field(description="Convites cujos membros passaram para a conta.")
    skipped: int


class Clue(Model):
    label: str
    value: str
    mark: Literal["hit", "near", "miss"]
    arrow: Literal["", "↑", "↓"]


class ChallengePlayer(Model):
    id: str
    name: str
    headshot: str | None


class ChallengeGuess(Model):
    player: ChallengePlayer
    clues: list[Clue]


class ChallengeStatus(Model):
    guesses: list[ChallengeGuess]
    hints: list[str]
    hintsUsed: int
    solved: bool
    over: bool
    left: int
    ms: int | None
    answer: ChallengePlayer | None = Field(description="Só depois do fim da partida.")


class ChallengeToday(Model):
    day: str = Field(description="AAAA-MM-DD no horário de Brasília.")
    maxGuesses: int
    playerIds: list[str]
    hints: list[str] = Field(description="A primeira dica do dia.")
    hintsAvailable: int
    status: ChallengeStatus | None = Field(description="Partida da conta; `null` sem sessão.")


class GuessBody(Model):
    playerId: str = Field(max_length=12)


class GuessResult(Model):
    day: str
    player: ChallengePlayer
    clues: list[Clue]
    status: ChallengeStatus


class HintResult(Model):
    day: str
    status: ChallengeStatus


class DayRank(Model):
    rank: int
    display: str
    guesses: int
    ms: int


class SeasonRank(Model):
    rank: int
    display: str
    points: int = Field(description="9 menos as tentativas, por desafio resolvido.")
    solved: int
    streak: int
    best: int


class DayLeaderboard(Model):
    scope: Literal["day"]
    day: str
    entries: list[DayRank]
    me: DayRank | None


class SeasonLeaderboard(Model):
    scope: Literal["season"]
    season: int
    entries: list[SeasonRank]
    me: SeasonRank | None


class StreakState(Model):
    current: int
    best: int
    lastDay: str | None


class DayActivity(Model):
    votes: int
    challenge: bool
    picks: int


class StateFlags(Model):
    intro: bool | None = None
    skipTeam: bool | None = None
    pushAsked: bool | None = None


class AccountState(Model):
    """Campos ausentes não foram enviados no último PUT (o PUT substitui o estado inteiro)."""

    teams: list[str] | None = Field(
        None, description="Siglas canônicas (GSW, NYK...), até 30; a primeira pinta a casa."
    )
    players: list[str] | None = Field(None, description="Ids da ESPN, até 100.")
    theme: Literal["system", "light", "dark"] | None = None
    votes: dict[str, Literal["home", "away"]] | None = Field(None, description="Id do jogo -> lado, até 500.")
    streak: StreakState | None = None
    daily: dict[str, DayActivity] | None = Field(None, description="AAAA-MM-DD -> atividade, até 400 dias.")
    flags: StateFlags | None = None


class StateUpdate(Model):
    state: dict[str, Any] = Field(
        description="Mesmo formato de AccountState. Tipo errado num campo conhecido é 400; item inválido, repetido "
        "ou excedente é descartado; chave desconhecida é ignorada. Corpo até 48 KB."
    )


class StateResponse(Model):
    state: AccountState | None
    updatedAt: str | None = Field(description="ISO 8601 (UTC) da última gravação; `null` se nunca gravou.")


class ApiError(Model):
    error: str
