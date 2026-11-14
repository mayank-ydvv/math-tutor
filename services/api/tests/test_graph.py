import pytest

from app.agent.graph import normalize_graph_expr
from app.agent.tools import DrawGraph, validate_tool_call


@pytest.mark.parametrize(
    ("raw", "out"),
    [
        ("x^2 - 3*x", "x^2-3*x"),
        ("y = 2x + 1", "2*x+1"),
        ("f(x) = sin(2x)", "sin(2*x)"),
        ("e^(-2x)", "E^(-2*x)"),
        ("ln(x) + pi", "log(x)+PI"),
        ("3(x+1)(x-2)", "3*(x+1)*(x-2)"),
        ("x sin(x)", "x*sin(x)"),
        ("sqrt(abs(x))", "sqrt(abs(x))"),
    ],
)
def test_normalizes_to_function_plot_syntax(raw: str, out: str) -> None:
    assert normalize_graph_expr(raw) == out


@pytest.mark.parametrize(
    "raw",
    [
        "alert(1)",
        "x; fetch('/')",
        "\\frac{1}{x}",
        "window.location",
        "y^2 + x",  # implicit relation: not a function of x
        "sin(x",
        "",
        "x" * 300,
    ],
)
def test_rejects_anything_else(raw: str) -> None:
    assert normalize_graph_expr(raw) is None


def test_tool_call_carries_the_normalized_expr() -> None:
    call = validate_tool_call(
        {"tool": "draw_graph", "expr": "y = 2x", "nearLineId": "L1"}, line_ids={"L1"}
    )
    assert isinstance(call, DrawGraph) and call.expr == "2*x"
    bad_range = {"tool": "draw_graph", "expr": "x", "nearLineId": "L1", "xRange": [3, -3]}
    assert validate_tool_call(bad_range, line_ids={"L1"}) is None
    assert (
        validate_tool_call(
            {"tool": "draw_graph", "expr": "alert(1)", "nearLineId": "L1"}, line_ids={"L1"}
        )
        is None
    )
