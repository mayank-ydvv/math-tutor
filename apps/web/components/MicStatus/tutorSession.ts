import { DefaultColorStyle } from "tldraw";
import { currentPage, exportRegion } from "@/components/Canvas/notebook";
import { editorStore } from "@/components/Canvas/sessionState";
import { ask } from "@/lib/api";
import { AlwaysOnListener, isIOS, listenState } from "@/lib/audio/listener";
import { Mic } from "@/lib/audio/mic";
import { AudioSocket } from "@/lib/audio/socket";
import { speaking, stopSpeaking } from "@/lib/audio/tts";
import { ScreenWakeLock } from "@/lib/audio/wakeLock";
import { addEntry, fail, recentStudent, status, statusMessage } from "@/lib/conversation";
import { penColorHex } from "@/lib/handwriting";
import { blobToBase64 } from "@/lib/image";
import { linesForAsk, mergeLines } from "@/lib/lines";
import { settings } from "@/lib/settings";
import type { AudioMessage } from "@/lib/tools/schema";
import { clearHighlights, renderToolCall } from "@/lib/tools/render";

/** Per-stage timings, logged with `?debug=1` (spec §11). */
function mark(stage: string, since: number): void {
  if (typeof window !== "undefined" && "__tutor" in window) {
    console.debug(`[latency] ${stage}: ${Math.round(performance.now() - since)} ms`);
  }
}

interface Pending {
  mode: "ptt" | "auto";
  /** Heard while the tutor was talking through speakers: may be its own echo. */
  whileSpeaking: boolean;
}

/**
 * One voice session. Two ways in, one pipeline:
 * - always-on: VAD utterance → WS /audio (mode auto) → intent gate → /ask
 * - push-to-talk (fallback): held button → WS /audio (mode ptt) → /ask
 * Server replies arrive in order per utterance, so a FIFO pairs each with its origin.
 */
export class TutorSession {
  private readonly mic = new Mic((pcm) => this.socket.sendFrame(pcm));
  private readonly socket: AudioSocket;
  private readonly listener = new AlwaysOnListener({
    onSpeechStart: () => this.onSpeechStart(),
    onUtterance: (pcm) => this.onUtterance(pcm),
  });
  private readonly wakeLock = new ScreenWakeLock();
  private readonly pending: Pending[] = [];
  private lastFinal = "";
  private speechEndAt = 0;
  /** True between press and release, even while the mic is still opening. */
  private pressed = false;
  private inflight: AbortController | null = null;

  constructor(private readonly sessionId: string) {
    this.socket = new AudioSocket(sessionId, (m) => this.onAudio(m));
    document.addEventListener("visibilitychange", this.onVisibility);
    Mic.prefetch();
  }

  // ---------- always-on ----------

  /** From a tap: iOS only allows the mic and audio to start inside a user gesture. */
  async startListening(): Promise<void> {
    statusMessage.set(null);
    try {
      await Promise.all([this.listener.start(), this.socket.connect()]);
      await this.wakeLock.enable();
    } catch {
      fail("Couldn't start listening. Check mic permission, or hold the mic button instead.");
    }
  }

  async stopListening(): Promise<void> {
    this.wakeLock.disable();
    await this.listener.stop();
  }

  /** One tap after the tab was backgrounded (needed on iOS). */
  async resumeListening(): Promise<void> {
    await this.listener.resume();
    await this.wakeLock.enable();
  }

  private readonly onVisibility = () => {
    const state = listenState.get();
    if (document.visibilityState === "hidden") {
      if (state === "listening" || state === "hearing") void this.listener.pause();
    } else if (state === "paused" && !isIOS()) {
      void this.listener.resume(); // desktop/Android can resume without a tap
    }
  };

  private onSpeechStart(): void {
    // With headphones the mic can't hear the tutor, so talking over it is a real interruption.
    if (speaking.get() && settings.get().headphones) stopSpeaking();
  }

  private onUtterance(pcm16: Int16Array<ArrayBuffer>): void {
    if (this.pressed) return; // push-to-talk owns the mic right now
    this.pending.push({ mode: "auto", whileSpeaking: speaking.get() && !settings.get().headphones });
    this.speechEndAt = performance.now();
    this.socket.sendUtterance(pcm16, "auto", { requireWakeWord: settings.get().requireWakeWord });
  }

