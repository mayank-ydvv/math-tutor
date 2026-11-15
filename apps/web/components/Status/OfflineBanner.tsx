"use client";

import { useSyncExternalStore } from "react";

function subscribe(cb: () => void): () => void {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Writing keeps working offline (local storage); only the tutor needs the network. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <p className="offline-banner" role="status">
      You&apos;re offline. Keep writing: it&apos;s saved here, and the tutor checks it when you&apos;re back.
    </p>
  );
}
