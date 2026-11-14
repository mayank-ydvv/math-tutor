/** Target format for WS /audio: 16 kHz mono, 16-bit little-endian PCM. */
export const TARGET_RATE = 16_000;

/**
 * Streaming down-sampler (e.g. 48 kHz → 16 kHz) with a box filter: each output sample is
 * the mean of the input samples it covers, which is enough anti-aliasing for speech.
 * State carries across calls, so chunk boundaries don't click. O(input samples).
 */
export class Downsampler {
  private readonly ratio: number;
  private acc = 0;
  private count = 0;
  private pos = 0; // fractional input position of the next output sample boundary

  constructor(inputRate: number, outputRate = TARGET_RATE) {
    if (inputRate < outputRate) throw new Error("upsampling is not supported");
    this.ratio = inputRate / outputRate;
    this.pos = this.ratio;
  }

  push(input: Float32Array): Int16Array<ArrayBuffer> {
    const out = new Int16Array(Math.ceil(input.length / this.ratio) + 1);
    let n = 0;
    for (let i = 0; i < input.length; i++) {
      this.acc += input[i]!;
      this.count++;
      this.pos -= 1;
      if (this.pos <= 0) {
        const v = Math.max(-1, Math.min(1, this.acc / this.count));
        out[n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        this.acc = 0;
        this.count = 0;
        this.pos += this.ratio;
      }
    }
    return out.subarray(0, n);
  }
}

/** Float samples in [-1, 1] → 16-bit PCM. O(n). */
export function floatTo16(input: Float32Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const v = Math.max(-1, Math.min(1, input[i]!));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}
