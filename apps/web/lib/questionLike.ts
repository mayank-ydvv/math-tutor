/**
 * Cheap guess, before the intent gate answers, that a transcript is a question for the
 * tutor. When it is, the client starts /ask in parallel with the gate and holds the answer
 * until the gate agrees, taking the gate (~0.4 s) off the critical path (spec §11).
 * A wrong guess only costs one cancelled request; the gate still decides. O(len(text)).
 */
const OPENERS =
  /^(?:hey tutor\W*)?(?:how|why|what|what's|whats|when|where|which|who|can you|could you|would you|will you|is|are|does|do|did|should|help|explain|show me|graph|plot|finish|check|wait why)\b/i;

export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  if (t.length < 6) return false;
  return t.endsWith("?") || OPENERS.test(t);
}
