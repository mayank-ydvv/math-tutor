import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleTrigger } from "./idle";

describe("createIdleTrigger", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("fires once, 2 s after the last poke", () => {
    const fire = vi.fn();
    const t = createIdleTrigger(fire);
    t.poke();
    vi.advanceTimersByTime(1500);
    t.poke();
    vi.advanceTimersByTime(1999);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fire).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("cancel stops a pending fire", () => {
    const fire = vi.fn();
    const t = createIdleTrigger(fire, 100);
    t.poke();
    t.cancel();
    vi.advanceTimersByTime(500);
    expect(fire).not.toHaveBeenCalled();
  });
});
