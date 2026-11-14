import pytest

from app.math.parse import line_hash, normalize_latex, parse_line, split_relation
from app.math.verify import check_step

OK, MISTAKE, UNKNOWN = "ok", "mistake", "unknown"

CASES: list[tuple[str, str, str, str]] = [
    # --- equations: correct steps ---
    ("2x + 3 = 7", "2x = 4", OK, "subtract 3"),
    ("2x = 4", "x = 2", OK, "divide by 2"),
    ("3x - 2 = 2x + 5", "x = 7", OK, "collect terms"),
    ("\\frac{x}{3} = 4", "x = 12", OK, "multiply out a fraction"),
    ("x^2 - 5x + 6 = 0", "(x-2)(x-3) = 0", OK, "factor a quadratic"),
    ("2(x + 1) = 10", "x + 1 = 5", OK, "divide both sides"),
    ("5 - x = 2", "x = 3", OK, "move x across"),
    ("x^2 = 9", "x^2 - 9 = 0", OK, "same solution set"),
    ("4x + 8 = 0", "x + 2 = 0", OK, "scaled equation"),
    # --- equations: wrong signs / arithmetic ---
    ("2x + 3 = 7", "2x = 10", MISTAKE, "sign flipped when moving 3"),
    ("3x - 2 = 2x + 5", "x = 3", MISTAKE, "sign error collecting"),
    ("2x = 4", "x = 8", MISTAKE, "multiplied instead of divided"),
    ("5 - x = 2", "x = -3", MISTAKE, "dropped the minus"),
    ("x^2 - 5x + 6 = 0", "(x+2)(x+3) = 0", MISTAKE, "wrong factor signs"),
    # --- expressions: algebra ---
    ("(x+1)^2", "x^2 + 2x + 1", OK, "expand a square"),
    ("x^2 - 9", "(x-3)(x+3)", OK, "difference of squares"),
    ("(x+1)^2", "x^2 + 1", MISTAKE, "dropped the middle term"),
    ("\\frac{x^2 - 1}{x - 1}", "x + 1", OK, "cancel a factor"),
    ("2(3x - 4)", "6x - 4", MISTAKE, "distributed to the first term only"),
    ("\\sin^2 x + \\cos^2 x", "1", OK, "Pythagorean identity"),
    ("2\\sin x \\cos x", "\\sin(2x)", OK, "double angle"),
    # --- continuation lines ---
    ("(x+2)(x-2)", "= x^2 - 4", OK, "continued equality"),
    ("(x+2)(x-2)", "= x^2 + 4", MISTAKE, "sign error in continuation"),
    ("x^2 + 2x = x(x+2)", "= x^2 + 2x", OK, "continue from an identity"),
    # --- calculus ---
    ("\\frac{d}{dx} x^3", "3x^2", OK, "power rule"),
    ("\\frac{d}{dx} x^3", "x^2", MISTAKE, "forgot the exponent factor"),
    ("\\int_0^1 2x \\, dx", "1", OK, "definite integral"),
    ("\\frac{d}{dx} (x^3 \\sin x)", "3x^2 \\sin x + x^3 \\cos x", OK, "product rule"),
    ("\\frac{d}{dx} (x^3 \\sin x)", "3x^2 \\cos x", MISTAKE, "product rule botched"),
    # --- chains on one line ---
    ("x", "(x+1)^2 = x^2 + 2x + 1 = x^2 + 2x + 1", OK, "consistent chain"),
    ("x", "(x+1)^2 = x^2 + 2x + 1 = x^2 + 1", MISTAKE, "broken chain"),
    ("x", "(x+1)^2 = x^2 + 1", UNKNOWN, "a two-sided line may be a new equation"),
    # --- never flag: unparseable / unrelated / text ---
    ("2x + 3 = 7", "\\text{so the answer is}", UNKNOWN, "text line"),
    ("1. Find X(s) for x(t)", "2x = 4", UNKNOWN, "previous line is a prompt"),
    ("x^2", "3y", UNKNOWN, "different problem, different variable"),
    ("2x + 3 = 7", "x > 2", UNKNOWN, "inequality not checked"),
    ("2x + 3 = 7", "@@@###", UNKNOWN, "garbage OCR"),
    ("x + y = 3", "x = 3 - y", OK, "two-variable rearrangement"),
    ("2x + 3 = 7", "x^2", UNKNOWN, "equation then bare expression"),
]


@pytest.mark.parametrize(("prev", "curr", "expected", "why"), CASES, ids=[c[3] for c in CASES])
def test_check_step(prev: str, curr: str, expected: str, why: str) -> None:
    assert check_step(prev, curr).verdict == expected, why


def test_there_are_at_least_25_cases() -> None:
    assert len(CASES) >= 25


def test_parsed_flag() -> None:
    assert check_step("2x=4", "\\text{hi}").curr_parsed is False
    assert check_step("garbage@@", "x = 2").curr_parsed is True


def test_normalize_and_hash_ignore_spacing_and_multiplication_style() -> None:
    assert normalize_latex("2 \\cdot x + 3 = 7.") == normalize_latex("2*x+3=7") == "2*x+3=7"
    assert normalize_latex("\\left( x \\right) \\times 2") == "(x)*2"
    assert line_hash("2x + 3 = 7") == line_hash(" 2x+3=7 ")
    assert line_hash("2x + 3 = 7") != line_hash("2x + 3 = 8")
    assert len(line_hash("x")) == 40


def test_split_relation_respects_brackets() -> None:
    assert split_relation("f(x=1) = 2") == ["f(x=1) ", " 2"]
    assert split_relation("a \\leq b") == ["a \\leq b"]
    assert split_relation("= x") == ["", " x"]


def test_text_lines_do_not_break_later_parses() -> None:
    # Regression: latex2sympy2 corrupts its global state on some text lines.
    parse_line("Find X(s) for x(t)")  # used to poison the parser
    assert parse_line("2x + 3 = 7") is not None


def test_parse_line_kinds() -> None:
    eq = parse_line("2x + 3 = 7")
    assert eq is not None and eq.kind == "eq"
    cont = parse_line("= x^2 - 4")
    assert cont is not None and cont.kind == "cont"
    labelled = parse_line("a) x^2")
    assert labelled is not None and labelled.kind == "expr"
    assert parse_line("") is None
    assert parse_line("x = ") is None
