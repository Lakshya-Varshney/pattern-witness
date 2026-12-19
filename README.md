# Pattern Witness

**Code Olympics Winter 2026 — Precision track**

Pattern Witness checks **where** flat single-crochet rows widen or narrow — catching count-preserving placement errors that stitch totals alone miss.

It runs completely locally in the browser with no account, backend, external CDN, or uploaded patterns. The checking engine (`src/core/`) is completely independent of the DOM so the same rules run in the browser UI, the standalone CLI, and the automated test suite.

![Pattern Witness default rule-switch workspace](docs/screenshots/overview.png)

![Three-row blocked downstream marker loss with visual replay diff and audit log](docs/screenshots/blocked-replay.png)

![Multiple simultaneous markers tracking loss of marker 2 while marker 6 shifts to 5](docs/screenshots/multi-marker.png)

## Toolchain & Commands

Tested with **Node.js v22.14.0** and **npm 11.19.0** (`package.json` engines: `^20.19.0 || >=22.12.0`). Zero runtime dependencies; dev tooling uses TypeScript `~5.9.3`, Vite `^7.3.8`, Vitest `^3.2.7`, `esbuild` `0.28.2`, and `@types/node` `^22`.

```bash
# Install dependencies
npm install

# Run the entire test suite (single command)
npm test

# Run the isolated 8-mutation suite (copies src/tests to temp dir; never edits repo)
npm run verify:mutations

# Check a pattern JSON file or stdin from the terminal (exit 0 pass, 1 issue, 2 bad input)
node scripts/check.mjs examples/downstream-marker-loss.json --repair

# Start the local development server
npm run dev

# Typecheck and produce the runnable production build in dist/
npm run build

# Serve the production build locally
npm run preview
```

## Notation & Input Limits

| Input | Rule |
|---|---|
| Foundation width | Whole number `1..200` (no leading zeros) |
| Marker(s) after stitch | Optional single gap `k` or comma-separated gaps (e.g. `2, 6`), unique integers with `1 <= k < width` |
| First working direction | `ltr` (left to right) or `rtl` (right to left); subsequent rows alternate automatically |
| Operations | Space-separated tokens in working order: `sc` (1→1), `inc` (1→2), `inc3` (1→3), `dec` (2→1), with optional positive repeat like `2sc` or `2inc3` |
| Per-row options | Optional expected output count (`1..200`), optional replacement marker(s) on input row, turning-chain setup (`uncounted` / `none` / `counted` / `unknown`), independent toggles for **Mirror shaping**, **Exact-edge widening**, **Exact-edge narrowing**, and **Single edge** (`none` / `left` / `right`) |
| Hard limits (checked before expansion) | Max **100 rows**, max **200 consumed or produced stitches per row**, max **4,096 characters** per row text |

**Turning-chain convention:** Turning chains are **uncounted** and do not consume a stitch. Authors must explicitly confirm this before tracing runs. Setting any row to `counted` or `unknown` stops tracing before placement checks run.

## Design Decisions

- **Core separated from rendering (`src/core/`):** `model.ts`, `parse.ts`, `trace.ts`, `check.ts`, `repair.ts`, and `examples.ts` have zero DOM imports. `src/ui/` renders verdicts, the fabric diagram, repair previews, and print cards from shared typed results.
- **Physical positions vs. working order:** Every stitch in a row receives a fixed 1-based left-to-right fabric position regardless of turn direction. Written instructions remain in working order; `trace.ts` maps each working-order instruction to its physical input/output positions.
- **Marker propagation and explicit loss:** Outputs produced on the left side of the input gap (`position <= inputGap`) determine the next gap (`leftOutputs`), regardless of working direction. A `dec` spanning the gap erases the marker (`lostBy`), emits a `marker-loss` finding, and makes mirror checks `unavailable` until a replacement marker is entered on a later input row. Count and exact-edge checks continue.
- **Four independent placement rules:**
  - *Mirror shaping:* reflects each shaping operation around the primary input gap `k` via `2k + 1 - i`. Requires a matching `inc`, `inc3`, or `dec` at the reflected position(s). Plain `sc` stitches need no mirror counterpart, so unequal side widths alone do not fail. After primary marker loss, mirror checking stays `unavailable` until an explicit replacement marker is set — surviving secondary markers never silently take over as the mirror axis.
  - *Exact-edge widening:* requires `inc` at physical `1` and `width`, and `sc` everywhere between (works without a marker and on odd widths; width 1 reports that two distinct edges are required).
  - *Exact-edge narrowing:* requires `dec` at physical `1–2` and `width-1..width`, and `sc` everywhere between (requires width `>= 4`).
  - *Single-edge asymmetric widening:* requires `inc` only at the chosen physical edge (`left` or `right`) and `sc` elsewhere, tracking that same physical edge across alternating turns.
