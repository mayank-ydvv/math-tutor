"""LaTeX line → normalized text, stable hash, and SymPy objects.

Relations are split at top-level `=` before parsing: latex2sympy2 would otherwise solve
equations on its own (`2x+3=7` → `x=2`), hiding the step the student actually wrote.
"""

import hashlib
import re
from dataclasses import dataclass
from typing import Literal

import sympy

_DROP = re.compile(r"\\left|\\right|\\[,;:!]|\\quad|\\qquad|\\displaystyle|\$")
_MUL = re.compile(r"\\cdot|\\times|\*")
_LABEL = re.compile(r"^\s*(?:\(?[a-z0-9]{1,2}[.)]|\\item)\s+", re.IGNORECASE)
_WS = re.compile(r"\s+")


def normalize_latex(latex: str) -> str:
    """Canonical text used for hashing: same written line → same string. O(n)."""
    s = _DROP.sub("", latex)
    s = s.replace("\\dfrac", "\\frac").replace("\\tfrac", "\\frac")
    s = _MUL.sub("*", s)
    s = _WS.sub("", s)
    return s.rstrip(".,;")


def line_hash(latex: str) -> str:
    return hashlib.sha1(normalize_latex(latex).encode("utf-8")).hexdigest()


Kind = Literal["expr", "eq", "cont"]


@dataclass(frozen=True)
class ParsedLine:
    """`expr`: one expression. `eq`: lhs = rhs. `cont`: a line that starts with `=`."""

    kind: Kind
    sides: tuple[sympy.Expr, ...]

    @property
    def value(self) -> sympy.Expr:
        """The expression this line ends with (what a following `= ...` line continues)."""
        return self.sides[-1]


def split_relation(latex: str) -> list[str]:
    """Split on `=` outside braces/brackets/parens. O(n)."""
    parts: list[str] = []
    depth = 0
    start = 0
    for i, ch in enumerate(latex):
        if ch in "{([":
            depth += 1
        elif ch in "})]":
            depth -= 1
        elif ch == "=" and depth == 0 and latex[i - 1 : i] not in ("<", ">", "!", "\\"):
            parts.append(latex[start:i])
            start = i + 1
    parts.append(latex[start:])
    return parts


def _parse_side(tex: str) -> sympy.Expr:
    import latex2sympy2  # heavy import; only inside the verify workers

    # latex2sympy2 keeps module-level state, and one of its code paths overwrites the
    # global `var` dict with a Symbol, breaking every later parse. Reset it each time.
    latex2sympy2.var = {}
    expr = latex2sympy2.latex2sympy(tex)
    if isinstance(expr, list) or not isinstance(expr, sympy.Expr):
        raise ValueError(f"not an expression: {tex!r}")
    return expr


def parse_line(latex: str) -> ParsedLine | None:
    """Parse one OCR line, or None if it isn't checkable math (text, inequalities, …)."""
    s = _DROP.sub("", latex).strip().rstrip(".,;")
    s = _LABEL.sub("", s)
    if not s or re.search(r"\\text|[<>]|\\le|\\ge|\\neq|\\approx|\\Rightarrow|\\implies", s):
        return None
    parts = [p.strip() for p in split_relation(s)]
    try:
        if parts[0] == "" and len(parts) >= 2:
            return ParsedLine("cont", tuple(_parse_side(p) for p in parts[1:] if p))
        if any(p == "" for p in parts):
            return None
        sides = tuple(_parse_side(p) for p in parts)
    except Exception:  # latex2sympy raises many exception types on bad input
        return None
    if len(sides) == 1:
        return ParsedLine("expr", sides)
    return ParsedLine("eq", sides)
