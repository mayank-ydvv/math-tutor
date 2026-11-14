import { describe, expect, it, vi } from "vitest";
import { createStore } from "./store";

describe("createStore", () => {
  it("notifies on change only", () => {
    const s = createStore(1);
    const l = vi.fn();
    const off = s.subscribe(l);
    s.set(1);
    expect(l).not.toHaveBeenCalled();
    s.set((v) => v + 1);
    expect(s.get()).toBe(2);
    expect(l).toHaveBeenCalledTimes(1);
    off();
    s.set(5);
    expect(l).toHaveBeenCalledTimes(1);
  });
});
