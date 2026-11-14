import { createStore } from "@/lib/store";
import { supabase } from "./supabase";

export interface AuthUser {
  id: string;
  email: string | null;
}

/** undefined = still loading; null = signed out. */
export const authUser = createStore<AuthUser | null | undefined>(undefined);

let started = false;

export function initAuth(): void {
  if (started) return;
  started = true;
  const sb = supabase();
  if (!sb) {
    authUser.set(null);
    return;
  }
  void sb.auth.getSession().then(({ data }) => {
    const u = data.session?.user;
    authUser.set(u ? { id: u.id, email: u.email ?? null } : null);
  });
  sb.auth.onAuthStateChange((_event, session) => {
    const u = session?.user;
    authUser.set(u ? { id: u.id, email: u.email ?? null } : null);
  });
}

/** Passwordless: Supabase emails a sign-in link back to this site. */
export async function sendMagicLink(email: string): Promise<string | null> {
  const sb = supabase();
  if (!sb) return "Sync isn't configured.";
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
  return error ? error.message : null;
}

export async function signOut(): Promise<void> {
  await supabase()?.auth.signOut();
}

/** Resolves with the signed-in user, or null (signed out / sync off). */
export function waitForAuth(): Promise<AuthUser | null> {
  initAuth();
  const now = authUser.get();
  if (now !== undefined) return Promise.resolve(now);
  return new Promise((resolve) => {
    const off = authUser.subscribe(() => {
      const u = authUser.get();
      if (u === undefined) return;
      off();
      resolve(u);
    });
  });
}
