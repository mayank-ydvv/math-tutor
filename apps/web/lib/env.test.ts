import { describe, expect, it } from "vitest";
import { parsePublicEnv } from "./env";

describe("parsePublicEnv", () => {
  it("falls back to the local API when unset or empty", () => {
    expect(parsePublicEnv({}).NEXT_PUBLIC_API_URL).toBe("http://localhost:8000");
    expect(parsePublicEnv({ NEXT_PUBLIC_API_URL: "" }).NEXT_PUBLIC_API_URL).toBe(
      "http://localhost:8000",
    );
  });

  it("keeps a valid URL", () => {
    const env = parsePublicEnv({ NEXT_PUBLIC_API_URL: "https://api.example.com" });
    expect(env.NEXT_PUBLIC_API_URL).toBe("https://api.example.com");
  });

  it("rejects a malformed URL", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_API_URL: "not a url" })).toThrow();
  });
});
