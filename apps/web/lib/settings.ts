import { z } from "zod";
import { createStore } from "./store";

const Settings = z.object({
  /** 0 off, 1 light teasing, 2 sarcastic, 3 full roast (spec §1, §9). */
  roastLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0),
  /** Exam practice: no worked steps, no full solutions. */
  examMode: z.boolean().default(false),
  /** The one sound the tutor makes unasked. */
  chime: z.boolean().default(false),
  /** Always-on: only answer sentences that start with "hey tutor" (noisy rooms). */
  requireWakeWord: z.boolean().default(false),
  /** Headphones: the mic can't hear the tutor, so talking over it interrupts it (barge-in). */
  headphones: z.boolean().default(false),
});
export type TutorSettings = z.infer<typeof Settings>;

export const DEFAULT_SETTINGS: TutorSettings = Settings.parse({});
const KEY = "tutor-settings-v1";

/** Per-device settings. Session-level roast moves to Supabase in Phase 6. */
export const settings = createStore<TutorSettings>(DEFAULT_SETTINGS);

/** Parse stored JSON; anything invalid falls back to defaults. O(1). */
export function parseSettings(raw: string | null): TutorSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = Settings.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

let hydrated = false;

/** Load from localStorage once, then save every change. Storage may be unavailable. */
export function hydrateSettings(): void {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    settings.set(parseSettings(window.localStorage.getItem(KEY)));
  } catch {
    // private mode / blocked storage: keep defaults
  }
  settings.subscribe(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(settings.get()));
    } catch {
      // ignore: settings just won't persist
    }
  });
}

export function updateSettings(patch: Partial<TutorSettings>): void {
  settings.set((prev) => ({ ...prev, ...patch }));
}
