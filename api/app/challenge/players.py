"""
Jogadores do desafio e as pistas de cada palpite: porta de web/src/config/challenge.ts (lista fixa, os destaques
de web/src/config/featured.ts), web/src/lib/challenge.ts (pistas e dicas) e web/src/lib/teams.ts (sigla e conferência).
"""

import hashlib
import hmac
import os
from typing import Any

CHALLENGE_IDS: tuple[str, ...] = (
    "4278073",
    "3112335",
    "3032977",
    "3945274",
    "3975",
    "1966",
    "5104157",
    "4065648",
    "4594268",
    "3202",
    "3934672",
    "4432166",
    "3136193",
    "4432573",
    "3908809",
    "3136195",
    "4277905",
    "4432816",
    "3059318",
    "4279888",
    "6450",
    "4593803",
    "4396993",
    "4871144",
    "4432158",
)
MAX_GUESSES = 8
NEAR = 2
_ALIAS = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "UTAH": "UTA", "WSH": "WAS", "PHO": "PHX", "BRK": "BKN"}
EAST = frozenset(
    {"ATL", "BOS", "BKN", "CHA", "CHI", "CLE", "DET", "IND", "MIA", "MIL", "NYK", "ORL", "PHI", "TOR", "WAS"}
)
_POS_NAME = {
    "PG": "Armador",
    "SG": "Ala-armador",
    "G": "Armador",
    "SF": "Ala",
    "PF": "Ala-pivô",
    "F": "Ala",
    "C": "Pivô",
}
_DEV_SECRET = "garrafao-desafio-dev"


def _secret() -> bytes:
    """Segredo do sorteio: CHALLENGE_SECRET, senão RATE_LIMIT_SECRET; sem nenhum (só em dev), um valor fixo."""
    return (os.environ.get("CHALLENGE_SECRET") or os.environ.get("RATE_LIMIT_SECRET") or _DEV_SECRET).encode()


def answer_for(day: str) -> str:
    """O mesmo jogador para todo mundo no dia, imprevisível sem o segredo do servidor."""
    digest = hmac.new(_secret(), f"cara-{day}".encode(), hashlib.sha256).digest()
    return CHALLENGE_IDS[int.from_bytes(digest[:8], "big") % len(CHALLENGE_IDS)]


def canonical_abbr(abbr: str) -> str:
    return _ALIAS.get(abbr.upper(), abbr.upper())


def conference(abbr: str | None) -> str | None:
    return None if abbr is None else "Leste" if abbr in EAST else "Oeste"


def pos_group(abbr: str | None) -> str | None:
    main = (abbr or "").upper().split("-")[0]
    letter = main[-1:] if main else ""
    return letter if letter in ("G", "F", "C") else None


def challenge_player(athlete: dict[str, Any]) -> dict[str, Any]:
    """Os atributos que o desafio compara, a partir do atleta normalizado (como `toView` no front)."""
    parts = athlete["name"].split(" ")
    pos_abbr = athlete["position"]["abbr"] if athlete["position"] else None
    position_name = athlete["position"]["name"] if athlete["position"] else None
    return {
        "id": athlete["id"],
        "name": athlete["name"],
        "last": athlete["last"] or parts[-1],
        "teamAbbr": canonical_abbr(athlete["team"]["abbr"]) if athlete["team"] else None,
        "posAbbr": pos_abbr,
        "posGroup": pos_group(pos_abbr),
        "posName": (_POS_NAME.get(pos_abbr) or position_name) if pos_abbr else None,
        "heightIn": athlete["heightIn"],
        "age": athlete["age"],
        "jersey": athlete["jersey"],
        "headshot": athlete["headshot"],
    }


def _near(guess: float | None, answer: float | None) -> dict[str, str]:
    if guess is None or answer is None:
        return {"mark": "miss", "arrow": ""}
    if guess == answer:
        return {"mark": "hit", "arrow": ""}
    return {"mark": "near" if abs(guess - answer) <= NEAR else "miss", "arrow": "↑" if answer > guess else "↓"}


def _jersey(value: str | None) -> int | None:
    return int(value) if value is not None and value.isascii() and value.isdigit() else None


def _meters(inches: float | None) -> str:
    return "–" if inches is None else f"{inches * 0.0254:.2f}".replace(".", ",")


def clues(guess: dict[str, Any], answer: dict[str, Any]) -> list[dict[str, str]]:
    """Time, conferência, posição, altura, idade e camisa; "perto" vale até 2 de diferença, com a seta do rumo."""
    cg, ca = conference(guess["teamAbbr"]), conference(answer["teamAbbr"])
    same_pos = guess["posAbbr"] is not None and guess["posAbbr"] == answer["posAbbr"]
    same_group = guess["posGroup"] is not None and guess["posGroup"] == answer["posGroup"]
    same_team = guess["teamAbbr"] is not None and guess["teamAbbr"] == answer["teamAbbr"]
    return [
        {"label": "Time", "value": guess["teamAbbr"] or "–", "mark": "hit" if same_team else "miss", "arrow": ""},
        {"label": "Conf.", "value": cg or "–", "mark": "hit" if cg is not None and cg == ca else "miss", "arrow": ""},
        {
            "label": "Posição",
            "value": guess["posAbbr"] or "–",
            "mark": "hit" if same_pos else "near" if same_group else "miss",
            "arrow": "",
        },
        {"label": "Altura", "value": _meters(guess["heightIn"]), **_near(guess["heightIn"], answer["heightIn"])},
        {
            "label": "Idade",
            "value": "–" if guess["age"] is None else str(guess["age"]),
            **_near(guess["age"], answer["age"]),
        },
        {
            "label": "Camisa",
            "value": guess["jersey"] or "–",
            **_near(_jersey(guess["jersey"]), _jersey(answer["jersey"])),
        },
    ]


def hint_list(answer: dict[str, Any]) -> list[str]:
    """Dicas do dia, da mais vaga à mais forte; a primeira já vem aberta."""
    conf = conference(answer["teamAbbr"])
    hints = [
        f"Joga no {conf}." if conf else None,
        f"Joga de {answer['posName'].lower()}." if answer["posName"] else None,
        f"Tem {answer['age']} anos." if answer["age"] else None,
        f"Usa a camisa {answer['jersey']}." if answer["jersey"] is not None else None,
        f"O sobrenome começa com {answer['last'][0].upper()}." if answer["last"] else None,
    ]
    return [hint for hint in hints if hint is not None]
