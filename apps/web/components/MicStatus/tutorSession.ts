import { DefaultColorStyle } from "tldraw";
import { currentPage, exportRegion } from "@/components/Canvas/notebook";
import { editorStore } from "@/components/Canvas/sessionState";
import { ask } from "@/lib/api";
import { Mic } from "@/lib/audio/mic";
import { AudioSocket } from "@/lib/audio/socket";
import { stopSpeaking } from "@/lib/audio/tts";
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

/**
 * One voice session: push-to-talk → WS /audio → transcript → /ask → tool calls on the page.
 * Phase 5 adds always-on listening (VAD + intent gate) on top of the same pipeline.
 */
export class TutorSession {
  private readonly mic = new Mic((pcm) => this.socket.sendFrame(pcm));
  private readonly socket: AudioSocket;
  private speechEndAt = 0;
  /** True between press and release, even while the mic is still opening. */
  private pressed = false;
  private inflight: AbortController | null = null;

  constructor(private readonly sessionId: string) {
    this.socket = new AudioSocket(sessionId, (m) => this.onAudio(m));
  }

  /** Must run inside a tap/press handler: iOS only grants the mic from a user gesture. */
  async pressStart(): Promise<void> {
    this.pressed = true;
    stopSpeaking(); // barge-in
    this.inflight?.abort();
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
    this.socket.speechEnd("ptt");
  }

  private onAudio(msg: AudioMessage): void {
    switch (msg.type) {
      case "final":
        mark("speech_end → final transcript", this.speechEndAt);
        if (msg.text) addEntry("student", msg.text);
        else status.set("idle");
        break;
      case "gate":
        if (msg.ask) void this.runAsk();
        else if (status.get() === "transcribing") status.set("idle");
        break;
      case "error":
        fail(msg.message);
        break;
      case "partial":
        break;
    }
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
            if (first) mark("speech_end → first tool call", this.speechEndAt);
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
    this.inflight?.abort();
    this.mic.close();
    this.socket.close();
    stopSpeaking();
  }
}