- **Extended stitch model & multi-markers:** supports `inc3` (1→3, mirrors only against `inc3`) and comma-separated interior markers (`2, 6`). Every marker carries independently via `leftOutputs`; a `dec` spanning a gap erases only that gap.
- **Repair replay (`src/core/repair.ts`):** searches single `inc ↔ sc` swaps (Phase 1) and single `dec` shifts across plain `sc` stitches (Phase 2), filtering locally in `O(W)` / `O(decCount)` before replaying the entire pattern from the foundation.
  - When mirror shaping is enabled (with a known gap), moves stay strictly on the editable side of the marker.
  - When only edge rules are enabled, moves may cross a marker (without moving an already-correct preserved edge stitch) so repairs like the reviewed fixtures are discovered and replayed against all markers.
  - `Apply` is enabled only when the edited row keeps its original count, satisfies every enabled local rule, and introduces no new marker loss (including on the edited row itself) or downstream `fail`, `unavailable`, or stopping error.
  - When separate single moves satisfy conflicting enabled rules, no candidate is generated and the conflicting partial moves are reported with rule-specific labels.
- **Independent reference simulator (`tests/reference.ts`):** deliberately imports nothing from `src/core/`. It simulates rows with an explicit `gap` sentinel token inside a physical stitch strip and checks mirror symmetry using outward distance signatures from the gap rather than `2k + 1 - i`.

## Verification Results

All results below were measured locally against this repository:

- **Single-command test suite (`npm test`):** **4 test files, 62 passed (62)** in ~1.8 s (`tests/checker.test.ts`: 37, `tests/workflow.test.ts`: 10, `tests/properties.test.ts`: 8, `tests/state.test.ts`: 7).
- **Exhaustive small-row comparison:** `tests/properties.test.ts` enumerates every legal one-row sequence of `sc`/`inc`/`dec` for widths **1–6** (`287` sequences, **3,056 checks** across both directions and all gaps plus no marker), plus every legal sequence including **`inc3`** for widths **1–4** with `edgeDec` and `singleEdge` (`left`/`right`) against `tests/reference.ts`.
- **Seeded multi-row, multi-marker, & repair differential oracles (run on every `npm test`):** `tests/properties.test.ts` runs **400 deterministic seeded multi-row patterns** against `simulatePattern`, **200 deterministic seeded multi-marker rows** (`2–4` simultaneous markers) against `simulateRow`, and **200 deterministic seeded multi-row repair patterns** against a full brute-force `checkPattern` oracle.
- **Pure UI state, undo/redo, URL hash & JSON tests (`tests/state.test.ts`):** exercises state transitions, `undoState`/`redoState`, `#pattern=...` shareable hash encoding/decoding (including bad/oversized hashes), `formatPlainReport`, strict JSON validation, and every sample file under `examples/`.
- **Reproducible mutation check (`npm run verify:mutations`):** **11/11 mutations caught** in an isolated temporary copy (never mutating the working tree), covering turn reversal, mirror distance off-by-1, counts-only, retained lost gap, dropped `fail → worse fail`, `swapSatisfiesMirror` off-by-1, `edge` width 1, BOM whitespace, `edgeDec` width `< 4`, `inc3` production count, and flipped `singleEdge` target side.
- **Scale & responsiveness check:** `suggestRepair` evaluates local `O(W)` mirror / `O(1)` exact-edge validity before running full downstream replay. Across adversarial `100`-row / `200`-stitch runs (`198→200`, `150→200` edge/mirror, `102→200` with 49 symmetric increase pairs), checks ran in **~25–102 ms** (down from **5.8 s** to **>55 s** before local pre-filtering; test gate is `< 500 ms`).
- **Adversarial review & external differential fuzzing:** two independent subagent audits (plus a final targeted pass) verified fixes for `fail → worse fail` regressions, `100 × 200` replay speed, `partialFixes` wording (including **4,000** `mirror+edge` fuzz cases with 0 bugs), **9,000** brute-force differential repair checks (0 mismatches), **29/29** Unicode `Cc`/`Cf`/`Zs`/`Zl`/`Zp` characters plus `CGJ` (`U+034F`), `print.ts` notices, `main.ts` state sync, modal `Tab`/`Escape` focus trapping, and subpath hosting (`vite.config.ts` `base: './'`).
- **Real browser verification (headless Chrome via Playwright against `dist/`):** verified initial 2 & 7 pass, live rule switch to exact-edge fail, manual edit to 3 & 7 with linked highlight, safe apply, 3-row blocked downstream marker loss with visual **Before / After** replay strips (`3` diff rows, `LOST` tag), **60s judge tour** buttons, **Copy report**, **Import / export JSON** (rejecting `__proto__` and loading a valid 2-row pattern), conflicting rules, `dc` and `201sc` rejections, printable sampler modal, `@media print` card isolation, `Tab`/`Escape` focus trap, subpath `/pattern-witness/` hosting, and zero horizontal overflow at `390px` — **0 console errors, 0 page errors**.

