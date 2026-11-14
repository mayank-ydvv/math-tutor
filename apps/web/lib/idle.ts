/** Default pen-idle delay before an automatic mistake check (spec §8.2). */
export const PEN_IDLE_MS = 2000;

export interface IdleTrigger {
  /** Call on every pen activity; restarts the countdown. O(1). */
  poke(): void;
  cancel(): void;
}

/** Debounce: `fire` runs once, `ms` after the last `poke()`. */
export function createIdleTrigger(fire: () => void, ms = PEN_IDLE_MS): IdleTrigger {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    poke() {
      cancel();
      timer = setTimeout(() => {
        timer = null;
        fire();
      }, ms);
    },
    cancel,
  };
}
