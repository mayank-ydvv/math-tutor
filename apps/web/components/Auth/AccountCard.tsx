"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { authUser, initAuth, sendMagicLink, signOut } from "@/lib/sync/auth";
import { deleteSession } from "@/lib/sync/deleteSession";
import { supabase } from "@/lib/sync/supabase";

interface SessionRow {
  id: string;
  created_at: string;
}

function RecentSessions({ userId }: { userId: string }) {
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  const remove = async (r: SessionRow) => {
    if (!window.confirm("Delete this session? Its pages, ink and the tutor's marks are removed from all your devices. This can't be undone.")) return;
    setError(null);
    try {
      await deleteSession(r.id, userId);
      setRows((prev) => prev?.filter((x) => x.id !== r.id) ?? null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <>
      <ul className="session-list">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/session/${r.id}`}>
              Session from {new Date(r.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
            </Link>{" "}
            <button type="button" className="link-button danger" onClick={() => void remove(r)}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </>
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
        <RecentSessions userId={user.id} />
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
