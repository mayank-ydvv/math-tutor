import { z } from "zod";

/** Agent tool calls (spec §7). Mirrors services/api/app/agent/tools.py. */
export const ToolCall = z.discriminatedUnion("tool", [
  z.object({ tool: z.literal("speak"), text: z.string().min(1) }).strict(),
  z.object({ tool: z.literal("highlight"), lineId: z.string().min(1) }).strict(),
  z.object({ tool: z.literal("mark_mistake"), lineId: z.string().min(1), note: z.string().min(1).max(80) }).strict(),
  z.object({ tool: z.literal("write_handwriting"), afterLineId: z.string().min(1), latex: z.string().min(1) }).strict(),
  z
    .object({
      tool: z.literal("draw_graph"),
      expr: z.string().min(1),
      nearLineId: z.string().min(1),
      xRange: z.tuple([z.number(), z.number()]).optional(),
    })
    .strict(),
]);
export type ToolCall = z.infer<typeof ToolCall>;

export const BBoxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);

export const OcrLine = z.object({ id: z.string().min(1), latex: z.string(), bbox: BBoxSchema });
export type OcrLine = z.infer<typeof OcrLine>;

/** Non-tool events on the /ask stream. */
export const AskControl = z.discriminatedUnion("type", [
  z.object({ type: z.literal("lines"), lines: z.array(OcrLine) }),
  z.object({ type: z.literal("error"), message: z.string(), code: z.string().optional() }),
  z.object({ type: z.literal("done") }),
]);
export type AskControl = z.infer<typeof AskControl>;

export type AskEvent = { kind: "tool"; call: ToolCall } | { kind: "control"; event: AskControl };

/** Validate one parsed SSE payload. Unknown or invalid events return null (and are logged). O(1). */
export function parseAskEvent(raw: unknown): AskEvent | null {
  const tool = ToolCall.safeParse(raw);
  if (tool.success) return { kind: "tool", call: tool.data };
  const control = AskControl.safeParse(raw);
  if (control.success) return { kind: "control", event: control.data };
  console.warn("dropped invalid /ask event", raw);
  return null;
}

/** Messages the server sends on WS /audio. */
export const AudioMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("partial"), text: z.string() }),
  z.object({ type: z.literal("final"), text: z.string() }),
  z.object({ type: z.literal("gate"), ask: z.boolean() }),
  z.object({ type: z.literal("command"), name: z.literal("stop") }),
  z.object({ type: z.literal("error"), message: z.string(), code: z.string().optional() }),
]);
export type AudioMessage = z.infer<typeof AudioMessage>;

/** POST /check response (spec §7, plus `removed` / `cleared`). */
export const CheckResponse = z.object({
  lines: z.array(OcrLine),
  mistakes: z.array(
    z.object({ lineId: z.string().min(1), note: z.string().min(1).max(80), roast: z.string().optional() }),
  ),
  removed: z.array(z.string()).default([]),
  cleared: z.array(z.string()).default([]),
});
export type CheckResponse = z.infer<typeof CheckResponse>;
