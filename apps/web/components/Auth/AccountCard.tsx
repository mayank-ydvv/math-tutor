"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { authUser, initAuth, sendMagicLink, signOut } from "@/lib/sync/auth";
import { supabase } from "@/lib/sync/supabase";

interface SessionRow {
  id: string;
  created_at: string;
}

function RecentSessions() {
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  useEffect(() => {
    void supabase()
      ?.from("sessions")
      .select("id, created_at")
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data }) => setRows((data ?? []) as SessionRow[]));
  }, []);
  if (!rows) return null;
  if (rows.length === 0) return <p className="muted">No sessions yet. Start one and it shows up here on all your devices.</p>;
  return (
    <ul className="session-list">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`/session/${r.id}`}>
            Session from {new Date(r.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Sign in to sync a session across phone, tablet and laptop. Optional: the app works signed out. */
export function AccountCard() {
  const user = useStore(authUser);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    initAuth();
  }, []);

  if (!supabase()) {
    return <p className="muted">Cross-device sync is off on this server (no Supabase configured). Sessions stay on this device.</p>;
  }
  if (user === undefined) return null;
  if (user) {
    return (
      <section className="account" aria-label="Your account">
        <p>
          Signed in as <strong>{user.email}</strong> ·{" "}
          <button type="button" className="link-button" onClick={() => void signOut()}>
            Sign out
          </button>
        </p>
        <h2>Your sessions</h2>
        <RecentSessions />
      </section>
    );
  }
  return (
    <section className="account" aria-label="Sign in">
      <h2>Use it on all your devices</h2>
      <p className="muted">Sign in and your pages, ink and the tutor&apos;s marks follow you from phone to laptop.</p>
      {sent ? (
        <p role="status">Check {sent} for a sign-in link.</p>
      ) : (
        <form
          className="ask-box"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const err = await sendMagicLink(email.trim());
            if (err) setError(err);
            else setSent(email.trim());
          }}
        >
          <label htmlFor="email" className="visually-hidden">
            Email
          </label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
          <button type="submit">Email me a link</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