*Note: the Playwright browser scripts were run outside the repository during development and are not committed here; `npm test` and `npm run verify:mutations` reproduce the full 62-test suite and 11-mutation check directly.*

## Covered & Unsupported Cases

### Covered
- Flat rows composed of `sc` (1→1), `inc` (1→2), `inc3` (1→3), and `dec` (2→1) with positive integer repeats
- Alternating left-to-right and right-to-left turns with fixed physical stitch coordinates
- Mirror shaping (`inc`, `inc3`, `dec`, or combinations) around the primary interior marker gap
- Exact-edge widening (`inc` at both edges), exact-edge narrowing (`dec` at outer pairs, width `>= 4`), and single-edge asymmetric widening (`left` or `right` physical edge across turns)
- Multiple simultaneous interior markers (`2, 6`), per-marker loss tracking, and explicit replacement marker(s)
- Single-increase swap **and** single-decrease shift repairs with full-excerpt replay, downstream regression blocking, conflict detection, and collapsible swap audit log
- Undo/redo history (50-step stack + `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z`), JSON file upload/download, `#pattern=...` shareable URL hashes, and copyable plain-text report
- Input rejection with row, token, and character offsets for empty, malformed, ambiguous, oversized, and unsupported inputs
- Printable sampler cards with plain US terms (`sc`, `inc`, `inc3`, `dec`) and chart symbol key

### Unsupported / Out of Scope
- Counted or unknown turning chains
- Any stitch outside `sc`, `inc`, `inc3`, `dec` (e.g., `dc`, `hdc`, `ch`, `sl st`)
- Pieces worked in the round, front/back-loop stitches, or wrong-side/right-side orientation / start-chain errata
- Multi-marker simultaneous mirror symmetry checks (when multiple markers are supplied, all carry/loss independently and mirror checks evaluate the primary marker)
- Multi-stitch repairs (e.g., moving two shaping stitches at once or resolving a count mismatch)
- Whole-pattern correctness claims: verdicts apply strictly to the declared rule(s) on the entered excerpt

