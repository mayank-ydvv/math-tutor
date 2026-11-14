import { settings } from "@/lib/settings";

let ctx: AudioContext | null = null;

/** The one sound the tutor makes unasked (spec §1), off unless enabled. A soft two-note
 * chime via WebAudio: no audio file to download. */
export function playMistakeChime(): void {
  if (!settings.get().chime || typeof AudioContext === "undefined") return;
  ctx ??= new AudioContext();
  const t = ctx.currentTime;
  [660, 520].forEach((freq, i) => {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t + i * 0.12);
    gain.gain.linearRampToValueAtTime(0.08, t + i * 0.12 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.25);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(t + i * 0.12);
    osc.stop(t + i * 0.12 + 0.3);
  });
}
