import { describe, expect, it } from "vitest";
import { pickLayout } from "./layout";

describe("pickLayout", () => {
  it("phones are phones whatever the pointer", () => {
    expect(pickLayout(390, true)).toBe("phone");
    expect(pickLayout(600, false)).toBe("phone");
  });
  it("touch screens are tablets, even wide ones", () => {
    expect(pickLayout(820, true)).toBe("tablet");
    expect(pickLayout(1366, true)).toBe("tablet");
  });
  it("wide mouse screens get the side panel; narrow windows don't", () => {
    expect(pickLayout(1440, false)).toBe("laptop");
    expect(pickLayout(900, false)).toBe("tablet");
  });
});
