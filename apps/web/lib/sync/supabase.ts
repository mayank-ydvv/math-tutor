import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

let client: SupabaseClient | null | undefined;

/** The Supabase client, or null when sync isn't configured (the app then works locally). */
export function supabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  client = url && key ? createClient(url, key, { auth: { persistSession: true, detectSessionInUrl: true } }) : null;
  return client;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only real session ids (from "Start session") sync; ad-hoc URLs stay local. */
export function isUuid(id: string): boolean {
  return UUID.test(id);
}
