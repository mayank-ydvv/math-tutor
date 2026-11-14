import { createStore } from "./store";

/** The voice session of the open notebook, for UI outside the voice controls (panel, sheet). */
export interface ActiveSession {
  askTyped(text: string): void;
}

export const activeSession = createStore<ActiveSession | null>(null);
