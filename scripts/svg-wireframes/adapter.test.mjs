// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scene, maxBytes } from "./scene.mjs";
import { detect } from "./detect.mjs";
import { html, text } from "./report.mjs";

const file = fileURLToPath(new URL("example.svg", import.meta.url));
const cli = fileURLToPath(new URL("inspect.mjs", import.meta.url));
const fixture = readFileSync(file, "utf8");
const svg = (body) => '<svg viewBox="0 0 200 200">' + body + "</svg>";
const paper = '<rect width="200" height="200" fill="white"/>';
const label = '<text x="20" y="30" font-size="9" fill="#ccc">Sample</text>';
const run = (body) => detect(scene(svg(body)));
const ids = (r) => r.findings.map((f) => f.rule);
const cmd = (...args) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
const expected = ["svg-row-drift", "low-contrast", "undersized-ui-text"];

test("full demo includes geometry and two native rule IDs on the original lines", () => {
  const r = detect(scene(fixture));
  assert.deepEqual(ids(r), expected);
  assert.deepEqual(
    r.findings.map((f) => f.line),
    [8, 13, 18],
  );
  assert.deepEqual(r.findings[0].peerLines, [7, 9]);
  assert.equal(r.findings[1].backgroundLine, 8);
  assert.equal(r.coverage.typography, 7);
  assert.equal(r.coverage.contrast, 7);
  assert.deepEqual(r.gaps, []);
});
test("fixing all three demo defects yields a clean review", () => {
  const fixed = fixture
    .replace('x="2"', 'x="0"')
    .replace("#a8b4bf", "#153445")
    .replace('size="9"', 'size="15"');
  const r = detect(scene(fixed));
  assert.deepEqual([r.gaps, r.findings], [[], []]);
});
test("preview CSS width affects transformed size and drift tolerance", () => {
  const r = detect(scene(fixture, 720));
  assert.deepEqual(ids(r), ["low-contrast"]);
  assert.equal(r.labels.at(-2).size, 18);
  assert.equal(r.frame.height, 432);
});
test("nested uniform transforms and nonzero viewBox have correct order", () => {
  const s = scene(
    '<svg width="400" viewBox="-10 10 200 200"><g transform="translate(5,15) scale(2)"><g transform="translate(1 1)">' +
      label +
      "</g></g></svg>",
  );
  const t = s.items[0];
  assert.deepEqual([t.x, t.y, t.size], [114, 134, 36]);
});
test("source line counts opening tag with multiline attrs, CRLF and Unicode", () => {
  const r = run(
    "<title>تصميم 🍀</title>\r\n" +
      paper +
      "\r\n" +
      label.replace("<text ", "<text\r\n "),
  );
  assert.deepEqual(
    r.findings.map((f) => f.line),
    [3, 3],
  );
});
test("same projection fans out to all locations", () => {
  const r = run(paper + label + "\n" + label.replace('y="30"', 'y="50"'));
  assert.equal(r.coverage.projections, 1);
  assert.deepEqual(
    r.findings.map((f) => f.line),
    [1, 1, 2, 2],
  );
});
test("inline styles override presentation attributes, group style is inherited", () => {
  const r = run(
    paper +
      '<g font-size="9" fill="#ccc"><text x="20" y="30" style="fill:black; font-size:14px">A</text><text x="20" y="60">B</text></g>',
  );
  assert.deepEqual(ids(r), ["undersized-ui-text", "low-contrast"]);
  assert.equal(r.findings[0].y, 60);
});
test("topmost solid rectangle wins before label, later rect has no effect", () => {
  const r = run(
    paper + '<rect width="30" height="40" fill="black"/>' + label + paper,
  );
  assert.deepEqual(ids(r), ["undersized-ui-text"]);
  assert.equal(r.labels[0].bg, "#000000");
});
test("no implicit white canvas, no evidence inferred from unknown paint", () => {
  const r = run(label + '<path d="M0 0"/>' + label.replace('y="30"', 'y="60"'));
  assert.equal(r.coverage.contrast, 0);
  assert.deepEqual(ids(r), ["undersized-ui-text", "undersized-ui-text"]);
});
test("gradient, rounded, translucent and cropped backdrops block older colors", () => {
  for (const attrs of [
    'fill="url(#paper)"',
    'rx="4"',
    'opacity="0.6"',
    'transform="translate(0,26)"',
    'stroke="#000"',
  ]) {
    const r = run(
      paper + '<rect width="100" height="100" ' + attrs + " />" + label,
    );
    assert.equal(r.coverage.contrast, 0);
    assert.equal(r.coverage.typography, 1);
    assert.ok(r.gaps.length);
  }
});
test("unsupported structures appear as gaps and never as confident contrast", () => {
  const r = run(
    '<g transform="rotate(5)">' +
      label +
      '</g><text><tspan>A</tspan></text><use href="#a"/><text x="2 3">B</text>',
  );
  assert.equal(r.coverage.typography, 0);
  assert.equal(r.gaps.length, 4);
  assert.equal(r.coverage.engine, "not run");
});
test("empty, hidden and definition content does not look like a checked drawing", () => {
  for (const body of [
    "",
    "<defs>" + label + "</defs>",
    '<g display="none">' + label + "</g>",
    '<text fill="none">X</text>',
    '<rect width="0" height="2"/>',
  ]) {
    const r = run(body);
    assert.equal(r.gaps.length, 1);
    assert.equal(r.coverage.typography, 0);
    assert.deepEqual(ids(r), []);
  }
});
test("shared anchors are separated by anchor mode", () => {
  const a = label
    .replace('font-size="9"', 'font-size="14"')
    .replace("#ccc", "#222");
  const r = run(
    paper + a + "\n" + a + a.replace("<text ", '<text text-anchor="end" '),
  );
  assert.deepEqual(ids(r), ["svg-shared-anchor"]);
  assert.equal(r.findings[0].otherLine, 1);
});
test("frame overflow reports distances and anchor checks do not infer glyph bounds", () => {
  const r = run(
    '<rect x="-2" y="-5" width="204" height="208"/><text x="201" y="80">A</text>',
  );
  assert.deepEqual(ids(r).slice(0, 2), [
    "svg-frame-overflow",
    "svg-anchor-outside",
  ]);
  assert.deepEqual(r.findings[0].overflow, {
    left: 2,
    right: 2,
    top: 5,
    bottom: 3,
  });
});
test("row drift needs consensus, equal sizes and non-overlap", () => {
  const rows = (xs, w = 40, step = 20) =>
    xs
      .map(
        (x, i) =>
          '<rect width="' +
          w +
          '" height="10" y="' +
          step * i +
          '" x="' +
          x +
          '"/>',
      )
      .join("");
  for (const body of [
    rows([1, 2]),
    rows([1, 1, 1]),
    rows([1, 3, 1, 3]),
    rows([0, 0, 5]),
    rows([0, 2, 0], 10),
    rows([0, 1, 0], 40, 5),
  ])
    assert.deepEqual(ids(run(body)), []);
  for (const delta of [-3, -1, 0.5, 2]) {
    const r = run(rows([5, 5 + delta, 5]));
    assert.equal(r.findings[0].delta, delta);
  }
});
test("reject malformed XML, external instructions, scripting and stylesheets", () => {
  for (const input of [
    "<html/>",
    "<svg/>",
    svg("<g>"),
    "<!DOCTYPE svg>" + svg(""),
    '<?xml-stylesheet href="x"?>' + svg(""),
    svg("<style/>"),
    svg("<script/>"),
    svg("<animate/>"),
    svg('<g a="2" a="3"/>'),
  ])
    assert.throws(() => scene(input));
});
test("finite preview and workload limits", () => {
  for (const width of [0, -1, 50000, Infinity, NaN])
    assert.throws(() => scene(svg(""), width));
  for (const body of [
    " ".repeat(maxBytes),
    "<g>".repeat(64) + "</g>".repeat(64),
    "<g/>".repeat(5000),
    label.repeat(301),
  ])
    assert.throws(() => scene(svg(body)));
});
test("source labels, event attributes, and raw markup never appear in reports", () => {
  const view = scene(
    svg(
      paper +
        label
          .replace("Sample", "PRIVATE &lt;img&gt;")
          .replace("<text ", '<text onclick="PRIVATE" '),
    ),
  );
  const report = detect(view);
  for (const out of [
    text(report),
    JSON.stringify(report),
    html(report, view),
  ]) {
    assert.doesNotMatch(out, /PRIVATE|onclick|<img|<script/i);
    assert.match(out, /low-contrast/);
  }
});
test("CLI exits, JSON and HTML are usable from outside the adapter", () => {
  const res = cmd(file, "--json", "--ci");
  assert.equal(res.status, 2);
  assert.deepEqual(ids(JSON.parse(res.stdout)), expected);
  assert.equal(cmd(file).status, 0);
  assert.match(cmd("--html", file).stdout, /^<!doctype html>/);
  for (const args of [
    [file, "--ci", "--strict"],
    [file, "--json", "--html"],
    [file, "--width", "0"],
    [file, "--unknown"],
    [],
  ])
    assert.equal(cmd(...args).status, 1);
});
test("strict mode prioritizes incomplete coverage and never writes the input", () => {
  const dir = mkdtempSync(join(tmpdir(), "svg-test-"));
  try {
    const path = join(dir, "sample.svg");
    writeFileSync(path, svg(label));
    assert.equal(cmd("--strict", path).status, 1);
    assert.equal(cmd("--ci", path).status, 2);
    assert.equal(readFileSync(path, "utf8"), svg(label));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("missing explicit engine does not silently skip the type checks", () => {
  const result = spawnSync(process.execPath, [cli, file], {
    env: { ...process.env, IMPECCABLE_BIN: "relative/path" },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /IMPECCABLE_BIN/);
  assert.equal(result.stdout, "");
});
