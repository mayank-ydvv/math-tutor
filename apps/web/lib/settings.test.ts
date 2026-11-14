import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings } from "./settings";

describe("parseSettings", () => {
  it("defaults to roast off, exam mode off, chime off", () => {
    expect(DEFAULT_SETTINGS).toEqual({ roastLevel: 0, examMode: false, chime: false, requireWakeWord: false, headphones: false });
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid values and fills missing ones", () => {
    expect(parseSettings('{"roastLevel":2}')).toMatchObject({ roastLevel: 2, examMode: false, chime: false });
  });

  it("rejects invalid or corrupt data", () => {
    expect(parseSettings('{"roastLevel":7}')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{not json")).toEqual(DEFAULT_SETTINGS);
  });
});
