"use client";

import { useRouter } from "next/navigation";

/** Mic access on iOS must start from a user tap, so sessions always begin with this button. */
export function StartSessionButton() {
  const router = useRouter();
  return (
    <button className="btn-primary" type="button" onClick={() => router.push(`/session/${crypto.randomUUID()}`)}>
      Start session
    </button>
  );
}
