// SPDX-License-Identifier: Apache-2.0
import { round } from "./scene.mjs";

const titles = {
  "svg-row-drift": "Row alignment",
  "svg-frame-overflow": "Frame overflow",
  "svg-anchor-outside": "Anchor outside frame",
  "svg-shared-anchor": "Shared text anchor",
  "undersized-ui-text": "Small label",
  "low-contrast": "Low contrast",
};

export function text(report) {
  const { frame, coverage: c, findings, gaps } = report;
  const lines = [
    "SVG preview " +
      frame.width +
      " × " +
      frame.height +
      " px | " +
      findings.length +
      " findings | " +
      gaps.length +
      " coverage gaps",
    "Type: " +
      c.typography +
      " labels | Contrast: " +
      c.contrast +
      " anchors | Rectangles: " +
      c.rectangles +
      " | Engine: " +
      c.engine,
    ...findings.map(
      (f) =>
        "L" +
        f.line +
        " " +
        f.rule +
        " (" +
        f.x +
        ", " +
        f.y +
        ") " +
        f.message,
    ),
    ...gaps.map((g) => "L" + g.line + " skipped: " + g.reason),
    "Outside scope: " + c.inapplicable.join(", ") + ".",
  ];
  return lines.join("\n");
}

function esc(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Reconstruct only the geometry we measured. Do not splice SVG input into HTML.
export function html(report, view) {
  const { frame, coverage: c, findings, gaps } = report;
  const n = round;
  const rects = view.items
    .filter((o) => o.kind === "rect")
    .map(
      (o) =>
        '<rect x="' +
        n(o.x) +
        '" y="' +
        n(o.y) +
        '" width="' +
        n(o.w) +
        '" height="' +
        n(o.h) +
        '" fill="' +
        (o.fill || "#e1e1e1") +
        '" stroke="#83929d" stroke-width=".8" vector-effect="non-scaling-stroke"/>',
    )
    .join("");
  const anchors = report.labels
    .map(
      (o) =>
        '<path d="M ' +
        o.x +
        " " +
        o.y +
        " v -" +
        o.size +
        '" stroke="' +
        (o.fg || "#596674") +
        '" vector-effect="non-scaling-stroke" stroke-width="3"/>',
    )
    .join("");
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const cards = findings
    .map(
      (f, i) =>
        '<a class="card" href="#pin-' +
        i +
        '"><b>' +
        (i + 1) +
        "</b><div><small>LINE " +
        f.line +
        " &nbsp; / &nbsp; " +
        esc(f.rule) +
        "</small>" +
        "<h3>" +
        esc(titles[f.rule]) +
        "</h3>" +
        esc(f.message) +
        "<small> x " +
        f.x +
        " &nbsp; y " +
        f.y +
        "</small></div></a>",
    )
    .join("");
  const pins = findings
    .map(
      (f, i) =>
        '<span id="pin-' +
        i +
        '" class="pin" style="left:' +
        n(clamp((100 * f.x) / frame.width, 0, 100)) +
        "%;top:" +
        n(clamp((100 * f.y) / frame.height, 0, 100)) +
        '%" title="Line ' +
        f.line +
        '">' +
        (i + 1) +
        "</span>",
    )
    .reverse()
    .join("");
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';style-src 'unsafe-inline'\">" +
    "<title>Wireframe review</title><style>" +
    "*{box-sizing:border-box}body{max-width:1160px;margin:0 auto;padding:4% 5%;background:#faf9f6;color:#143341;font:16px/1.45 system-ui}h1{letter-spacing:-.05em;font-size:clamp(2rem,4vw,3.8rem);margin:.15em 0;line-height:1.12}h3{margin:.1em 0}small,header{display:block;font:600 13px/1.6 monospace;color:#3d605c;overflow-wrap:anywhere}main{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(300px,1fr);gap:4%;margin-top:2rem}svg{display:block;width:100%;height:auto}.map{position:relative;border:1px solid #87959b;margin:16px 0;background:white}.pin,b{color:white;background:#ae3618;border:2px solid white;border-radius:100%;display:grid;place-items:center;font:bold 14px monospace;min-width:30px;height:30px}.pin{position:absolute;transform:translate(-50%,-50%);box-shadow:0 1px 4px #20374742}.pin:target{outline:5px solid #007877;z-index:1}.card{background:white;text-decoration:none;color:inherit;display:flex;gap:12px;padding:1em;border:1px solid #ced7d5;border-radius:12px;margin-bottom:12px}.card:focus,.card:hover{border-color:#007877}p,li{color:#41575d}section{min-width:0}footer{margin-top:2rem;border-top:1px solid #cdd6d4;padding-top:1rem}@media(max-width:780px){main{display:block}}" +
    "</style><header>SVG WIREFRAMES &nbsp; / &nbsp; " +
    frame.width +
    " × " +
    frame.height +
    " PX</header><h1>Wireframe review</h1>" +
    "<p>" +
    findings.length +
    " findings · " +
    gaps.length +
    " coverage gaps · " +
    c.typography +
    " type checks · " +
    c.contrast +
    " contrast samples</p>" +
    '<main><section><div class="map"><svg role="img" aria-label="Abstract map of rectangles and text anchors" viewBox="0 0 ' +
    frame.width +
    " " +
    frame.height +
    '">' +
    rects +
    anchors +
    "</svg>" +
    pins +
    "</div>" +
    "<p>Vertical strokes mark text anchors. Select a finding to locate it. Positions outside the frame are pinned to its edge. Overlapping markers share a location.</p>" +
    "<small>GEOMETRY ONLY · SOURCE TEXT OMITTED</small></section><section>" +
    (cards || "<h3>No findings among checked items</h3>") +
    "</section></main>" +
    "<footer><h3>Coverage</h3><p>" +
    esc(c.engine) +
    " · Outside scope: " +
    esc(c.inapplicable.join(", ")) +
    "</p>" +
    (gaps.length
      ? "<ul>" +
        gaps
          .map((g) => "<li>Line " + g.line + " · " + esc(g.reason) + "</li>")
          .join("") +
        "</ul>"
      : "") +
    "<p>Inspect the actual artwork before approving changes. Contrast uses the last suitable rectangle under each anchor.</p></footer></html>"
  );
}
