import { createStore } from "./store";

export type TutorStatus = "idle" | "listening" | "transcribing" | "thinking" | "error";

export interface Entry {
  id: number;
  role: "student" | "tutor";
  text: string;
}

export const status = createStore<TutorStatus>("idle");
export const statusMessage = createStore<string | null>(null);
export const conversation = createStore<readonly Entry[]>([]);

const MAX_ENTRIES = 50;
let nextId = 1;

/** Append a line to the transcript (bounded, so memory doesn't grow with session length). */
export function addEntry(role: Entry["role"], text: string): void {
  conversation.set((prev) => [...prev.slice(-(MAX_ENTRIES - 1)), { id: nextId++, role, text }]);
}

/** The student's last `n` utterances, oldest first, for the gate and the agent. */
export function recentStudent(n = 3): string[] {
  return conversation
    .get()
    .filter((e) => e.role === "student")
    .slice(-n)
    .map((e) => e.text);
}

export function fail(message: string): void {
  status.set("error");
  statusMessage.set(message);
}
