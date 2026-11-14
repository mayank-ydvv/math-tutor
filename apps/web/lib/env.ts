import { z } from "zod";

const PublicEnv = z.object({
  NEXT_PUBLIC_API_URL: z.url().default("http://localhost:8000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().default(""),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().default(""),
});
export type PublicEnv = z.infer<typeof PublicEnv>;

/** Parse public env vars. Empty strings count as unset so `.env` placeholders fall back to defaults. */
export function parsePublicEnv(raw: Record<string, string | undefined>): PublicEnv {
  const cleaned = Object.fromEntries(
    Object.entries(raw).filter(([, v]) => v !== undefined && v !== ""),
  );
  return PublicEnv.parse(cleaned);
}

// Next inlines NEXT_PUBLIC_* only when referenced literally, so list them explicitly.
export const env = parsePublicEnv({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
});
