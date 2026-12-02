"""Palpites e push em memória, com as mesmas regras do SQL (app/groups/sql.py e app/push/sql.py)."""

from dataclasses import dataclass, field
from datetime import datetime
from uuid import UUID

from app.groups.sql import (
    CodeTaken,
    GameRow,
    Group,
    GroupFull,
    GroupNotFound,
    Member,
    NicknameTaken,
    PickRow,
    RankRow,
)
from app.push.sql import PushSub


@dataclass
class MemoryGroups:
    groups: dict[str, Group] = field(default_factory=dict)
    members: dict[int, tuple[int, Member]] = field(default_factory=dict)
    games: dict[str, GameRow] = field(default_factory=dict)
    picks: dict[tuple[int, str], str] = field(default_factory=dict)
    subs: dict[str, dict[str, object]] = field(default_factory=dict)
    taken_codes: set[str] = field(default_factory=set)
    _next_id: int = 0

    def _id(self) -> int:
        self._next_id += 1
        return self._next_id

    def _add_member(self, group: Group, nickname: str, token_hash: bytes, user_id: UUID | None = None) -> Member:
        if any(gid == group.id and m.nickname.lower() == nickname.lower() for gid, m in self.members.values()):
            raise NicknameTaken()
        member = Member(self._id(), nickname, token_hash, user_id)
        self.members[member.id] = (group.id, member)
        return member

    async def create_group(
        self, code: str, name: str, nickname: str, token_hash: bytes, user_id: UUID | None = None
    ) -> tuple[Group, Member]:
        if code in self.groups or code in self.taken_codes:
            raise CodeTaken()
        group = Group(self._id(), code, name)
        self.groups[code] = group
        return group, self._add_member(group, nickname, token_hash, user_id)

    async def join_group(
        self, code: str, nickname: str, token_hash: bytes, max_members: int, user_id: UUID | None = None
    ) -> tuple[Group, Member]:
        group = self.groups.get(code)
        if group is None:
            raise GroupNotFound()
        if sum(1 for gid, _ in self.members.values() if gid == group.id) >= max_members:
            raise GroupFull()
        return group, self._add_member(group, nickname, token_hash, user_id)

    async def group_members(self, code: str) -> tuple[Group, list[Member]] | None:
        group = self.groups.get(code)
        if group is None:
            return None
        return group, sorted((m for gid, m in self.members.values() if gid == group.id), key=lambda m: m.id)

    async def leave_group(self, group_id: int, member_id: int) -> None:
        if self.members.get(member_id, (None,))[0] == group_id:
            del self.members[member_id]
            self.picks = {key: side for key, side in self.picks.items() if key[0] != member_id}
        if not any(gid == group_id for gid, _ in self.members.values()):
            self.groups = {code: g for code, g in self.groups.items() if g.id != group_id}

    async def save_game(self, game: GameRow) -> None:
        current = self.games.get(game.game_id)
        if current is None or current.settled_at is None:
            self.games[game.game_id] = game

    async def save_pick(self, member_id: int, game_id: str, side: str) -> None:
        self.picks[(member_id, game_id)] = side

    async def day_picks(self, group_id: int, game_ids: list[str]) -> list[PickRow]:
        mine = {mid for mid, (gid, _) in self.members.items() if gid == group_id}
        return [PickRow(mid, gid, side) for (mid, gid), side in self.picks.items() if mid in mine and gid in game_ids]

    async def ranking(self, group_id: int) -> list[RankRow]:
        rows = []
        for member_id, (gid, member) in sorted(self.members.items()):
            if gid != group_id:
                continue
            made = [(game, side) for (mid, game), side in self.picks.items() if mid == member_id]
            hits = sum(1 for game, side in made if self.games[game].winner == side)
            rows.append(RankRow(member_id, member.nickname, len(made), hits))
        return rows

    async def pending_games(self, before: datetime, limit: int, group_id: int | None) -> list[GameRow]:
        def has_pick(game_id: str) -> bool:
            return any(
                gid == game_id and (group_id is None or self.members[mid][0] == group_id) for mid, gid in self.picks
            )

        pending = [
            g for g in self.games.values() if g.settled_at is None and g.start_at <= before and has_pick(g.game_id)
        ]
        return sorted(pending, key=lambda g: g.start_at)[:limit]

    async def settle_game(self, game_id: str, status: str, winner: str | None, settled_at: datetime) -> None:
        game = self.games[game_id]
        if game.settled_at is None:
            self.games[game_id] = GameRow(
                game.game_id, game.day, game.start_at, game.home, game.away, status, winner, settled_at
            )

    async def save_subscription(self, endpoint: str, p256dh: str, auth: str, teams: list[str], device: str) -> None:
        previous = self.subs.get(endpoint, {})
        self.subs[endpoint] = {
            "p256dh": p256dh,
            "auth": auth,
            "teams": teams,
            "device": device,
            "day": previous.get("day"),
            "ok": previous.get("ok"),
        }

    async def delete_subscription(self, endpoint: str) -> None:
        self.subs.pop(endpoint, None)

    async def subscriptions_to_notify(self, day: str, teams: list[str], limit: int) -> list[PushSub]:
        found = [
            PushSub(endpoint, str(sub["p256dh"]), str(sub["auth"]), list(sub["teams"]))  # type: ignore[call-overload]
            for endpoint, sub in self.subs.items()
            if sub["day"] != day and set(sub["teams"]) & set(teams)  # type: ignore[call-overload]
        ]
        return found[:limit]

    async def mark_notified(self, endpoint: str, day: str, at: datetime) -> None:
        self.subs[endpoint] = {**self.subs[endpoint], "day": day, "ok": at}
