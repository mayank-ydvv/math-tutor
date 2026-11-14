// Copy runtime assets from node_modules into public/ (not committed): the VAD model and
// wasm runtime into public/vad/, MathLive's fonts into public/mathlive/fonts/.
// Runs before `dev` and `build`. Only the files the browser fetches are copied.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "vad");
mkdirSync(out, { recursive: true });

const vadDist = dirname(require.resolve("@ricky0123/vad-web"));
const vadRequire = createRequire(join(vadDist, "index.js"));
const ortDist = dirname(vadRequire.resolve("onnxruntime-web/wasm"));

const files = [
  [vadDist, "vad.worklet.bundle.min.js"],
  [vadDist, "silero_vad_v5.onnx"],
  [ortDist, "ort-wasm-simd-threaded.wasm"],
  [ortDist, "ort-wasm-simd-threaded.mjs"],
];

for (const [dir, name] of files) {
  const src = join(dir, name);
  const dst = join(out, name);
  if (existsSync(dst) && statSync(dst).size === statSync(src).size) continue;
  copyFileSync(src, dst);
  console.log(`vad asset: ${name}`);
}

const mlFonts = join(dirname(require.resolve("mathlive")), "fonts");
const mlOut = join(root, "public", "mathlive", "fonts");
mkdirSync(mlOut, { recursive: true });
for (const name of readdirSync(mlFonts)) {
  const src = join(mlFonts, name);
  const dst = join(mlOut, name);
  if (existsSync(dst) && statSync(dst).size === statSync(src).size) continue;
  copyFileSync(src, dst);
}
