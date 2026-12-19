# Research Notes and Design Decisions

Prepared December 19, 2026 for the Code Olympics Winter 2026 Precision track. External conventions, constructed fixtures, automated checks, and pending human review are kept separate.

## Primary sources consulted

| Source | Key observation | How it affected Pattern Witness |
|---|---|---|
| [Official Precision brief](https://codeolympics.com/winter-2026/brief/#precision) | Requires a single-command test suite, hostile input handling, and explicit coverage/limits. Unsupported claims count against the entry. | Keep all new checks in `npm test`, reuse strict import validation and clean-export verification, and state limits beside each feature. |
| [Craft Yarn Council yarn & pattern standards](https://media.craftyarncouncil.com/sites/default/files/images/standards/CYC_YarnStandards-2018-11-06.pdf) and [chart symbols](https://media.craftyarncouncil.com/standards/crochet-chart-symbols) | Designers specify shaping; standards cover abbreviations and chart symbols, not automatic rules for replacing a lost crochet stitch marker. | Require replacement markers to be explicitly entered by the author in Priority 2. Keep preview read-only until applied, and never infer the intended gap. |
| [Edie Eckman on working with a technical editor](https://www.edieeckman.com/working-with-a-technical-editor/) | Technical editors verify exact row math and unambiguous shaping placement, not just matching final totals. | Compare physical shaping footprints even when counts, declared verdicts, and marker traces all still agree (Priority 1). |
| [NodeStitch Pattern Review documentation](https://nodestitch.app/blog/posts/pattern-review-check-your-pattern-for-errors) | Reviews stitch counts, repeats, and terminology row-by-row for author approval; does not document flagging a silent shaping relocation when counts and declared rules both pass. | Present silent shaping relocations as review differences without altering existing verdicts or repair rules. |
| [CrochetPARADE manual](https://github.com/stassev/CrochetPARADE/blob/main/Manual.md) | Uses explicit stitch references and connected visual output to inspect structure. | Support focused minimal-prefix witness exports (Priority 3) so another person can replay one discrepancy without sharing the entire pattern. |

## Decisions (implemented in this order)

### Priority 1 — Show shaping changes that pass the same checks
- **Workflow gap:** An author can revise `sc inc 4sc inc sc` (increases at 2 and 7) into `2sc inc 2sc inc 2sc` (increases at 3 and 6) while keeping output count 10, mirror shaping `pass`, and the carried marker unchanged. Row-level verdict diffs stay quiet.
- **What the checker establishes:** Compares the exact physical `(stitch, sorted input positions)` footprints of non-`sc` operations from `row.trace.operations`. Equivalent notation (`2sc` vs `sc sc`, `4sc` vs `sc sc sc sc`) produces no placement difference. Reports removed baseline placements and added draft placements side by side without guessing correspondence across multiple moves.
- **Judge fixture:** Width 8, marker after 4, L→R, uncounted turning chains, expected 10, mirror shaping only. Baseline `sc inc 4sc inc sc` vs draft `2sc inc 2sc inc 2sc`.
- **Implementation risk:** Low. Reuses `row.trace.operations`; keeps `firstRegression` and repair eligibility unchanged.

### Priority 2 — Preview a marker replacement before editing
- **Workflow gap:** After a decrease consumes a marker, mirror shaping is unavailable until an author places a replacement marker. Trying candidate gaps directly mutates the draft and obscures the earlier loss.
- **What the checker establishes:** Read-only simulation of an author-declared replacement gap on a chosen row via `checkPattern`. Displays earlier marker losses (kept visible), checks that change from `unavailable` to `pass` or `fail`, and any later verdict changes or losses. Applying routes through the existing edit path so Undo restores the prior state. Cannot establish where the designer intended the marker to be.
- **Judge fixture:** Manual-edit witness (`baseline-manual-edit`, row 1 edited to `sc inc 5sc inc`, row 2 `2dec 6sc` consumes marker at physical 7–8). On row 3 (`6sc 2inc`), gap 7 makes mirror shaping `pass`; gap 6 makes mirror shaping `fail`.
- **Implementation risk:** Low–medium. Reuses `parseMarkers`, `checkPattern`, and `compareReports`. Kept strictly separate from automated single-move repair.

### Priority 3 — Export a focused witness for sharing
- **Workflow gap:** Reporting a discrepancy from a long pattern often requires sending unrelated trailing rows.
- **What the checker establishes:** Slices both baseline and draft excerpts to `rows[0..firstRegression.row-1]` inside the existing `pattern-witness-case` v1 format, keeping foundation, coordinates, settings, and rules intact. Replays the shorter file before download to verify it reproduces the same first consequence, row, written operation, and physical positions. Covers only the retained prefix.
- **Judge fixture:** Four-row variant of `baseline-manual-edit` (`inc 3sc inc 3sc` → `sc inc 5sc inc`, `2dec 6sc`, `6sc 2inc`, `10sc`). Exporting the focused witness keeps rows 1–2 (omits rows 3–4); reopening in a fresh browser context reproduces row 2 `2dec` consuming physical 7–8.
- **Implementation risk:** Low. Reuses `serializeWitnessCase`, `parseWitnessCaseJson`, and existing size/validation guards. Skipped when there is no `firstRegression` or nothing is omitted.

## Status of external evidence

- External conventions above are documentation references; all test fixtures are original constructed excerpts.
- Automated tests, independent reference checks, and Chromium smoke checks are executed software evidence.
- **Human blind review remains pending** (no human reviewer available); worksheet and answer key remain separate under `docs/review/`.

## Second research pass — tech-editor handoff & math audit

Additional primary/industry references consulted December 19, 2026:

| Source | Key observation | How it affected Pattern Witness |
|---|---|---|
| [Emily Eva — crochet technical editing](https://emilyeva.es) / [Fiat Fiber Arts count conventions](https://fiatfiberarts.com) | Tech editors keep cumulative row-math grids and send concise errata tables listing row, original text, edited text, and rationale rather than raw app state. | Add copyable plain-text witness/errata report (`formatWitnessReport`), mirror silent placement diffs onto the printed witness card, and add a read-only `Shaping & count audit` grid (`src/core/balance.ts`). |
| [CrochetPARADE CLI community note](https://crochetparade.org) | Browser-only verification engines need separate wrappers to return CI exit codes on saved files. | Extend `scripts/check.mjs` to replay `pattern-witness-case` JSON files directly with exit codes `0` (no regression), `1` (regression), and `2` (invalid/tampered/oversized). |

- **Print parity gap closed:** `renderBaselineWitnessHtml` now renders silent shaping placement diffs (`inc @ 2, 7 → inc @ 3, 6`) alongside verdicts so the printed page matches the screen.
- **Errata text export:** `formatWitnessReport` neutralizes newlines/control/bidi characters via `formatToken` and keeps the scoped claim explicit.
- **Shaping & count audit:** Informational-only table showing `in → out (Δ)`, `sc`/`inc`/`inc3`/`dec` counts, and left/right counts around the primary marker (`marker lost` when crossed). Never turns unequal sides into a failure verdict.
- **Implementation risk:** Low. All three reuse `checkPattern`, `compareBaseline`, `parseWitnessCaseJson`, and `formatToken` with zero new dependencies.
