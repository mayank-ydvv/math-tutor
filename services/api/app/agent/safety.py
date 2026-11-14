"""Server-side guard for roast mode (spec §12): roasts target the math, never the person.

The prompt already forbids personal insults; this blocklist is the backstop. Text that
matches is dropped (roasts) or replaced with a neutral line (speech). O(len(text)).
"""

import re

# Insults about intelligence, body or identity, plus slur stems. Kept deliberately broad:
# a false positive only costs a joke, a false negative can hurt a student.
_BLOCKED = [
    r"stupid\w*",
    r"idiot\w*",
    r"dumb\w*",
    r"moron\w*",
    r"imbecile\w*",
    r"retard\w*",
    r"brainless",
    r"braindead",
    r"no brain",
    r"dimwit\w*",
    r"halfwit\w*",
    r"dunce",
    r"loser\w*",
    r"pathetic",
    r"worthless",
    r"useless",
    r"hopeless",
    r"failure",
    r"ugly",
    r"fat\b",
    r"fatso",
    r"skinny",
    r"disgusting",
    r"gross",
    r"hate you",
    r"shut up",
    r"kill yourself",
    r"kys",
    r"die\b",
    r"slut\w*",
    r"whore\w*",
    r"bitch\w*",
    r"bastard\w*",
    r"f+u+c+k\w*",
    r"shit\w*",
    r"crap",
    r"gay\b",
    r"fag\w*",
    r"tranny",
    r"n[i1]gg\w*",
    r"spic\b",
    r"chink\w*",
    r"paki\b",
    r"cripple\w*",
    r"autis\w*",
    r"spaz\w*",
    r"mental\w*",
    r"psycho\w*",
    r"girls? (?:can'?t|cannot|don'?t)",
    r"you people",
]
_PATTERN = re.compile(r"\b(?:" + "|".join(_BLOCKED) + r")", re.IGNORECASE)

NEUTRAL_LINE = "Let's take another look at that step."


def is_safe(text: str) -> bool:
    return _PATTERN.search(text) is None


def safe_roast(text: str | None) -> str | None:
    """The roast if it passes the blocklist, else None (drop it, keep the plain note)."""
    if not text or not text.strip():
        return None
    return text.strip() if is_safe(text) else None


def safe_speech(text: str) -> str:
    return text if is_safe(text) else NEUTRAL_LINE
