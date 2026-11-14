import { describe, expect, it } from "vitest";
import { SseParser } from "./sse";

describe("SseParser", () => {
  it("handles events split across chunks", () => {
    const p = new SseParser();
    expect(p.push('data: {"tool":"hi')).toEqual([]);
    expect(p.push('ghlight"}\n')).toEqual([]);
    expect(p.push('\ndata: {"type":"done"}\n\n')).toEqual(['{"tool":"highlight"}', '{"type":"done"}']);
  });

  it("ignores comments and joins multi-line data", () => {
    const p = new SseParser();
    expect(p.push(": keepalive\n\ndata: a\ndata: b\r\n\r\n")).toEqual(["a\nb"]);
  });
});
