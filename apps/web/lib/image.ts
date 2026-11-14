/** Every image we upload or send to a model is WebP with this long edge at most (spec §10). */
export const MAX_EDGE = 1600;
export const WEBP_QUALITY = 0.85;

export interface Size {
  w: number;
  h: number;
}

/** Scale (w, h) down so the long edge is ≤ max, keeping aspect. Never upscales. O(1). */
export function fitWithin({ w, h }: Size, max = MAX_EDGE): Size {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

export interface EncodedImage {
  blob: Blob;
  w: number;
  h: number;
}

/** Draw a source into a canvas at ≤ MAX_EDGE and encode as WebP. O(output pixels). */
export async function encodeWebp(
  source: CanvasImageSource,
  size: Size,
  max = MAX_EDGE,
): Promise<EncodedImage> {
  const { w, h } = fitWithin(size, max);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  ctx.fillStyle = "#ffffff"; // photos and PDFs with transparency get a paper-white base
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", WEBP_QUALITY),
  );
  if (!blob) throw new Error("WebP encoding failed");
  return { blob, w, h };
}

/** Decode a photo (respecting EXIF rotation) and re-encode it as compressed WebP. */
export async function compressImageFile(file: Blob, max = MAX_EDGE): Promise<EncodedImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    return await encodeWebp(bitmap, { w: bitmap.width, h: bitmap.height }, max);
  } finally {
    bitmap.close();
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}
