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
  capturing = false;

  constructor(private readonly onFrame: (pcm16: Int16Array<ArrayBuffer>) => void) {}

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
    this.ctx = ctx;
    this.node = node;
  }

  close(): void {
    this.capturing = false;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = null;
    this.node = null;
    this.stream = null;
  }
}
