import { Downsampler } from "./pcm";

export type MicError = "denied" | "unavailable";

/**
 * The microphone, opened once per session (iOS requires the first open to come from a tap)
 * and kept open so push-to-talk starts instantly. Frames reach `onFrame` only while
 * `capturing` is true: audio leaves the device only during speech.
 */
export class Mic {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  /** Held on purpose: an unreferenced source node can be garbage-collected, silently
   * cutting the mic off after the first batch. */
  private source: MediaStreamAudioSourceNode | null = null;
  capturing = false;

  constructor(private readonly onFrame: (pcm16: Int16Array<ArrayBuffer>) => void) {}

  /** Fetch the worklet code ahead of the first press (HTTP cache), without opening the mic. */
  static prefetch(): void {
    void fetch("/worklets/pcm-capture.js").catch(() => undefined);
  }

  get isOpen(): boolean {
    return this.ctx !== null;
  }

  async open(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === "suspended") await this.ctx.resume();
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      const name = (e as DOMException).name;
      throw new Error(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
    }
    const ctx = new AudioContext();
    await ctx.audioWorklet.addModule("/worklets/pcm-capture.js");
    const source = ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(ctx, "pcm-capture");
    const down = new Downsampler(ctx.sampleRate);
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (this.capturing) this.onFrame(down.push(e.data));
    };
    source.connect(node);
    // The worklet writes no output (silence), but connecting it to the destination keeps
    // every browser calling process() for as long as the mic is open.
    node.connect(ctx.destination);
    this.ctx = ctx;
    this.node = node;
    this.source = source;
  }

  close(): void {
    this.capturing = false;
    this.node?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = null;
    this.node = null;
    this.source = null;
    this.stream = null;
  }
}
