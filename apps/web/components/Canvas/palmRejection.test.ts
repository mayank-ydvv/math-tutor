import { describe, expect, it, vi } from "vitest";
import { attachPalmRejection } from "./palmRejection";

function pointer(pointerType: string): Event {
  return Object.assign(new Event("pointerdown"), { pointerType });
}

describe("attachPalmRejection", () => {
  it("enters pen mode on the first pen touch only", () => {
    const target = new EventTarget();
    const enter = vi.fn();
    attachPalmRejection(target, enter);
    target.dispatchEvent(pointer("touch"));
    target.dispatchEvent(pointer("mouse"));
    expect(enter).not.toHaveBeenCalled();
    target.dispatchEvent(pointer("pen"));
    target.dispatchEvent(pointer("pen"));
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it("stops listening after cleanup", () => {
    const target = new EventTarget();
    const enter = vi.fn();
    attachPalmRejection(target, enter)();
    target.dispatchEvent(pointer("pen"));
    expect(enter).not.toHaveBeenCalled();
  });
});
