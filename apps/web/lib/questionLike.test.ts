import { describe, expect, it } from "vitest";
import { looksLikeQuestion } from "./questionLike";

describe("looksLikeQuestion", () => {
  it("catches questions and requests", () => {
    for (const t of [
      "How do I start the first problem?",
      "wait why is this negative",
      "can you check my last line",
      "Graph this for me.",
      "hey tutor, what's next",
      "Is the derivative of x cubed three x squared",
      "I'm stuck, what should I try?",
    ]) {
      expect(looksLikeQuestion(t), t).toBe(true);
    }
  });

  it("skips background talk", () => {
    for (const t of [
      "ugh I hate this",
      "Mom, I'll be down in five minutes.",
      "okay so two x plus three equals seven",
      "find the Laplace transform of e to the minus two t",
      "ok",
    ]) {
      expect(looksLikeQuestion(t), t).toBe(false);
    }
  });
});
