import { z } from "zod";
import { env } from "./env";

const Health = z.object({ ok: z.literal(true) });

/** GET /health. Resolves false on any network or shape error. O(1). */
export async function checkHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/health`, { signal, cache: "no-store" });
    return res.ok && Health.safeParse(await res.json()).success;
  } catch {
    return false;
  }
}
