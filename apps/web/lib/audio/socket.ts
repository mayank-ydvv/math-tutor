import { env } from "@/lib/env";
import { AudioMessage } from "@/lib/tools/schema";

export type SpeechMode = "ptt" | "auto";

/** WS /audio client: binary PCM frames during speech, then `speech_end`. Reconnects lazily. */
export class AudioSocket {
  private ws: WebSocket | null = null;
  private opening: Promise<WebSocket> | null = null;

  constructor(
    private readonly sessionId: string,
    private readonly onMessage: (msg: AudioMessage) => void,
  ) {}

  private url(): string {
    const base = env.NEXT_PUBLIC_API_URL.replace(/^http/, "ws");
    return `${base}/audio?sessionId=${encodeURIComponent(this.sessionId)}`;
  }

  /** Open (or reuse) the socket. Call when the student presses the mic so it is ready by release. */
  connect(): Promise<WebSocket> {
    if (this.ws?.readyState === WebSocket.OPEN) return Promise.resolve(this.ws);
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url());
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        this.ws = ws;
        this.opening = null;
        resolve(ws);
      };
      ws.onerror = () => {
        this.opening = null;
        reject(new Error("Could not reach the tutor server"));
      };
      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
      };
      ws.onmessage = (e: MessageEvent) => {
        if (typeof e.data !== "string") return;
        const parsed = AudioMessage.safeParse(JSON.parse(e.data));
        if (parsed.success) this.onMessage(parsed.data);
        else console.warn("dropped invalid /audio message", e.data);
      };
    });
    return this.opening;
  }

  /** O(frame). Frames sent before the socket opens are queued by awaiting `connect()`. */
  sendFrame(pcm16: Int16Array<ArrayBuffer>): void {
    const ws = this.ws;
    if (ws?.readyState === WebSocket.OPEN) ws.send(pcm16);
    else void this.connect().then((s) => s.send(pcm16));
  }

  speechEnd(mode: SpeechMode, extra: { requireWakeWord?: boolean } = {}): void {
    void this.connect().then((s) => s.send(JSON.stringify({ type: "speech_end", mode, ...extra })));
  }

  /** Send a whole utterance (from the VAD) in ~100 ms frames, then end it. O(samples). */
  sendUtterance(pcm16: Int16Array<ArrayBuffer>, mode: SpeechMode, extra: { requireWakeWord?: boolean } = {}): void {
    const FRAME = 1600;
    for (let i = 0; i < pcm16.length; i += FRAME) this.sendFrame(pcm16.slice(i, i + FRAME));
    this.speechEnd(mode, extra);
  }

  cancel(): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "cancel" }));
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }
}
