from app.agent.tools import (
    DrawGraph,
    Highlight,
    Speak,
    tool_declarations,
    validate_tool_call,
)

LINES = {"L1", "L2"}


def test_valid_calls_parse() -> None:
    assert isinstance(
        validate_tool_call({"tool": "highlight", "lineId": "L1"}, line_ids=LINES), Highlight
    )
    g = validate_tool_call(
        {"tool": "draw_graph", "expr": "x^2", "nearLineId": "L2", "xRange": [-2, 2]},
        line_ids=LINES,
    )
    assert isinstance(g, DrawGraph) and g.xRange == (-2.0, 2.0)


def test_unknown_line_is_dropped() -> None:
    assert validate_tool_call({"tool": "highlight", "lineId": "L9"}, line_ids=LINES) is None
    assert (
        validate_tool_call(
            {"tool": "write_handwriting", "afterLineId": "L3", "latex": "x=2"}, line_ids=LINES
        )
        is None
    )


def test_invalid_shapes_are_dropped() -> None:
    assert validate_tool_call({"tool": "speak"}, line_ids=LINES) is None
    assert validate_tool_call({"tool": "explode"}, line_ids=LINES) is None
    assert validate_tool_call({"tool": "speak", "text": "hi", "x": 1}, line_ids=LINES) is None
    long_note = {"tool": "mark_mistake", "lineId": "L1", "note": "x" * 81}
    assert validate_tool_call(long_note, line_ids=LINES) is None


def test_disallowed_tool_is_dropped() -> None:
    call = {"tool": "write_handwriting", "afterLineId": "L1", "latex": "x=2"}
    assert validate_tool_call(call, line_ids=LINES, allowed=frozenset({"speak"})) is None


def test_speech_is_capped_at_two_sentences() -> None:
    s = validate_tool_call({"tool": "speak", "text": "One. Two? Three! Four."}, line_ids=LINES)
    assert isinstance(s, Speak) and s.text == "One. Two?"


def test_declarations_hide_the_discriminator() -> None:
    decls = {d["name"]: d for d in tool_declarations()}
    assert set(decls) == {"speak", "highlight", "mark_mistake", "write_handwriting", "draw_graph"}
    assert "tool" not in decls["speak"]["parameters"]["properties"]
    assert decls["mark_mistake"]["parameters"]["required"] == ["lineId", "note"]
    assert [d["name"] for d in tool_declarations(frozenset({"speak"}))] == ["speak"]
