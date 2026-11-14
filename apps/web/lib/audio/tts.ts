import { createStore } from "@/lib/store";

/** True while the tutor is talking (drives the mic dot and barge-in). */
export const speaking = createStore(false);

let queued = 0;

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
  return voices.find((v) => v.localService && /natural|samantha|google us/i.test(v.name)) ?? voices[0];
}

/** Speak with the browser's free speechSynthesis. Calls queue in order. */
export function speak(text: string): void {
  if (typeof speechSynthesis === "undefined" || !text.trim()) return;
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice();
  if (voice) u.voice = voice;
  u.rate = 1.05;
  queued++;
  speaking.set(true);
  const done = () => {
    queued = Math.max(0, queued - 1);
    if (queued === 0) speaking.set(false);
  };
  u.onend = done;
  u.onerror = done;
  speechSynthesis.speak(u);
}

/** Barge-in: stop talking the moment the student starts speaking. */
export function stopSpeaking(): void {
  if (typeof speechSynthesis === "undefined") return;
  queued = 0;
  speechSynthesis.cancel();
  speaking.set(false);
}
