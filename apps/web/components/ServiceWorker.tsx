"use client";

import { useEffect } from "react";

/** Registers /sw.js in production builds only, so dev never serves stale cached pages. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch((err: unknown) => {
      console.warn("service worker registration failed", err);
    });
  }, []);
  return null;
}
