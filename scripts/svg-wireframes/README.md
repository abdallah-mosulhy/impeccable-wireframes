# SVG wireframes for Impeccable

Catch a drifting row, a dim label and a nine-pixel status before turning a wireframe into code. Give a coding agent exact source lines and a list of what still needs human review.

This optional adapter was added by [Abdallah Mosulhy](https://github.com/abdallah-mosulhy) in an independent fork of [Paul Bakaus's Impeccable](https://github.com/pbakaus/impeccable). It addresses a subset of [request #2322](https://github.com/pbakaus/impeccable/issues/2322). It uses the actual static detector for eligible text. The original CLI, Rust engine, installers and generated provider skills are unchanged.

![The second row is two pixels to the right. The three markers link to the row, its label and its status.](preview.png)

## Inspect the example

Download [svg-wireframes.zip](https://github.com/abdallah-mosulhy/impeccable-wireframes/releases/download/wireframes-v1.0.0/svg-wireframes.zip) and open a terminal in the extracted `svg-wireframes` folder. In a checkout of the fork, use `scripts/svg-wireframes`. Install with Node.js 20+ and npm.

```sh
npm ci --ignore-scripts
node inspect.mjs example.svg
node inspect.mjs example.svg --html > review.html
```

Open the new `review.html` file locally. Choose a finding to focus its marker. The page redraws supported geometry and text anchors, omitting the source labels. It requires no JavaScript or network connection. A [sample report](https://github.com/abdallah-mosulhy/impeccable-wireframes/releases/download/wireframes-v1.0.0/review.html) is available separately.

| Line | Evidence in [example.svg](example.svg) | Try this change |
| --- | --- | --- |
| 8 | The second rectangle starts at x=18. Its peers start at 16 | Change its local x from 2 to 0 |
| 13 | The label uses #a8b4bf over the white rectangle on line 8 | Try #153445 |
| 18 | The projected status is 9 CSS pixels | Try 15 |

Running the same scan after these three edits produces zero findings and zero recorded gaps. Use a working copy for the exercise.

## Review your own drawing

```sh
node inspect.mjs checkout.svg --width 390 --json
node inspect.mjs checkout.svg --width 390 --strict
node inspect.mjs checkout.svg --width 768 --ci
```

- Use one local UTF-8 .svg file at a time. Set the intended CSS width to compare projections. A larger preview can hide a legibility issue at a smaller target width.
- The default mode exits 0 after a successful scan. Both `--ci` and `--strict` exit 2 on findings. Strict mode also exits 1 on coverage gaps, taking precedence over findings. Invalid input and detector failures always exit 1.
- JSON lists `frame`, `coverage`, `findings`, `gaps` and `labels`. Coordinates are relative to the preview's top-left. Line numbers start at 1 and point at the opening tag. A label includes its projected size, color pair and background line when known.
- Every report can expose layout, dimensions and colors. Review it before sharing. The adapter never opens external references and never writes the input file. Redirect output only to new files.
- For an agent, keep [SKILL.md](SKILL.md) with its sibling scripts. The instructions include a reproducible exercise and a short review format.

## How the adapter works

1. Parse XML with saxes and model groups, rectangular fills and simple text. Apply viewBox origin, preview scaling, translation and uniform scales in order.
2. Group identical text styles. Write a temporary HTML file per style with a fixed placeholder and normalized numeric and hex values. No SVG markup, text, attributes or paths are copied into those pages. Grouping avoids duplicate native checks while keeping each label's source position.
3. Run the native `impeccable detect` command once with `--json --no-config`. A separate calibration case must trigger both `undersized-ui-text` and `low-contrast`. A failed calibration stops the scan. Only these two rules are mapped back to labels. Local design files, inline ignores and automatic fixes are excluded. The temporary folder is removed after the run.
4. Check source geometry and attach an explicit list of coverage gaps. With no eligible labels, the engine is marked as skipped.

### What findings mean

| Rule | Scope |
| --- | --- |
| `undersized-ui-text` | Treat each simple label as functional UI copy. Impeccable evaluates the projected size |
| `low-contrast` | Sample the anchor from its baseline up to 0.7 em. Require a solid rectangle beneath that entire vertical segment. Unknown backdrops invalidate earlier paint. No default white background |
| `svg-row-drift` | At least three equal-size rectangles, each at least 20 × 4 px, with no vertical overlap. Exactly one left edge differs from its peers by 0.5 to 3 CSS px |
| `svg-frame-overflow` | A modelled rectangle extends outside the frame. Check for intentional bleed |
| `svg-anchor-outside` | A text anchor is outside the preview. Glyph bounds are not measured |
| `svg-shared-anchor` | Two labels share an anchor point and text-anchor mode. Inspect for an accidental duplicate |

The last four checks are specific to this adapter. The contrast sample may miss changes away from the anchor or subsequent occlusion. Text, markers, borders, shadows and complex paint can affect rendered output. Treat findings as review leads. Confirm the final rendering before approving it.

### Supported subset

- A positive viewBox, or numeric width and height. A viewBox is scaled uniformly to the requested width, the declared numeric width, or its own width, in that order. The preview preserves its aspect ratio, independent of embedding, explicit stretching and CSS layout.
- Simple rect and text elements, groups, numeric and px lengths, inherited fill and type properties, selected inline styles, positive uniform scale and translate. Opaque black, white, #rgb and #rrggbb colors. Default text size is 16.
- Unsupported geometry, nested text, complex paint and unmodelled transforms can cause skipped checks. Stylesheets, scripts, animation, DTDs and processing instructions are rejected. Maximum 2 MiB, 5,000 elements, 300 text elements, 64 levels and a preview width of 1 to 32,768 CSS px.
- This is a static subset. A zero gap count only describes the checks implemented here. There is no browser layout, font shaping, full cascade, semantic accessibility audit, interaction check, final compositing or proof of design-system conformance.

## Reproduce the checks

```sh
npm test
```

The 21 Node tests exercise the native detector, positive and negative examples, transforms, source mapping, unsupported drawings, CLI exit codes, output redaction and missing engines. They run independently of the parent project's build.

The isolated lockfile pins `impeccable@4.13.22` (native engine 0.1.57) and `saxes@6.0.0`. npm needs access to the registry during installation. Keep platform-specific optional dependencies enabled. For an existing native engine, set `IMPECCABLE_BIN` to its absolute executable path. Results may vary with other versions. Tested with the Windows x64 native engine. No model credentials are needed.

Apache License 2.0. See LICENSE and NOTICE.md in the repository root or the release archive. The archive contains this adapter and its documentation. npm installs dependencies under their own licenses.
