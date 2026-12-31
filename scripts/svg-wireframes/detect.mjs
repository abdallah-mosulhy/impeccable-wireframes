// SPDX-License-Identifier: Apache-2.0
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { basename, dirname, join, isAbsolute } from "node:path";
import { spawnSync } from "node:child_process";
import { round } from "./scene.mjs";

function engine() {
  if (process.env.IMPECCABLE_BIN) {
    const path = process.env.IMPECCABLE_BIN;
    if (!isAbsolute(path) || !statSync(path).isFile())
      throw Error("Set IMPECCABLE_BIN to an absolute native binary path.");
    return path;
  }
  const require = createRequire(import.meta.url);
  const os = process.platform === "win32" ? "windows" : process.platform;
  try {
    const pkg = require.resolve(
      "@impeccable/cli-" + os + "-" + process.arch + "/package.json",
    );
    return join(
      dirname(pkg),
      "bin",
      os === "windows" ? "impeccable.exe" : "impeccable",
    );
  } catch {
    throw Error(
      "Missing native detector. Run npm ci --ignore-scripts here or specify IMPECCABLE_BIN.",
    );
  }
}

// Only normalized numeric fields and 6-digit colors cross the file boundary.
// Generic text avoids rendering or disclosing source strings. Separate files
// prevent duplicate contrast reports from being folded onto the first label.
function projection({ size, weight, fg, bg }) {
  if (
    !Number.isFinite(size) ||
    !Number.isFinite(weight) ||
    ![fg, bg].every((v) => /^#[a-f0-9]{6}$/.test(v))
  )
    throw Error("Invalid projection.");
  const css =
    "background-color:" +
    bg +
    ";color:" +
    fg +
    ";font-size:" +
    size +
    "px;font-weight:" +
    weight;
  return (
    '<!doctype html><html lang="en"><head><title>Sample</title></head><body><p style="' +
    css +
    '">Example label</p></body></html>'
  );
}

const rules = ["low-contrast", "undersized-ui-text"];
function invoke(cases) {
  if (!cases.length) return [];
  const binary = engine();
  const dir = mkdtempSync(join(tmpdir(), "svg-lint-"));
  try {
    mkdirSync(join(dir, "samples"));
    const inputs = [
      ...cases,
      { size: 9, weight: 400, fg: "#cccccc", bg: "#ffffff" },
    ];
    const files = new Map();
    inputs.forEach((value, i) => {
      const name = "label-" + i + ".html";
      writeFileSync(join(dir, "samples", name), projection(value), {
        flag: "wx",
      });
      files.set(name, i);
    });
    const proc = spawnSync(
      binary,
      ["detect", "samples", "--json", "--no-config"],
      {
        cwd: dir,
        encoding: "utf8",
        windowsHide: true,
        timeout: 30000,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          CI: "1",
          NO_COLOR: "1",
          DO_NOT_TRACK: "1",
          IMPECCABLE_NO_UPDATE_CHECK: "1",
        },
      },
    );
    if (proc.error || proc.status !== 2)
      throw Error(
        "Impeccable did not complete the calibration scan. Check the installed engine.",
      );
    let entries;
    try {
      entries = JSON.parse(proc.stdout);
    } catch {
      throw Error("Detector did not return JSON.");
    }
    if (!Array.isArray(entries)) throw Error("Unexpected detector output.");
    const results = inputs.map(() => new Set());
    for (const finding of entries) {
      if (!rules.includes(finding.antipattern)) continue;
      const i = files.get(basename(finding.file));
      if (i === undefined) throw Error("Unexpected source in detector output.");
      results[i].add(finding.antipattern);
    }
    if (results.pop().size !== 2)
      throw Error("Calibration failed. Expected both type and contrast rules.");
    return results;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const point = (item) => ({ x: round(item.x), y: round(item.y) });
function sample(item, backdrops) {
  if (!item.fill) return null;
  const x = item.x,
    baseline = item.y,
    top = baseline - item.size * 0.7;
  for (let i = backdrops.length - 1; i >= 0; i--) {
    const b = backdrops[i];
    if (b.kind === "unknown") return null;
    if (x < b.x || x > b.x + b.w || baseline < b.y || top > b.y + b.h) continue;
    if (
      !b.fill ||
      x <= b.x ||
      x >= b.x + b.w ||
      top <= b.y ||
      baseline >= b.y + b.h
    )
      return null;
    return b;
  }
  return null;
}

function drift(rects, add) {
  // Look for repeated equal-sized, vertically separated rows with one offset.
  const groups = new Map();
  for (const r of rects) {
    if (r.w < 20 || r.h < 4) continue;
    const key = [round(r.w), round(r.h)].join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  for (const rows of groups.values()) {
    if (rows.length < 3) continue;
    rows.sort((a, b) => a.y - b.y);
    if (
      rows.some(
        (row, i) => i > 0 && rows[i - 1].y + rows[i - 1].h > row.y + 1e-6,
      )
    )
      continue;
    const xs = rows.map((row) => round(row.x));
    const counts = new Map();
    for (const x of xs) counts.set(x, (counts.get(x) || 0) + 1);
    if (counts.size !== 2) continue;
    const common = xs.find((x) => counts.get(x) === rows.length - 1);
    if (common === undefined) continue;
    const r = rows[xs.findIndex((x) => x !== common)];
    const delta = round(r.x - common);
    if (Math.abs(delta) >= 0.5 && Math.abs(delta) <= 3)
      add(
        r,
        "svg-row-drift",
        "Left edge is " +
          delta +
          " px from " +
          (rows.length - 1) +
          " peers at x=" +
          common +
          ".",
        {
          delta,
          referenceX: common,
          peerLines: rows.filter((o) => o !== r).map((o) => o.line),
        },
      );
  }
}

export function detect(view) {
  const gaps = [...view.gaps],
    findings = [],
    labels = [],
    rects = [],
    backdrops = [],
    styles = new Map(),
    positions = new Map();
  const add = (item, rule, message, extra = {}) =>
    findings.push({ rule, line: item.line, ...point(item), message, ...extra });
  for (const item of view.items) {
    if (item.kind === "unknown") {
      backdrops.length = 0;
      continue;
    }
    const { x, y, line } = item;
    if (item.kind === "rect") {
      const { w, h } = item;
      if (
        x < -1e-6 ||
        y < -1e-6 ||
        x + w > view.width + 1e-5 ||
        y + h > view.height + 1e-5
      ) {
        const overflow = {
          left: round(Math.max(0, -x)),
          top: round(Math.max(0, -y)),
          right: round(Math.max(0, x + w - view.width)),
          bottom: round(Math.max(0, y + h - view.height)),
        };
        add(
          item,
          "svg-frame-overflow",
          "Rectangle extends past the preview frame.",
          { overflow },
        );
      }
      rects.push(item);
      backdrops.push(item);
      continue;
    }
    const sampleRect = sample(item, backdrops);
    const { size, weight, fill: fg } = item;
    const bg = sampleRect?.fill ?? null;
    const label = {
      line,
      ...point(item),
      size,
      weight,
      fg,
      bg,
      backgroundLine: sampleRect?.line ?? null,
    };
    labels.push(label);
    if (!bg)
      gaps.push({
        line,
        reason: "No unambiguous solid color pair at this text anchor",
      });
    if (x < 0 || x > view.width || y < 0 || y > view.height)
      add(
        item,
        "svg-anchor-outside",
        "Text anchor lies outside the preview frame.",
      );
    const pos = [round(x), round(y), item.anchor].join(",");
    if (positions.has(pos))
      add(
        item,
        "svg-shared-anchor",
        "Another label uses the same anchor and baseline.",
        { otherLine: positions.get(pos) },
      );
    else positions.set(pos, line);
    const style = {
      size,
      weight,
      fg: bg ? fg : "#000000",
      bg: bg ?? "#ffffff",
    };
    const key = JSON.stringify(style);
    if (!styles.has(key)) styles.set(key, { style, labels: [] });
    styles.get(key).labels.push(label);
  }
  drift(rects, add);
  const groups = [...styles.values()];
  const results = invoke(groups.map((group) => group.style));
  groups.forEach((group, i) => {
    for (const label of group.labels) {
      if (results[i].has("undersized-ui-text"))
        add(
          label,
          "undersized-ui-text",
          "Functional text projects to " + label.size + " px.",
          { size: label.size },
        );
      if (label.bg && results[i].has("low-contrast"))
        add(
          label,
          "low-contrast",
          label.fg +
            " on " +
            label.bg +
            " at the label anchor (rectangle line " +
            label.backgroundLine +
            ").",
          { fg: label.fg, bg: label.bg, backgroundLine: label.backgroundLine },
        );
    }
  });
  return {
    frame: { width: view.width, height: view.height },
    coverage: {
      rectangles: rects.length,
      typography: labels.length,
      contrast: labels.filter((l) => l.bg).length,
      projections: groups.length,
      engine: groups.length ? "impeccable detect" : "not run",
      inapplicable: [
        "HTML semantics",
        "runtime interaction",
        "glyph bounds",
        "final compositing",
      ],
    },
    findings: findings.sort((a, b) => a.line - b.line),
    gaps: gaps.sort((a, b) => a.line - b.line),
    labels,
  };
}
