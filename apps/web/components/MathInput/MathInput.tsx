"use client";

import { useEffect, useRef, useState } from "react";
import { DefaultColorStyle } from "tldraw";
import { addTypedLine, currentPage } from "@/components/Canvas/notebook";
import { editorStore } from "@/components/Canvas/sessionState";
import { penColorHex } from "@/lib/handwriting";
import { latexToSvg } from "@/lib/mathjax";
import { useStore } from "@/lib/store";
import { TYPED_LINE_H, standaloneSvg, svgAspect, svgDataUrl } from "@/lib/typedMath";

type MathField = HTMLElement & { value: string };

/**
 * Laptops without a pen: type math with MathLive's equation keyboard. Enter puts the line
 * on the page as the student's own work, where pen-pause checking picks it up.
 */
export function MathInput() {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathField | null>(null);
  const editor = useStore(editorStore);
  const [empty, setEmpty] = useState(true);

  const submit = async () => {
    const mf = field.current;
    const latex = mf?.value.trim();
    if (!mf || !latex || !editor) return;
    const page = currentPage(editor);
    if (!page) return;
    const svg = await latexToSvg(latex);
    const h = TYPED_LINE_H;
    const w = h * svgAspect(svg);
    const color = penColorHex(editor.getStyleForNextShape(DefaultColorStyle));
    addTypedLine(editor, page, svgDataUrl(standaloneSvg(svg, w, h, color)), w, h, latex);
    mf.value = "";
    setEmpty(true);
  };
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });

  useEffect(() => {
    let live = true;
    let mf: MathField | null = null;
    void import("mathlive").then(({ MathfieldElement }) => {
      if (!live || !host.current) return;
      MathfieldElement.fontsDirectory = "/mathlive/fonts";
      MathfieldElement.soundsDirectory = null;
      mf = new MathfieldElement() as unknown as MathField;
      mf.setAttribute("aria-label", "Type math");
      mf.className = "math-field";
      mf.addEventListener("input", () => setEmpty(!mf?.value.trim()));
      mf.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void submitRef.current();
        }
      });
      host.current.replaceChildren(mf);
      field.current = mf;
    });
    return () => {
      live = false;
      mf?.remove();
      field.current = null;
    };
  }, []);

  return (
    <div className="math-input">
      <div ref={host} className="math-host" />
      <button type="button" onClick={() => void submit()} disabled={empty || !editor}>
        Add line
      </button>
    </div>
  );
}
