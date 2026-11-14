"use client";

import { useEffect, useState } from "react";
import { checkHealth } from "@/lib/api";

type Status = "checking" | "up" | "down";

export function ApiStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    const ctrl = new AbortController();
    checkHealth(ctrl.signal).then((ok) => {
      if (!ctrl.signal.aborted) setStatus(ok ? "up" : "down");
    });
    return () => ctrl.abort();
  }, []);

  const label = { checking: "Checking tutor server…", up: "Tutor server online", down: "Tutor server offline" }[status];
  return (
    <p className="status" data-status={status} role="status">
      <span className="status-dot" aria-hidden />
      {label}
    </p>
  );
}