### Prior Art & Related Tools
- **[StitchCheck](https://stitchcheck.app/)** — stitch counts and shape previews.
- **[NodeStitch](https://nodestitch.app/blog/posts/pattern-review-check-your-pattern-for-errors)** — consumption, count, repeat, and numbering checks with accepted fixes.
- **[CrochetPARADE](https://github.com/stassev/CrochetPARADE/blob/main/Manual.md)** — stitch-level references and connected diagrams.
- **[Seitz et al. (2021)](https://www.hpi.uni-potsdam.de/hirschfeld/publications/media/SeitzLinckeReinHirschfeld_2021_LanguageAndToolSupportFor3DCrochetPatternsVirtualCrochetWithAGraphStructure_HPI137.pdf)** — graph-based crochet pattern verification research.
- **[Craft Yarn Council chart symbols](https://media.craftyarncouncil.com/standards/crochet-chart-symbols)** — standard chart symbol guidance (motivating the explicit key and plain US wording on sampler cards).

Pattern Witness focuses narrowly on applying **four independent, author-declared placement rules** (mirror shaping around the primary carried marker, exact-edge widening, exact-edge narrowing, and single-edge asymmetric widening) to an unchanged, count-correct excerpt and **replaying proposed single-increase swaps and single-decrease shifts across turns** before allowing Apply.

### Provenance & Claim Limits
- Most built-in presets are labeled **Constructed example**. Two presets are labeled **Published control (adapted)**: the 3-stitch exact-edge control adapted from Modern Grace Design's *Easy Crochet Triangle* row 4, and the 8-stitch mirrored-decreases control adapted from Sandi Marshall's triangle row 2.
- **Verdicts are intentionally narrow:** e.g., *"Increases mirror around the marker"* or *"Decreases mirror around the marker."* The tool never claims that an entire crochet pattern is correct.
- **No human designer trial has been conducted.** All examples and benchmarks are hand-traced and synthetic; designer time savings remain unverified.

## Repository Layout

```text
.github/workflows/
  ci.yml                    GitHub Actions CI (npm ci, test, build, verify:mutations)
  pages.yml                 Manual-trigger GitHub Pages deploy workflow
docs/screenshots/           Captured UI screenshots embedded above
vite.config.ts              Relative asset base ('./') for portable builds
index.html                  Browser entry point (with inline SVG favicon)
src/
  core/                     DOM-independent checker engine
    model.ts                Types, limits, and direction helper
    parse.ts                Bounded repeat parser with text offsets
    trace.ts                Physical stitch tracing and marker propagation
    check.ts                Count, mirror shaping, and exact-edge evaluators
    repair.ts               Single-swap generator and full-excerpt replay diff
    io.ts                   Strict JSON import/export and plain-text report formatter
    examples.ts             Curated examples with provenance tags
  ui/                       Browser rendering and pure state controller
    state.ts                DOM-independent app state transitions
    editor.ts               Foundation settings and row editor
    diagram.ts              Fixed-order fabric diagram and written token strip
    results.ts              Verdicts, findings, visual Before/After replay diff
    print.ts                Printable US-terms sampler cards
    escape.ts               HTML escaping and direction formatting
  main.ts                   Event wiring, modals, and clipboard actions
  styles.css                Screen and @media print layouts
examples/                   Importable sample JSON fixtures
scripts/
  check.mjs                 Terminal CLI runner sharing src/core via in-memory esbuild
  mutation-check.mjs        Isolated 11-mutation test runner (npm run verify:mutations)
tests/
  fixtures/reviewed.ts      Hand-traced multi-row and edge fixtures
  reference.ts              Independent 1-row and multi-row token-strip simulator
  checker.test.ts           Fixtures, rule-switching, marker loss, bad input
  properties.test.ts        3,056 exhaustive + 400 multi-row + 200 repair oracle checks
  state.test.ts             Pure UI state transitions, JSON import/export, examples/
  workflow.test.ts          Rule switching, highlight sync, replay diff, cards, XSS
```

## AI Assistance Disclosure

Built during the Code Olympics Winter 2026 build window with AI coding assistance (**Antigravity** / **Gemini Helium**), covering the repair engine, JSON/CLI tooling, browser UI, state controller, tests, CI workflows, README, and adversarial review/fuzz passes. Initial planning notes (`pattern-witness-structure.md`, `pattern-witness-research.md`) and core scaffolding (`model.ts`, `parse.ts`, `trace.ts`, `check.ts`) existed at session kickoff; all reported checks and builds were executed directly against this repository.
