// Copies mic input (first channel) to the main thread in ~100 ms batches.
// Runs on the audio thread; kept tiny so it never glitches.
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    // Fixed size: after a batch's buffer is transferred, its .length reads 0, so the
    // next batch must not be sized from the old one.
    this.size = Math.round(sampleRate / 10);
    this.batch = new Float32Array(this.size);
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.batch[this.n++] = ch[i];
      if (this.n === this.size) {
        this.port.postMessage(this.batch, [this.batch.buffer]);
        this.batch = new Float32Array(this.size);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("pcm-capture", PcmCapture);
