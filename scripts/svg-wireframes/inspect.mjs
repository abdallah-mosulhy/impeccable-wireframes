#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { scene, maxBytes } from "./scene.mjs";
import { detect } from "./detect.mjs";
import { text, html } from "./report.mjs";

const help = [
  "node inspect.mjs file.svg [--width 360] [--json | --html] [--ci | --strict]",
  "Use one local UTF-8 SVG. Preview width is in CSS pixels. Aspect ratio stays fixed.",
  "Reports go to stdout. Redirect --html to a new HTML file.",
  "Exit 0 on success. --ci returns 2 for findings. --strict also returns 1 for coverage gaps.",
  "Invalid input and engine failures always return 1.",
].join("\n");

function read(path) {
  const fd = openSync(path, "r");
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > maxBytes)
      throw Error("Use a regular file up to 2 MiB.");
    const bytes = Buffer.alloc(info.size);
    let pos = 0;
    while (pos < bytes.length) {
      const n = readSync(fd, bytes, pos, bytes.length - pos, pos);
      if (!n) throw Error("File changed during inspection.");
      pos += n;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } finally {
    closeSync(fd);
  }
}

function main(args) {
  if (args.length === 1 && args[0] === "--help") return console.log(help);
  let path, width, mode, policy;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--width" && width === undefined && /^\d+$/.test(args[i + 1]))
      width = Number(args[++i]);
    else if (["--html", "--json"].includes(arg) && !mode) mode = arg;
    else if (["--ci", "--strict"].includes(arg) && !policy) policy = arg;
    else if (!arg.startsWith("-") && !path && /\.svg$/i.test(arg)) path = arg;
    else throw Error(help);
  }
  if (!path) throw Error(help);
  const view = scene(read(path), width);
  const report = detect(view);
  console.log(
    mode === "--json"
      ? JSON.stringify(report, null, 2)
      : mode === "--html"
        ? html(report, view)
        : text(report),
  );
  if (policy === "--strict" && report.gaps.length) process.exitCode = 1;
  else if (policy && report.findings.length) process.exitCode = 2;
}
try {
  main(process.argv.slice(2));
} catch (error) {
  console.error("svg-wireframes: " + (error.code || error.message));
  process.exitCode = 1;
}
