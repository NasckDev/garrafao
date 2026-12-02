"""
Apelidos de basquete: gerados de uma lista curada em pt-BR (CamelCase, sem espaço, até 20 caracteres) e exibidos
com a tag de 4 dígitos (`MãoQuente#0042`). Troca pela pessoa: 3 a 20 caracteres e sem palavrão ou ofensa.
"""

import re
import secrets
import unicodedata

NICK_MIN = 3
NICK_MAX = 20
TAG_MAX = 9999
TAG_ATTEMPTS = 40
NICK_PATTERN = re.compile(rf"[A-Za-z0-9_À-ÖØ-öø-ÿ]{{{NICK_MIN},{NICK_MAX}}}")

BASES = (
    "MãoQuente",
    "PonteAérea",
    "TocoSeco",
    "TiroDeTrês",
    "Enterrada",
    "Garrafão",
    "CestaEFalta",
    "TriploDuplo",
    "ReiDoRebote",
    "Assistência",
    "BolaPresa",
    "ContraAtaque",
    "LanceLivre",
    "CortaLuz",
    "Bandeja",
    "Gancho",
    "Chuá",
    "Tabela",
    "Rebote",
    "Cravada",
    "PassePicado",
    "MeiaQuadra",
    "Fadeaway",
    "Crossover",
    "PickAndRoll",
    "Zona",
    "DuploDuplo",
    "Arremesso",
    "Infiltração",
    "RouboDeBola",
    "Buzzer",
    "CestaDeTrês",
    "MãoDeAlface",
    "Pivô",
    "Armador",
    "AlaPivô",
    "SextoHomem",
    "Prorrogação",
    "Tapinha",
    "Toco",
)
SUFFIXES = ("", "Brabo", "Raiz", "Nato", "Fino", "Puro", "Mestre", "Lenda")

_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s"})
_TOKENS = re.compile(r"[A-ZÀ-ÖØ-Þ]?[a-zß-öø-ÿ]+|[A-ZÀ-ÖØ-Þ]+(?![a-zß-öø-ÿ])|[0-9]+")
_ANYWHERE = (
    "caralh",
    "buceta",
    "boceta",
    "arrombad",
    "estupr",
    "pedofil",
    "nigger",
    "nigga",
    "faggot",
    "asshole",
    "motherfuck",
    "fuck",
    "porra",
    "xoxota",
    "punheta",
)
_TOKEN_PREFIX = (
    "puta",
    "puto",
    "merda",
    "bosta",
    "viad",
    "piroca",
    "cuza",
    "otari",
    "babac",
    "corno",
    "vagabund",
    "fuder",
    "foder",
    "fodid",
    "fudid",
    "safad",
    "retardad",
    "macaco",
    "nazi",
    "hitler",
    "bicha",
    "sapatao",
    "traveco",
    "prostitut",
    "shit",
    "bitch",
    "cunt",
    "dick",
    "cock",
    "pussy",
    "whore",
    "slut",
    "rape",
    "retard",
    "porn",
    "penis",
    "vagina",
    "anus",
)
_TOKEN_EXACT = ("cu", "fdp", "vsf", "tnc", "pqp", "kkk", "fag", "sexo", "sex", "cus", "foda", "fodas")


def _fold(value: str) -> str:
    return "".join(ch for ch in unicodedata.normalize("NFD", value) if not unicodedata.combining(ch)).lower()


def offensive(nickname: str) -> bool:
    """Lista simples pt/en: raízes longas valem em qualquer lugar; as curtas só como palavra (evita "computador")."""
    for variant in (nickname, nickname.translate(_LEET)):
        folded = _fold(variant)
        if any(root in folded for root in _ANYWHERE):
            return True
        tokens = [_fold(token) for token in _TOKENS.findall(variant.replace("_", " "))]
        if any(token in _TOKEN_EXACT or token.startswith(_TOKEN_PREFIX) for token in tokens):
            return True
    return False


def valid_nickname(nickname: str) -> bool:
    return NICK_PATTERN.fullmatch(nickname) is not None and not offensive(nickname)


def display(nickname: str, tag: int) -> str:
    return f"{nickname}#{tag:04d}"


def random_nickname() -> str:
    base = secrets.choice(BASES)
    options = [base + suffix for suffix in SUFFIXES if len(base + suffix) <= NICK_MAX]
    return secrets.choice(options)


def suggestions(count: int) -> list[str]:
    found: list[str] = []
    while len(found) < count:
        nickname = random_nickname()
        if nickname.lower() not in (n.lower() for n in found):
            found.append(nickname)
    return found


def tag_candidates(keep: int | None = None) -> list[int]:
    """A tag atual primeiro (quando há), depois tags sorteadas, sem repetir."""
    tags: list[int] = [] if keep is None else [keep]
    while len(tags) < TAG_ATTEMPTS:
        tag = secrets.randbelow(TAG_MAX + 1)
        if tag not in tags:
            tags.append(tag)
    return tags
