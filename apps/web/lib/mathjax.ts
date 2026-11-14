/**
 * LaTeX → standalone SVG (paths only, no font cache) via MathJax 3, loaded on first use so
 * it stays out of the main bundle. Only the base/ams/newcommand TeX packages are enabled:
 * no \href or HTML extensions, so model-written LaTeX can't inject links or markup.
 */

type Converter = (latex: string) => string;
let converter: Promise<Converter> | null = null;

async function load(): Promise<Converter> {
  const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }] = await Promise.all([
    import("mathjax-full/js/mathjax.js"),
    import("mathjax-full/js/input/tex.js"),
    import("mathjax-full/js/output/svg.js"),
    import("mathjax-full/js/adaptors/liteAdaptor.js"),
    import("mathjax-full/js/handlers/html.js"),
  ]);
  await Promise.all([
    import("mathjax-full/js/input/tex/base/BaseConfiguration.js"),
    import("mathjax-full/js/input/tex/ams/AmsConfiguration.js"),
    import("mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js"),
  ]);
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const doc = mathjax.document("", {
    InputJax: new TeX({ packages: ["base", "ams", "newcommand"] }),
    OutputJax: new SVG({ fontCache: "none" }),
  });
  return (latex) => {
    const node = doc.convert(latex, { display: false });
    // The container wraps the <svg>; return just the svg markup.
    return adaptor.innerHTML(node);
  };
}

/** O(size of the formula). Throws on LaTeX MathJax can't parse. */
export async function latexToSvg(latex: string): Promise<string> {
  converter ??= load();
  return (await converter)(latex);
}
