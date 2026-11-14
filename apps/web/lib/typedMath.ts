/** Helpers for typed math placed on the page as an SVG image (pure, testable). */

/** World units for one typed line: about one ruled line of the notebook. */
export const TYPED_LINE_H = 40;

/** Aspect of a MathJax SVG from its viewBox (width / height). O(1) on the header. */
export function svgAspect(svg: string): number {
  const m = /viewBox="([-\d.]+)\s+([-\d.]+)\s+([\d.]+)\s+([\d.]+)"/.exec(svg);
  if (!m) return 4;
  const w = Number(m[3]);
  const h = Number(m[4]);
  return w > 0 && h > 0 ? w / h : 4;
}

/** Make the SVG standalone (for an <img>/data URL), sized in px and drawn in `color`. */
export function standaloneSvg(svg: string, w: number, h: number, color: string): string {
  let s = svg.replace(/currentColor/g, color);
  s = s.replace(/\s(width|height)="[^"]*"/g, "").replace(/\sstyle="[^"]*"/, "");
  s = s.replace("<svg", `<svg width="${w.toFixed(1)}" height="${h.toFixed(1)}"`);
  if (!s.includes('xmlns="http://www.w3.org/2000/svg"')) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}
