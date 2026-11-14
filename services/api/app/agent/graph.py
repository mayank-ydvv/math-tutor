"""Normalise a model-written graph expression into function-plot syntax, or reject it.

function-plot evaluates with JavaScript's Math (log = natural log, constants PI and E).
Only an allowlist of names passes, so nothing but arithmetic in x reaches the client. O(n).
"""

import re

FUNCTIONS = frozenset(
    {
        "sin",
        "cos",
        "tan",
        "asin",
        "acos",
        "atan",
        "sinh",
        "cosh",
        "tanh",
        "exp",
        "log",
        "sqrt",
        "abs",
        "floor",
        "ceil",
    }
)
CONSTANTS = frozenset({"PI", "E"})
_ALIASES = {"ln": "log", "arcsin": "asin", "arccos": "acos", "arctan": "atan", "pi": "PI", "e": "E"}
_ALLOWED_CHARS = re.compile(r"^[0-9a-zA-Z_+\-*/^().,\s]+$")
_PREFIX = re.compile(r"^\s*(?:y|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\))\s*=\s*")
_NAME = re.compile(r"[A-Za-z_]+")
MAX_LEN = 200


def normalize_graph_expr(expr: str) -> str | None:
    s = _PREFIX.sub("", expr.strip())
    if not s or len(s) > MAX_LEN or not _ALLOWED_CHARS.match(s):
        return None

    def fix_name(m: re.Match[str]) -> str:
        name = _ALIASES.get(m.group(0), m.group(0))
        return name

    s = _NAME.sub(fix_name, s)
    for name in _NAME.findall(s):
        if name != "x" and name not in FUNCTIONS and name not in CONSTANTS:
            return None
    if s.count("(") != s.count(")"):
        return None
    # Explicit multiplication: 2x → 2*x, 2(x) → 2*(x), )( → )*(, x(… → x*(…, )x → )*x
    s = re.sub(r"(\d)\s*(?=[A-Za-z(])", r"\1*", s)
    s = re.sub(r"\)\s*(?=[\w(])", ")*", s)
    s = re.sub(r"\b(x|PI|E)\s*(?=[\w(])", r"\1*", s)
    return re.sub(r"\s+", "", s)


def valid_x_range(r: tuple[float, float] | None) -> bool:
    if r is None:
        return True
    lo, hi = r
    return lo < hi and hi - lo <= 1e6 and abs(lo) < 1e6 and abs(hi) < 1e6
