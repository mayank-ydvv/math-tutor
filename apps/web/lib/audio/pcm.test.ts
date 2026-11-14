import { describe, expect, it } from "vitest";
import { Downsampler, floatTo16 } from "./pcm";

describe("Downsampler", () => {
  it("produces 1/3 of the samples from 48 kHz, across chunk boundaries", () => {
    const d = new Downsampler(48_000);
    let total = 0;
    for (let i = 0; i < 100; i++) total += d.push(new Float32Array(128).fill(0.5)).length;
    expect(total).toBe(Math.floor((100 * 128) / 3));
  });

  it("averages and scales to int16", () => {
    const d = new Downsampler(48_000);
    expect([...d.push(Float32Array.from([1, 1, 1, -1, -1, -1, 0.5, 0.5, 0.5]))]).toEqual([32767, -32768, 16383]);
  });

  it("handles non-integer ratios (44.1 kHz)", () => {
    const d = new Downsampler(44_100);
    const n = d.push(new Float32Array(44_100)).length;
    expect(Math.abs(n - 16_000)).toBeLessThanOrEqual(1);
  });

  it("clamps out-of-range input", () => {
    const d = new Downsampler(16_000);
    expect([...d.push(Float32Array.from([2, -2]))]).toEqual([32767, -32768]);
  });
});

describe("floatTo16", () => {
  it("scales and clamps", () => {
    expect([...floatTo16(Float32Array.from([0, 1, -1, 0.5, 3]))]).toEqual([0, 32767, -32768, 16383, 32767]);
  });
});
