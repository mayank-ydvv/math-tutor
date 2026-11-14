import { useSyncExternalStore } from "react";

/** Spec §10: tablet = canvas only, voice-first; laptop = canvas + side panel; phone = page + bottom sheet. */
export type Layout = "phone" | "tablet" | "laptop";

export const PHONE_MAX = 640;
export const LAPTOP_MIN = 1024;

/** O(1). Touch-first screens stay voice-first even when wide (iPad Pro landscape). */
export function pickLayout(width: number, coarsePointer: boolean): Layout {
  if (width < PHONE_MAX) return "phone";
  if (coarsePointer || width < LAPTOP_MIN) return "tablet";
  return "laptop";
}

function read(): Layout {
  return pickLayout(window.innerWidth, window.matchMedia("(pointer: coarse)").matches);
}

function subscribe(onChange: () => void): () => void {
  const mq = window.matchMedia("(pointer: coarse)");
  window.addEventListener("resize", onChange);
  mq.addEventListener("change", onChange);
  return () => {
    window.removeEventListener("resize", onChange);
    mq.removeEventListener("change", onChange);
  };
}

export function useLayout(): Layout {
  return useSyncExternalStore(subscribe, read, () => "laptop");
}
