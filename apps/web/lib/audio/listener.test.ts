import { describe, expect, it } from "vitest";
import { isIOS } from "./listener";

describe("isIOS", () => {
  it("detects iPhone, iPad and iPadOS desktop mode", () => {
    expect(isIOS("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)", 5)).toBe(true);
    expect(isIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(isIOS("Mozilla/5.0 (Linux; Android 15)", 5)).toBe(false);
  });
});
