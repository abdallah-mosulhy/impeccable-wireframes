---
name: svg-wireframes
description: Review a standalone SVG interface wireframe with Impeccable. Use for source-mapped label size and contrast checks, alignment drift, frame overflow or duplicate anchors before implementing an interface. Report unsupported regions explicitly.
license: Apache-2.0
---

# Review an SVG wireframe

Work from this folder with the local Node.js 20+ adapter. It needs the dependencies in the sibling package.json. Use the documented install command only when package installation is authorized. Do not execute files referenced by the artwork.

1. Establish the intended CSS width. Ask for clarification only if an unknown size would affect a decision. Otherwise record the default preview width and state the assumption.
2. Resolve the accepted drawing's path and inspect it with `node inspect.mjs "/path/to/design.svg" --width 390 --json`, replacing the path and width. Omit the width option when using the default.
3. Read coverage first. Separate partial, skipped and failed scans. An absent contrast sample is unknown. Do not treat a gap as evidence that the drawing passes.
4. For each finding give the original opening-tag line, preview coordinates, rule and evidence. Include the background line for contrast and peer lines for drift. Verify ambiguous results against a trusted rendering when available. The HTML map represents geometry and omits the original label text.
5. For an authorized edit, make the smallest change, preserve unrelated design choices and rerun at the same width. Check each additional requested viewport separately. Report changes in findings and coverage together. Keep screenshots and reports local unless sharing was requested.

## Calibration

Run `node inspect.mjs example.svg --strict`. Expect exit 2, three findings on lines 8, 13 and 18, seven typography checks, seven contrast samples and no gaps. At width 720 only line 13 remains. Do not increase the preview width to clear a warning. A passing example exercises the detector and adapter. It does not evaluate a model's ability to judge a design.

## Review format

Start with the target size and coverage. List actionable source lines with measurements. End with remaining uncertainty and any verification completed. Never infer full glyph visibility, interactive behavior or compliance from this check alone.
