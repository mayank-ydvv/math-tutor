"""Deterministic step checking with SymPy (spec §8.4).

A step is flagged only on a *definite* mismatch. Anything uncertain (parse failure, a
different problem, a symbolic dead end) is `unknown`, which never produces a flag.
Runs inside a worker process with a hard timeout (see `pool.py`).
"""

import random
from dataclasses import dataclass
from typing import Literal

import sympy

from app.math.parse import ParsedLine, parse_line

Verdict = Literal["ok", "mistake", "unknown"]


@dataclass(frozen=True)
class StepResult:
    verdict: Verdict
    curr_parsed: bool
    reason: str = ""


_SAMPLES = (-1.37, 0.61, 1.93, 2.71, -0.43)


def _numeric_differs(diff: sympy.Expr) -> bool | None:
    """Evaluate `diff` at a few points. True/False when ≥2 points agree, None if inconclusive."""
    syms = sorted(diff.free_symbols, key=str)
    rng = random.Random(7)
    votes: list[bool] = []
    for i in range(len(_SAMPLES)):
        subs = {
            s: _SAMPLES[(i + j) % len(_SAMPLES)] + rng.random() * 0.01 for j, s in enumerate(syms)
        }
        try:
            v = complex(diff.evalf(subs=subs))
        except (TypeError, ValueError, ZeroDivisionError):
            continue
        if v != v or abs(v) == float("inf"):  # nan / inf: a singular point, skip it
            continue
        votes.append(abs(v) > 1e-6 * max(1.0, abs(v)))
    if len(votes) < 2:
        return None
    return all(votes) if any(votes) else False


def expressions_equal(a: sympy.Expr, b: sympy.Expr) -> bool | None:
    """True / False when certain, None when SymPy can't tell."""
    diff = sympy.sympify(a - b).doit()
    try:
        if sympy.simplify(diff) == 0:
            return True
    except Exception:
        pass
    numeric = _numeric_differs(diff)
    if numeric is None:
        return None
    return not numeric


def _single_symbol(eq: ParsedLine) -> sympy.Symbol | None:
    syms = set().union(*(s.free_symbols for s in eq.sides))
    return next(iter(syms)) if len(syms) == 1 else None


def equations_equivalent(prev: ParsedLine, curr: ParsedLine) -> bool | None:
    p = sympy.sympify(prev.sides[0] - prev.sides[1])
    c = sympy.sympify(curr.sides[0] - curr.sides[1])
    sym = _single_symbol(prev)
    if sym is not None and _single_symbol(curr) == sym:
        sp = sympy.solveset(p, sym, domain=sympy.S.Complexes)
        sc = sympy.solveset(c, sym, domain=sympy.S.Complexes)
        if isinstance(sp, sympy.FiniteSet) and isinstance(sc, sympy.FiniteSet):
            return bool(sp == sc)
    # Same solutions without solving: the two sides differ by a nonzero constant factor.
    try:
        if c != 0:
            ratio = sympy.simplify(p / c)
            if ratio.is_number and ratio != 0:
                return True
    except Exception:
        pass
    return None


def check_step(prev_latex: str, curr_latex: str) -> StepResult:
    """Is `curr` a valid next step after `prev`? O(1) parses + SymPy work (bounded by timeout)."""
    curr = parse_line(curr_latex)
    if curr is None:
        return StepResult("unknown", False, "curr unparseable")
    prev = parse_line(prev_latex)
    if prev is None:
        return StepResult("unknown", True, "prev unparseable")

    if curr.kind == "eq" and len(curr.sides) > 2:
        # A chain a = b = c on one line: every link must hold.
        for a, b in zip(curr.sides, curr.sides[1:], strict=False):
            if expressions_equal(a, b) is False:
                return StepResult("mistake", True, "chain link not equal")
        return StepResult("ok", True)

    if curr.kind == "cont" or (curr.kind == "expr" and prev.kind in ("expr", "cont")):
        before, after = prev.value, curr.sides[0]
        # Unrelated neighbours (another problem) mustn't be compared.
        if (
            prev.kind == "expr"
            and curr.kind == "expr"
            and not (after.free_symbols <= before.free_symbols)
        ):
            return StepResult("unknown", True, "different variables")
        same = expressions_equal(before, after)
        if curr.kind == "cont" and len(curr.sides) > 1 and same is not False:
            for a, b in zip(curr.sides, curr.sides[1:], strict=False):
                if expressions_equal(a, b) is False:
                    return StepResult("mistake", True, "chain link not equal")
        if same is None:
            return StepResult("unknown", True, "inconclusive")
        return StepResult("ok" if same else "mistake", True, "expressions")

    if prev.kind == "eq" and curr.kind == "eq" and len(prev.sides) == 2:
        prev_syms = set().union(*(s.free_symbols for s in prev.sides))
        curr_syms = set().union(*(s.free_symbols for s in curr.sides))
        if not curr_syms or not (curr_syms <= prev_syms):
            return StepResult("unknown", True, "different variables")
        same = equations_equivalent(prev, curr)
        if same is None:
            return StepResult("unknown", True, "inconclusive")
        return StepResult("ok" if same else "mistake", True, "equations")

    return StepResult("unknown", True, "not comparable")
