// SPDX-License-Identifier: Apache-2.0
// Read a small, explicit SVG subset. No source markup enters the detector.
import { SaxesParser } from "saxes";

const svgNS = "http://www.w3.org/2000/svg";
export const maxBytes = 2 * 1024 * 1024;
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/;
const supported = new Set(
  "display visibility transform opacity font-size font-weight fill fill-opacity stroke stroke-width x y width height rx ry text-anchor".split(
    " ",
  ),
);
const effects = [
  "mask",
  "filter",
  "clip-path",
  "font",
  "transform-origin",
  "mix-blend-mode",
];
const fail = (message) => {
  throw Error(message);
};
const valid = (n) => Number.isFinite(n) && Math.abs(n) <= 1e7;
const scalar = (x) => (number.test(x) && valid(Number(x)) ? Number(x) : NaN);
const px = (x) => scalar(String(x).trim().replace(/px$/, ""));
const list = (x) =>
  x
    .trim()
    .split(/\s*,\s*|\s+/)
    .map(scalar);
export const round = (n) => Math.round(n * 1e5) / 1e5;

function color(value) {
  const s = value.trim().toLowerCase();
  if (s === "black") return "#000000";
  if (s === "white") return "#ffffff";
  if (/^#[a-f0-9]{6}$/.test(s)) return s;
  if (/^#[a-f0-9]{3}$/.test(s))
    return "#" + [...s.slice(1)].map((c) => c + c).join("");
  return null;
}

function viewport(attrs, width) {
  const box = attrs.viewBox
    ? list(attrs.viewBox)
    : [0, 0, px(attrs.width), px(attrs.height)];
  const [x, y, w, h] = box;
  if (box.length !== 4 || !box.every(valid) || w <= 0 || h <= 0)
    fail("Provide a positive viewBox or a numeric width and height.");
  const size =
    width ??
    (attrs.width === undefined || /%$/.test(attrs.width) ? w : px(attrs.width));
  if (
    !(size >= 1 && size <= 32768) ||
    !valid((size * h) / w) ||
    (size * h) / w < 1
  )
    fail("Invalid preview size. Use --width between 1 and 32768.");
  const s = size / w;
  if (!valid(s) || !valid(x * s) || !valid(y * s))
    fail("Preview scale is too large.");
  return {
    width: size,
    height: round(h * s),
    base: { s, dx: -x * s, dy: -y * s },
  };
}

// Compose transforms in SVG order. Uniform positive scales preserve font size.
function transform(parent, value = "") {
  let { s, dx, dy } = parent;
  let count = 0;
  const part = /\s*(translate|scale)\s*\(([^()]*)\)\s*/y;
  let offset = 0;
  while (offset < value.length) {
    part.lastIndex = offset;
    const match = part.exec(value);
    if (!match || ++count > 24) return null;
    offset = part.lastIndex;
    const args = list(match[2]);
    if (!args.every(valid) || args.length > 2) return null;
    const [a, b] = args;
    if (match[1] === "translate") {
      dx += a * s;
      dy += (b ?? 0) * s;
    } else if (a > 0 && (b === undefined || b === a)) s *= a;
    else return null;
    if (value[offset] === "," && offset < value.length - 1) offset++;
  }
  return [dx, dy, s].every(valid) && s > 0 ? { s, dx, dy } : null;
}

function style(attrs) {
  if (effects.some((key) => key in attrs)) return false;
  for (const item of (attrs.style || "").split(";")) {
    if (!item.trim()) continue;
    const [key, value, ...extra] = item.split(":").map((s) => s.trim());
    if (
      !supported.has(key) ||
      !value ||
      extra.length ||
      /!|var\(|\/\*/.test(value) ||
      key === "transform"
    )
      return false;
    attrs[key] = value;
  }
  return true;
}

function properties(parent, a, t) {
  const inherited = (key) =>
    a[key] === undefined || a[key] === "inherit" ? parent[key] : a[key];
  const props = {
    t,
    fill: inherited("fill"),
    stroke: inherited("stroke"),
    "fill-opacity": inherited("fill-opacity"),
    "font-size": inherited("font-size"),
    "font-weight": inherited("font-weight"),
    "text-anchor": inherited("text-anchor"),
    opaque: parent.opaque && scalar(a.opacity ?? "1") === 1,
  };
  props.solid =
    props.opaque &&
    scalar(props["fill-opacity"]) === 1 &&
    props.stroke === "none"
      ? color(props.fill)
      : null;
  return props;
}

export function scene(source, width) {
  if (typeof source !== "string" || Buffer.byteLength(source) > maxBytes)
    fail("Expected an SVG up to 2 MiB.");
  const xml = source.replace(/\r\n?/g, "\n");
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  const gaps = [];
  const items = [];
  const skip = (line, reason) => gaps.push({ line, reason });
  const unknown = (line, reason) => {
    skip(line, reason);
    items.push({ kind: "unknown", line });
  };
  let view,
    open,
    line = 1,
    index = 0,
    count = 0,
    labels = 0;
  const base = {
    opaque: true,
    fill: "black",
    stroke: "none",
    "fill-opacity": "1",
    "font-size": "16",
    "font-weight": "400",
    "text-anchor": "start",
  };
  parser.on("doctype", () => fail("DTD declarations are unsupported."));
  parser.on("processinginstruction", () =>
    fail("Processing instructions are unsupported."),
  );
  parser.on("error", () => fail("Invalid XML near line " + parser.line + "."));
  parser.on("opentagstart", () => {
    open = xml.lastIndexOf("<", parser.position - 1);
    for (; index < open; index++) if (xml[index] === "\n") line++;
  });
  parser.on("opentag", (tag) => {
    if (++count > 5000 || stack.length >= 64)
      fail("Limit exceeded (5000 elements or 64 levels).");
    const name = tag.local;
    if (tag.uri === svgNS || !tag.uri) {
      if (
        [
          "style",
          "script",
          "animate",
          "set",
          "animateTransform",
          "animateMotion",
          "discard",
        ].includes(name)
      )
        fail(
          "Stylesheets, scripts and animation are unsupported (line " +
            line +
            ").",
        );
    }
    const parent = stack.at(-1);
    const frame = { line, name, skip: true };
    stack.push(frame);
    if (parent?.skip) return;
    if (parent?.name === "text") {
      parent.complex = true;
      return;
    }
    const a = Object.create(null);
    for (const v of Object.values(tag.attributes))
      if (!v.uri) a[v.local] = v.value.trim();
    if (!parent) {
      if (name !== "svg" || (tag.uri && tag.uri !== svgNS))
        fail("Expected a standalone SVG root.");
      view = viewport(a, width);
    }
    if (tag.uri && tag.uri !== svgNS) return unknown(line, "Foreign element");
    if (
      [
        "defs",
        "metadata",
        "title",
        "desc",
        "symbol",
        "clipPath",
        "mask",
        "pattern",
        "marker",
        "linearGradient",
        "radialGradient",
      ].includes(name)
    )
      return;
    if (name === "rect" || name === "text") {
      if (a.style && /(?:^|;)\s*(?:x|y|width|height|rx|ry)\s*:/.test(a.style))
        return unknown(line, "CSS geometry is unsupported");
    }
    if (!style(a))
      return unknown(
        line,
        "Unsupported style or effect on " +
          (name === "rect" || name === "text" ? name : "element"),
      );
    if (a.display === "none" || scalar(a.opacity) === 0) return;
    if (a.visibility && a.visibility !== "visible")
      return unknown(line, "Visibility override");
    const t = transform(parent?.props.t ?? view.base, a.transform);
    if (!t) return unknown(line, "Unsupported transform");
    const p = properties(parent?.props ?? base, a, t);
    frame.props = p;
    if (!parent || name === "g" || name === "a") {
      frame.skip = false;
      return;
    }
    if (name !== "text" && name !== "rect")
      return unknown(line, "Unmodelled element");
    const x = px(a.x ?? 0) * t.s + t.dx,
      y = px(a.y ?? 0) * t.s + t.dy;
    if (!valid(x) || !valid(y)) return unknown(line, "Unsupported coordinates");
    if (name === "rect") {
      const w = px(a.width) * t.s,
        h = px(a.height) * t.s;
      if (!valid(w) || !valid(h) || w < 0 || h < 0)
        return unknown(line, "Unsupported rectangle size");
      if (!w || !h || (p.fill === "none" && p.stroke === "none")) return;
      const fill = px(a.rx ?? 0) === 0 && px(a.ry ?? 0) === 0 ? p.solid : null;
      if (!fill) skip(line, "Rectangle bounds only, paint is uncertain");
      items.push({ kind: "rect", line, x, y, w, h, fill });
      return;
    }
    if (++labels > 300) fail("Limit exceeded (300 text elements).");
    frame.skip = false;
    frame.position = { x, y };
    frame.complex = [
      "rotate",
      "textLength",
      "dx",
      "dy",
      "writing-mode",
      "direction",
      "baseline-shift",
      "dominant-baseline",
      "alignment-baseline",
    ].some((k) => k in a);
  });
  function onText(value) {
    const f = stack.at(-1);
    if (f?.name === "text" && !f.skip && value.trim()) f.content = true;
  }
  parser.on("text", onText);
  parser.on("cdata", onText);
  parser.on("closetag", () => {
    const f = stack.pop();
    if (f.skip || f.name !== "text") return;
    if (f.complex) return unknown(f.line, "Nested or repositioned text");
    const p = f.props;
    if (
      !f.content ||
      (p.fill === "none" && p.stroke === "none") ||
      (p.stroke === "none" && scalar(p["fill-opacity"]) === 0)
    )
      return;
    const size = px(p["font-size"]) * p.t.s;
    const weight =
      { normal: 400, bold: 700 }[p["font-weight"]] ?? scalar(p["font-weight"]);
    if (!(size >= 0.01 && size <= 10000) || !(weight >= 1 && weight <= 1000))
      return unknown(f.line, "Unsupported type size or weight");
    const anchor = p["text-anchor"];
    if (!["start", "middle", "end"].includes(anchor))
      return unknown(f.line, "Unsupported text anchor");
    items.push({
      kind: "text",
      line: f.line,
      ...f.position,
      size: round(size),
      weight,
      anchor,
      fill: p.solid,
    });
  });
  parser.write(xml).close();
  if (!view) fail("Missing SVG root.");
  if (!gaps.length && !items.length)
    skip(1, "No visible rectangles or labels to inspect");
  return { width: view.width, height: view.height, items, gaps };
}
