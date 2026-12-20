# Pattern Witness

**Code Olympics Winter 2026 · Precision**

Pattern Witness checks where shaping occurs in a flat single-crochet excerpt. An author declares the placement rule, and the checker traces stitches through turns. A proposed repair keeps the stitch count and is replayed from the foundation before it can be applied. The browser app runs locally with no account, backend or external CDN. [Official Precision brief](https://codeolympics.com/winter-2026/brief/#precision)

![Default workspace showing sticky physical stitch chart, expected increase positions, and mirror shaping passing at 2 and 7](docs/screenshots/overview.png)

![Intent mismatch showing count and mirror passing while expected increases 2 and 7 differ from observed increases 3 and 6 with physical stitch 3 highlighted](docs/screenshots/intent-mismatch.png)

## Run locally

Use Node.js 20.19+ on the Node 20 line or Node.js 22.12+ and npm. Verification used Node.js 22.14.0 and npm 11.19.0. TypeScript checks the types, Vite builds the static app, and Vitest runs the suite.

~~~sh
npm ci
npm test
npm run dev
~~~

Open the address printed by Vite. The single suite command is `npm test`. To produce and serve the runnable production bundle, stop the dev server and run these commands.

~~~sh
npm run build
npm run preview
~~~

The build is in `dist/`. Serve that directory with a static HTTP server to use it on another machine or under a path such as `/pattern-witness/`. On tracked `main`, the verification scripts are `npm test`, `npm run build`, `npm run verify:browser`, and `npm run verify:mutations`; in the local toolkit workspace (`package.json`), `npm run verify` also runs `lint`, `lint:typed`, and `verify:rules` before `npm test` and `npm run build`.

## One-minute judge demo

1. **First path (`[2, 7]` to `[3, 6]` and Intent Test round-trip):** The workspace opens directly on the **Physical stitch chart** (`judge-switch-2-7`, width **8**, marker **4**, `L → R`, expected **10**, **mirror shaping** on `sc inc 4sc inc sc`) with a compact toolbar (`Example`, opt-in **Judge tour**, **Rule Lab**, **Import / export JSON**, **Print sampler card**). Either enter `2, 7` in **Expected increase positions** and replace row 1 with `2sc inc 2sc inc 2sc`, or click **Try 2, 7 → 3, 6 mismatch**: count and mirror still **pass**, while **Expected increase positions** reports **missing `2, 7`** and **unexpected `3, 6`** (click `? #2` to highlight physical input `#2` without inventing an increase token; click `! #3 (inc)` to highlight the written `inc` at physical `#3`). From any confirmed target on a fully traced row without `inc3` or `dec`, click **Save Intent Test** to export a portable `pattern-witness-intent-test` JSON file, then use **Open Intent Test** to inspect the candidate row, bound width, declared positions, and recomputed verdict (or rejection error) in preview before clicking **Load Intent Test**.
2. **Downstream marker walkthrough:** Load **Compare a manual edit** (foundation width **8**, marker gap **6**, row 1 `inc 3sc inc 3sc`, `R → L` row 2 `2dec 6sc`, row 3 `6sc 2inc`), switch to the **Compare** tab (or mobile **Compare** view), click **Pin baseline**, and replace row 1 with `sc inc 5sc inc`. All counts stay **10, 8, 10**, while the **Aligned physical ruler (Before vs. After)** shows row 1's output marker shifting **8 → 7** and row 2's unchanged `2dec` consuming it at physical **7–8**. Click `#7–8` on row 2's After lane to inspect `2dec` on the sticky center chart, preview replacement gap **7** (`pass`) or **6** (`fail`) in **Marker**, or export/reopen locally with **Download witness case** / **Open witness case**. The separate reviewed blocked-repair fixture (`examples/downstream-marker-loss.json`) remains intact under **Blocked marker loss (3 rows)**.

A blind hand-trace review kit is kept for an independent crocheter: [blind worksheet](docs/review/blind-worksheet.md) and separate [answer key](docs/review/answer-key.md). Human review status is **pending** (no human reviewer available); automated checks below are reported separately. Research sources and design decisions are in [research-decisions.md](docs/research-decisions.md).

## Longer walkthrough

- **Rule Lab & Predict the verdict:** Open **Rule Lab** and select pair **(2, 7)** at width 8, gap 4 (`28` pairs, `10` out: `4` mirror, `1` edge, `1` both). Switch to width **7**, gap **3** (`21` pairs, `3` mirror, `1` edge, `0` both — conflict in that two-`inc` setup) and try **Predict the verdict**. Press `Escape` to return to the unchanged draft.
- **Switch rule (2 & 7) & alternative placements:** From eight input stitches, increases at 2 and 7 produce **ten** and pass mirror shaping around gap 4. Click **Find another passing placement** in the **Checks** tab to enumerate the `3` other passing two-`inc` placements (`[1, 8]`, `[3, 6]`, `[4, 5]`) and preview any candidate read-only on the chart without changing your draft, pinned baseline, or undo stack. Enabling **Exact-edge widening** on `[1, 8]` yields `0` other passing placements. Click **Switch to exact-edge** on `[2, 7]` to see the same row keep **ten** stitches while failing exact-edge widening.
- **Safe repair (3 & 7):** With the left side preserved, the proposed move is **7 → 6**. Open **Print sampler card** to compare the two versions, close it, then click **Apply verified repair**. The row still produces **ten** and passes mirror shaping.
- **Blocked marker loss (3 rows):** Moving **5 → 8** passes row 1 locally but moves its output marker from **8 to 7**. In row 2, the right-to-left decrease over physical **8 and 7** now consumes that marker. Row 2 changes from fail to unavailable, and row 3 changes from pass to unavailable. Counts remain **10, 9, 11**. Apply stays disabled.
- **Conflicting rules (gap 3):** The edge rule requires moving the increase from 7 to 8, while mirror shaping around gap 3 requires moving it to 6. The checker offers no applicable single move.
- **Marker journey:** Load **Marker loss with replacement (3 rows)** or **Multiple markers: lose 2, keep 6 → 5** and inspect **Marker journey** in the diagram panel. Replacements at the same numeric gap appear as separate placements, and consumed decreases link directly to their written repeat and physical input stitches.
- **Focused witness export:** On a 4-row variant of **Compare a manual edit** (append `10sc`), click **Download focused witness (rows 1–2)** to save only the prefix through the first consequence (`2 later rows omitted`). Reopening it in a fresh browser window replays row 2 `2dec` at physical **7–8** while leaving the original comparison intact.
- **Trace a stitch back:** Start with 4 foundation stitches (`L → R`) and enter row 1 `inc 3sc`, row 2 `3sc dec` (`R → L`), and row 3 `4sc` (`L → R`) via **Import / export JSON** or the editor. In **Trace a stitch back**, choose row 3 and output stitch `1`, then press `Enter`. Row 3's `sc` traces to row 2's `dec` at physical inputs **1–2** (two sources), which map to row 1's single shared `inc` (input **1** → outputs **1–2**, both paths shown), reaching foundation stitch **1**. Stitch tracing is evidence strictly for the entered excerpt and supported notation.
- **Invalid inputs and edge control:** Try **Unsupported stitch** or **Oversized repeat** from the preset menu. For a three-stitch edge control, use width 3, no marker, and `inc sc inc`. Changing it to `inc inc sc` keeps the count at five and fails the edge rule. The control is adapted from Modern Grace Design's *Easy Crochet Triangle*, row 4. [Published pattern](https://moderngracedesign.blogspot.com/2024/02/hello-friends-just-quick-pattern-post.html)

## Notation and covered cases

| Input | Supported form |
|---|---|
| Starting row | An established foundation of 1–200 stitches with an optional marker after physical stitch `k`, where `1 ≤ k < width` |
| Multiple markers | Comma-separated unique gaps, such as `2, 6`. The leftmost marker at each placement is the mirror axis. If it is consumed, an explicit replacement is required to resume mirror checks. |
| Working direction | Choose either direction for row 1. Later rows alternate. Written instructions follow working order, while diagram positions always start at the fabric's left edge. |
| Row text | ASCII space, tab or line breaks separate `sc` (1→1), `inc` (1→2), `inc3` (1→3) and `dec` (2→1). Use a positive repeat such as `2sc` with no leading zeroes. |
| Row setup | Optional expected output count and replacement markers. Confirm uncounted turning chains before tracing. An explicit uncounted setup consumes no stitch. |
| Limits | Up to 100 rows, 4,096 characters per row, and 200 input or output stitches per row. Repeats and row totals are bounded before expansion. |

The checker rejects empty input, unknown stitches, malformed repeats, invisible token separators, duplicate or out-of-range marker gaps, and rows that use too many or too few stitches. A structural error stops the trace at that row. Invalid instructions report the row and token or stitch location where available. JSON imports also reject duplicate fields and unrecognized field names, including misspelled rules.

### Declared placement rules

- **Mirror shaping** checks that each increase or decrease has the same operation reflected across the primary gap. A decrease that consumes the gap makes the check unavailable. Ordinary single crochets need no matching partner.
- **Exact-edge widening** requires a two-stitch increase at each endpoint and single crochet between them. It works on odd widths and requires two distinct endpoints.
- **Exact-edge narrowing** requires decreases across both outer pairs and single crochet between them. It requires at least four inputs.
- **Single-edge widening** requires a two-stitch increase only at the selected physical edge, even after turning.

Supported repairs move one `inc` by swapping it with a single crochet, or move one `dec` to a pair of eligible stitches. The mirror repair keeps the move on the editable side of the gap. Edge-only repairs can cross a marker, which makes downstream replay important. Each proposed edit must keep the row count, satisfy all enabled local checks and introduce no new failure, unavailable check, trace stop or marker loss. An unrelated existing finding can remain. The correction is limited to the entered excerpt.

### Unsupported cases

- Counted or unknown turning chains, stitches beyond the four operations above, nested repeats, rounds, and front/back-loop or right/wrong-side instructions.
- Mirror checks around several axes simultaneously or around a center stitch. The mirror rule uses a gap. Use exact-edge widening for an odd-width row when the intent is to increase at both endpoints.
- Moving `inc3`, moving several operations at once, count-changing repairs, and repairing a row whose mirror check is already unavailable.
- Rule Lab covers two ordinary `inc` operations with `sc` elsewhere across widths 2–12. Empty intersections describe conflicts strictly for that lab setup under mirror shaping and exact-edge widening.
- Replayable witness files (`format: "pattern-witness-case"`, `version: 1`) contain the baseline and edited excerpts. The app recomputes verdicts when reopened. Both excerpts must share the same foundation, row settings, and rules, and the file must fit the 262,144-character and 256 KiB limits. Oversized comparisons can still be printed. Unsupported versions, extra fields, duplicate keys, and stopped excerpts are rejected while keeping the current draft and baseline intact.
- Focused witness exports reuse `pattern-witness-case` v1 to keep only rows `1` through the first new consequence, self-verifying replay before download. They cover only the retained prefix and are omitted when no first new consequence exists or no later row would be trimmed.
- Silent shaping placement diffs compare exact physical `(stitch, sorted input positions)` footprints for review without guessing correspondence across multiple moves or altering declared verdicts. Equivalent notation (`2sc` vs `sc sc`) produces no placement change.
- Marker replacement preview is read-only author input (separate from automated single-move repair). A passing check confirms only the declared rule around that gap; it cannot establish where the designer intended the marker to be.
- **Bounded alternative placement search (Find another passing placement):** Read-only active-row inspection scoped strictly to traced rows of width `2–24` containing exactly two ordinary `inc` operations with `sc` elsewhere, mirror shaping (requiring an active primary marker gap) and/or exact-edge widening enabled, no `edgeDec` narrowing or `singleEdge` rules, and all applicable current row checks passing (an unchecked optional output count does not block search). Enumerates up to `276` pairs in physical order (`a < b`), excluding the current pair, by reusing `formatTwoIncRow` and the production checker. Selecting an alternative shows a read-only preview (local verdicts, changed physical positions, output count, and expected-increase match if set) without modifying the underlying draft, pinned baseline, or undo stack, and without claiming safe repairs or downstream multi-row validation. Rows outside these bounds show an explicit unsupported reason.
- **Expected increase positions & portable Intent Test (`pattern-witness-intent-test` v1):** Session **Expected increase positions** is a read-only check for ordinary `inc` operations with `sc` elsewhere (`PatternInput` and `pattern-witness-case` v1 formats are unchanged). Portable `pattern-witness-intent-test` v1 files carry `format`, numeric `version: 1`, `pattern`, and `target` (`row`, bound `inputWidth`, and strictly ascending `increases` as a non-empty integer JSON array) with no stored verdicts. Raw JSON token scanning before reserialization rejects duplicate or escaped duplicate keys (such as `"row"` and `"\u0072ow"`), forbidden keys (`__proto__`, `constructor`, `prototype`), depth over 32, extra fields, comma strings, leading zeroes, fractions, exponents, booleans, and unsafe integers; file and CLI ingestion also enforce fatal UTF-8 (`ignoreBOM: true`, rejecting BOM), a 256 KiB byte ceiling, and the 262,144-character limit. Recomputed replay marks rows as `unavailable` when the excerpt stops, the target row is missing, traced `inputWidth` differs from bound `inputWidth`, or the row contains `inc3` or `dec`. In the browser, **Open Intent Test** validates and previews candidates before offering **Load Intent Test** (disabled for `unavailable` or invalid files); explicit loading runs as one undoable state transition that restores the active row and target and clears any pinned baseline (matching pattern/example load behavior), while cancel, validation/UTF-8 errors, or late async file completions preserve the current draft, baseline, and undo stack untouched.
- Certifying an entire pattern, catching instruction errors outside the supplied excerpt, or verifying fit, tension or drape. No designer trial has been run, so time savings and usability for professional editors remain unmeasured.
- JSON input over 262,144 characters, uploads over 256 KiB or share links over 65,536 characters. The editor rejects share links that would exceed its decoder limit.

## Verification evidence

| Check | What the judge can reproduce |
|---|---|
| `npm test` | **138 passing tests in 18 files**. Includes hand-traced fixtures, independent bounded-alternative oracle checks across widths 2–10 (`276`-pair width-24 cap, RTL, `inc3`/`dec`, mirror+edge `0`-alternative case, draft/baseline/undo invariance), portable `pattern-witness-intent-test` v1 validation/replay/CLI/browser-import checks (hand-derived `[2, 7]`, `[3, 6]` mismatch, R→L `[2, 6]`, unavailable `inc3`/`dec`/width-mismatch/stopped states, duplicate/escaped keys, fatal UTF-8/BOM, async race & state preservation, characterization of pattern/witness parsing), expected increase positions (judge fixture, R→L `2, 6`, unavailable states, validation, reconfirmation, row identity through Undo and Redo, format compatibility), aligned physical-ruler baseline comparison and new findings on already-failing rows, independent Rule Lab counts across widths 2–12, baseline silent placement diffs and equivalent-notation checks, read-only marker replacement previews, detailed operation audits and repeat normalization, shaping cadence/balance/stacking summaries, replayable/focused witness validation and plain-text/Markdown errata formatting, CLI pattern, witness, and intent replay (including auto-detect BOM and 256 KiB boundary regression tests), marker journey provenance, source-coordinate checks, stitch lineage trace-back, malformed and ambiguous inputs, printable witness rendering, repair replay, and print rendering. |
| Independent simulation | **3,056** small-row cases cover every legal `sc`/`inc`/`dec` sequence at widths 1–6, both directions and every gap plus no marker. Another **2,232** cases exercise `inc3`, narrowing and single-edge rules at widths 1–4. |
| Seeded checks | **400** multi-row patterns and **200** multi-marker rows against the independent simulator, plus **200** multi-row repair searches against brute-force enumeration and production replay. |
| `npm run verify:mutations` | **29 of 29** deliberate defects caught across checker, parser, repair replay, stitch lineage, witness file validation, marker provenance, silent placement diff, replacement preview, balance delta, repeat normalizer, cadence stacking, expected increase positions, `pattern-witness-intent-test` validation/replay, and bounded alternative placement search. The script first requires the unmodified suite to pass in a temporary copy. Each caught mutation must fail a test assertion. |
| `npm run verify:browser` | **20 Chromium checks** passed in Chromium `161.0.8219.4` against production `dist/`: chart-first 3-column layout, opt-in Judge tour, keyboard inspector tabs, expected increase positions (`2, 7 → 3, 6`, R→L `2, 6`, missing/unexpected highlights, validation, reconfirmation), Save/Open Intent Test round-trip (preview-before-load, explicit load, baseline clear, single-step Undo/Redo, stale draft export guard), guided `[2, 7] → [3, 6]` mismatch action, invalid JSON / invalid UTF-8 / `unavailable` preview refusing load while preserving draft/baseline/focus, deterministic delayed File A async race guard, Phase D **Find another passing placement** (`[2, 7]` → 3 alternatives, `[1, 8]` mirror+edge → 0 alternatives, read-only chart preview preserving draft/baseline/undo, `390×844` & `320×844` zero overflow), aligned physical-ruler baseline comparison (row 1 shift `8 → 7`, row 2 `2dec` consumption at `7–8`), baseline silent shaping diff (`Copy errata summary`, `Copy Markdown errata`, print witness parity), detailed operation trace and repeat normalizer (undoable), shaping & count audit with cadence summary, read-only marker replacement preview (invalid/fail/pass/cancel/apply/undo), focused 4-row → 2-row witness export and fresh-context reopen, Rule Lab, full fresh-context witness export/reopen, rule switch and undo, right-to-left source linking, safe application, print layout (A4/Letter single-page PDFs), blocked marker loss, marker journey, stitch lineage, 100-row × 200-stitch excerpt, malformed input, mobile `Inspect`/`Edit`/`Compare` at `390×844` and `320×844` with zero horizontal page overflow, zero third-party network requests across all browser contexts, and nested-path hosting. The [CI workflow](.github/workflows/ci.yml) runs verification against the production build. |
| `npm run verify` | Passed (`lint`, `lint:typed`, `verify:rules`, `npm test`, and `npm run build` in the local toolkit configuration). |
| 20-repeat performance | On production `dist/` at `1440×900` (Node `v22.14.0`, Chromium `161.0.8219.4`, `3` warmups + `N = 20`): ordinary 8-stitch edit p95 **11.14 ms**; `100×200` load median **85.91 ms** / edit **11.74 ms** / undo **89.33 ms**; width-24 bounded alternative search p95 **37.81 ms**. |
| Human blind review | **Pending** (no human reviewer available; worksheet and answer key kept separate under `docs/review/`). |

To rerun the browser smoke check and mutation suite against the production bundle, use Playwright's Chromium.
The smoke test exports the manual-edit witness as A4 and Letter PDFs and checks that the three-row demo fits on one page in both formats.

~~~sh
npm run build
npx playwright-core install chromium
npm run verify:browser
npm run verify:mutations
~~~

The smoke check can also use a local Chrome executable by setting `PW_CHROME_PATH` to its path. It starts its own preview server.

For terminal input, run `node scripts/check.mjs` with an example file, a `pattern-witness-case` JSON file, a `pattern-witness-intent-test` JSON file, or `-` for stdin:

- **Single patterns** (default): exits `0` when no issues are found, `1` for findings on traced rows, and `2` for stopped traces, invalid input, or bad CLI arguments.
- **Witness cases** (`--witness` or auto-detected): exits `0` when no new regression is introduced, `1` when a regression is reproduced, and `2` for invalid, incompatible, or oversized files (or conflicting `--repair`/`--row`/`--preserve` flags). Results are recomputed from the saved rows.
- **Intent tests** (`--intent` or auto-detected when `--witness` is absent): exits `0` on a matching replay with no other checker findings, `1` on a fully traced position mismatch or other checker findings, and `2` on invalid CLI arguments (such as combining `--intent` with `--witness`, `--repair`, `--row`, or `--preserve`), file/stdin read, 256 KiB size, UTF-8, or BOM errors, invalid JSON/schema, or an `unavailable` replay (stopped trace, missing row, bound `inputWidth` mismatch, or `inc3`/`dec`). Invalid syntax and schema failures write a human-readable diagnostic to `stderr` and exit `2`; under `--json`, `stdout` stays machine-readable (`{ format, version, target, outcome, report }` on exit `0`, `1`, and `unavailable` exit `2`, and empty `stdout` with the diagnostic on `stderr` on argument, I/O, UTF-8, size, or JSON/schema exit `2`).

Fixture files are provided in `examples/` (`examples/downstream-marker-loss.json`, `examples/intent-test-2-and-7.json`, `examples/intent-test-mismatch-3-6.json`, `examples/intent-test-unavailable-inc3.json`, and `examples/intent-test-invalid-duplicate-key.json`). The first example below intentionally exits `1`, and the intent fixtures demonstrate exit `0`, `1`, and `2` respectively:

~~~sh
node scripts/check.mjs examples/downstream-marker-loss.json --repair
node scripts/check.mjs saved-witness.json --witness
node scripts/check.mjs examples/intent-test-2-and-7.json --intent
node scripts/check.mjs examples/intent-test-mismatch-3-6.json --intent --json
node scripts/check.mjs examples/intent-test-unavailable-inc3.json --intent --json
node scripts/check.mjs examples/intent-test-invalid-duplicate-key.json --intent
~~~

## Design and evidence boundaries

- `src/core/` is independent of the browser. The CLI and UI run the same parser, tracer, checks and repair replay. The input spans retained through expansion link the exact written token and expanded instruction to physical stitches.
- The tracer maps each physical operation boundary to its output boundary. A gap between the two inputs of a decrease has no output boundary. Replay also keeps each marker's original placement, so losing a different marker at the same downstream coordinate still blocks Apply.
- `tests/reference.ts` independently models a strip of labeled tokens with explicit gaps and checks outward distances. The reference imports no production helpers. The hand-traced cases in `tests/fixtures/reviewed.ts` fix expected coordinates and consequences across turns.
- Examples are labeled constructed or adapted from published controls. The core demo is a constructed case. The checker applies author-declared placement rules and reports only those verdicts. Related work includes stitch review, connected diagrams and graph-based crochet verification. [NodeStitch](https://nodestitch.app/blog/posts/pattern-review-check-your-pattern-for-errors) · [CrochetPARADE](https://github.com/stassev/CrochetPARADE/blob/main/Manual.md) · [Seitz et al.](https://www.hpi.uni-potsdam.de/hirschfeld/publications/media/SeitzLinckeReinHirschfeld_2021_LanguageAndToolSupportFor3DCrochetPatternsVirtualCrochetWithAGraphStructure_HPI137.pdf)

## AI assistance

Antigravity (Gemini Helium) assisted with the existing implementation, including repair, JSON/CLI tooling, the browser UI and state controller, testing, CI and documentation; later added the printable comparison witness, grayscale print styles, extended browser/CI checks, separate blind hand-trace worksheet and answer key, Trace a stitch back, the 100-row × 200-stitch Chromium check, Rule Lab with Predict the verdict, versioned witness export/import, and Marker journey; researched primary standards/tool docs (`docs/research-decisions.md`) and implemented silent shaping placement diffs, read-only marker replacement preview, and self-verified focused witness prefix export; added plain-text errata witness reports, print witness placement-diff parity, CLI witness replay (`--witness`), and the informational shaping & count audit table; and subsequently added the detailed operation audit table with canonical repeat normalization, multi-row cadence/spacing/stacking summaries, Markdown errata export, and 8 new mutation checks (20 total). OpenAI Codex contributed initial checker scaffolding, then independently audited the existing implementation. Codex reproduced the marker-identity bug and invalid mutation baseline, implemented and tested the replay, input, CLI, print and interaction fixes, wrote the repeatable browser check, and revised this handoff. Codex brainstormed and implemented the approved baseline comparison, hand-traced the demo fixture, and verified it with unit tests and Chromium. The examples and verification results above distinguish executed software checks from the pending human blind review and unmeasured designer workflow.

Codex reviewed Antigravity's witness, added Chromium PDF pagination checks and fixed the print stylesheet. Codex also reviewed stitch tracing and fixed how the picker handles invalid output positions and retains keyboard focus. For replayable witness files, Codex reviewed the round-trip and made the download enforce the reopen limit.

Codex reviewed the placement, marker preview, and audit changes. It added regression checks and fixed stale preview application, loss attribution, operation audit coordinates and focus, errata wording, and witness CLI output over pipes. In the competition release review, Codex reproduced and fixed target restoration in Undo and Redo, stale reads across file controls, and legacy UTF-8 BOM compatibility.

Antigravity also redesigned the workspace around a sticky physical stitch chart with a warm off-white, teal, and amber WCAG 2.2-checked palette, opt-in Judge tour, keyboard-navigable inspector tabs, and mobile `Inspect`/`Edit`/`Compare` views; added session-only **Expected increase positions** and the **Aligned physical ruler (Before vs. After)** baseline comparison; added unit, browser (`390px`/`320px`), and mutation coverage (`21/21`), and captured before/after Chromium screenshots locally for visual verification.

Antigravity also assisted with the Phase B, C, and D competition release additions: implementing `pattern-witness-intent-test` v1 (`src/core/intent-test.ts`) with raw JSON duplicate/escaped-key scanning and recomputed replay, adding `scripts/check.mjs --intent [--json]`, adding the browser Save/Open Intent Test preview-before-load workflow, guided `[2, 7] → [3, 6]` mismatch action, and bounded fatal UTF-8 / epoch-guarded async file import (`src/ui/file-import.ts`, `src/ui/intent-test.ts`), adding the bounded read-only alternative placement search (`src/core/placement-alternatives.ts`, `src/ui/placement-alternatives.ts`) with independent oracle coverage, and extending unit, CLI, Playwright Chromium (`20` checks), and mutation (`29/29`) verification. Human blind review and designer trials remain pending and unmeasured.

Codex reviewed the redesign and fixed row identity in Undo and Redo, target reconfirmation, marker loss in the row navigator, ruler alignment and regression labels, and keyboard and mobile stitch selection. It added regression checks for the reported cases.