  // ---------- push-to-talk ----------

  /** Must run inside a tap/press handler: iOS only grants the mic from a user gesture. */
  async pressStart(): Promise<void> {
    this.pressed = true;
    stopSpeaking(); // barge-in
    this.inflight?.abort();
    if (listenState.get() === "hearing") this.socket.cancel();
    statusMessage.set(null);
    try {
      await Promise.all([this.mic.open(), this.socket.connect()]);
    } catch (e) {
      const msg = (e as Error).message;
      fail(
        msg === "denied"
          ? "Microphone blocked. Allow mic access for this site, then try again."
          : msg === "unavailable"
            ? "No microphone found."
            : "Can't reach the tutor server.",
      );
      return;
    }
    if (!this.pressed) return status.set("idle"); // released before the mic was ready
    this.mic.capturing = true;
    status.set("listening");
  }

  pressEnd(): void {
    this.pressed = false;
    if (!this.mic.capturing) return;
    this.mic.capturing = false;
    this.speechEndAt = performance.now();
    status.set("transcribing");
    this.pending.push({ mode: "ptt", whileSpeaking: false });
    this.socket.speechEnd("ptt");
  }

  private onAudio(msg: AudioMessage): void {
    switch (msg.type) {
      case "final":
        mark("speech_end → final transcript", this.speechEndAt);
        this.lastFinal = msg.text;
        break;
      case "command":
        // "stop": silence the tutor and drop whatever it was about to say.
        stopSpeaking();
        this.inflight?.abort();
        status.set("idle");
        break;
      case "gate": {
        mark("speech_end → gate", this.speechEndAt);
        const origin = this.pending.shift();
        // Only addressed sentences enter the transcript; background talk is never kept.
        if (msg.ask && this.lastFinal && !origin?.whileSpeaking) {
          addEntry("student", this.lastFinal);
          void this.runAsk();
        } else if (status.get() === "transcribing") {
          status.set("idle");
        }
        break;
      }
      case "error":
        // The server answers a failed utterance with `error` instead of final + gate.
        this.pending.shift();
        fail(msg.message);
        break;
      case "partial":
        break;
    }
  }

  /** A question typed instead of spoken: it skips the gate, like push-to-talk. */
  askTyped(text: string): void {
    const t = text.trim();
    if (!t) return;
    stopSpeaking();
    this.inflight?.abort();
    addEntry("student", t);
    void this.runAsk();
  }

  private async runAsk(): Promise<void> {
    const editor = editorStore.get();
    const page = editor ? currentPage(editor) : null;
    const [transcript, ...older] = recentStudent(4).reverse();
    if (!editor || !page || !transcript) return status.set("idle");

    status.set("thinking");
    const ctrl = new AbortController();
    this.inflight = ctrl;
    try {
      const snapshot = await blobToBase64((await exportRegion(editor, page.rect)).blob);
      clearHighlights();
      const ctx = {
        pageId: page.id,
        penColor: penColorHex(editor.getStyleForNextShape(DefaultColorStyle)),
        pageAspect: page.rect.h / page.rect.w,
      };
      let first = true;
      await ask(
        {
          sessionId: this.sessionId,
          pageId: page.id,
          transcript,
          recentTranscript: older.reverse(),
          snapshot,
          lines: linesForAsk(page.id),
          roastLevel: settings.get().roastLevel,
          examMode: settings.get().examMode,
        },
        (event) => {
          if (event.kind === "tool") {
            if (first) {
              mark("speech_end → first tool call", this.speechEndAt);
              statusMessage.set(null); // the tutor is answering again: drop any old error
            }
            first = false;
            renderToolCall(event.call, ctx);
          } else if (event.event.type === "lines") {
            mergeLines(page.id, event.event.lines);
          } else if (event.event.type === "error") {
            fail(event.event.message);
          }
        },
        ctrl.signal,
      );
      if (status.get() === "thinking") status.set("idle");
    } catch (e) {
      if ((e as Error).name !== "AbortError") fail((e as Error).message);
    } finally {
      if (this.inflight === ctrl) this.inflight = null;
    }
  }

  dispose(): void {
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.wakeLock.disable();
    void this.listener.stop();
    this.inflight?.abort();
    this.mic.close();
    this.socket.close();
    stopSpeaking();
  }
}
