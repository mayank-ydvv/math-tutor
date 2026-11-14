import { createStore } from "@/lib/store";
import { floatTo16 } from "./pcm";

export type ListenState = "off" | "starting" | "listening" | "hearing" | "paused" | "error";

/** Always-on listening state, for the mic dot. */
export const listenState = createStore<ListenState>("off");

/** iPhone / iPad (including iPadOS that reports as a Mac). */
export function isIOS(ua = typeof navigator === "undefined" ? "" : navigator.userAgent, touchPoints = typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints): boolean {
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/** VAD tuning. End-of-speech waits `redemptionMs` of silence; shorter cuts students off
 * mid-thought, longer adds latency (spec §11 budgets ~300 ms for this stage). */
export const VAD_TUNING = {
  positiveSpeechThreshold: 0.6,
  negativeSpeechThreshold: 0.45,
  minSpeechMs: 400,
  redemptionMs: 450,
  preSpeechPadMs: 300,
} as const;

interface Callbacks {
  onSpeechStart: () => void;
  /** One finished utterance, 16 kHz 16-bit PCM. */
  onUtterance: (pcm16: Int16Array<ArrayBuffer>) => void;
}

type MicVAD = Awaited<ReturnType<(typeof import("@ricky0123/vad-web"))["MicVAD"]["new"]>>;

/**
 * Background listening with on-device VAD (Silero via onnxruntime-web, the only ML on
 * the client). Audio leaves the device only as finished utterances of detected speech.
 * `start()` must run from a tap (iOS mic + AudioContext rules).
 */
export class AlwaysOnListener {
  private vad: MicVAD | null = null;

  constructor(private readonly cb: Callbacks) {}

  async start(): Promise<void> {
    if (this.vad) return this.resume();
    listenState.set("starting");
    try {
      const { MicVAD } = await import("@ricky0123/vad-web");
      this.vad = await MicVAD.new({
        ortConfig: (ort) => {
          ort.env.wasm.numThreads = 1; // no cross-origin isolation, so no wasm threads
        },
        model: "v5",
        baseAssetPath: "/vad/",
        onnxWASMBasePath: "/vad/",
        ...VAD_TUNING,
        onSpeechStart: () => {
          listenState.set("hearing");
          this.cb.onSpeechStart();
        },
        onVADMisfire: () => listenState.set("listening"),
        onSpeechEnd: (audio: Float32Array) => {
          listenState.set("listening");
          this.cb.onUtterance(floatTo16(audio));
        },
      });
      await this.vad.start();
      listenState.set("listening");
    } catch (e) {
      console.warn("VAD failed to start", e);
      listenState.set("error");
      throw e;
    }
  }

  async pause(): Promise<void> {
    if (!this.vad || listenState.get() === "off") return;
    await this.vad.pause();
    listenState.set("paused");
  }

  async resume(): Promise<void> {
    if (!this.vad) return;
    await this.vad.start();
    listenState.set("listening");
  }

  async stop(): Promise<void> {
    const vad = this.vad;
    this.vad = null;
    listenState.set("off");
    await vad?.destroy();
  }
}
