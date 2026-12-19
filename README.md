# Pattern Witness

**Code Olympics Winter 2026 — Precision track**

Pattern Witness checks **where** flat single-crochet rows widen around a stitch marker or at both edges — catching count-preserving placement errors that stitch totals alone miss.

It runs completely locally in the browser with no account, backend, external CDN, or uploaded patterns. The checking engine (`src/core/`) is completely independent of the DOM so the same rules run in both the browser UI and the automated test suite.

## Toolchain & Commands

Tested with **Node.js v22.14.0** and **npm 11.19.0** (`package.json` engines: `^20.19.0 || >=22.12.0`). Zero runtime dependencies; dev tooling uses TypeScript `~5.9.3`, Vite `^7.3.8`, and Vitest `^3.2.7`.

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

## One-Minute Judge Demo

Use the **60s judge tour** pill bar at the top of the app (or the **Example** dropdown) to jump directly between the four key rubric states:

1. **Open the built app** (`npm run preview` → open the printed local URL). It starts on an **8-stitch foundation** with a marker after stitch **4**, left-to-right row `sc inc 4sc inc sc` (**increases at physical 2 and 7**, **output count 10**), **Mirror shaping** ON.
   - Expected verdict: **Count: PASS (10)**, **Mirror shaping: PASS** (*"Increases mirror around the marker."*), **Exact-edge: UNCHECKED**.
2. **Switch the declared rule** on the unchanged row: click **Switch to exact-edge** right in the Row 1 verdict header (or toggle the checkboxes in the left column).
   - Verdict changes immediately to **Exact-edge: FAIL** (*"Use an increase at each edge and single crochet everywhere between."*) while **Count remains 10 (PASS)**. Repair replay reports **No single-move fix** because both increases sit one stitch inward. Expand the **Audit log** line to verify every scanned candidate swap pair.
3. **Edit and link a finding**: turn **Mirror shaping** back on, uncheck **Exact-edge widening**, and edit the row to `2sc inc 3sc inc sc` (increases at 3 and 7, still 10 outputs). Click the failing **mirror** finding to highlight physical stitch **#7** in the fixed left-to-right fabric diagram and the matching `inc` token in working order simultaneously.
4. **Apply a verified safe repair**: keep **Preserve side: Left side**. Repair replay displays the **Before / After** mini stitch strip moving physical stitch **7 → 6** (`2sc inc 2sc inc 2sc`). Click **Apply verified repair** (explicit user action); mirror shaping flips to **PASS**.
5. **Inspect a blocked downstream regression (3 rows)**: click **"3. Blocked marker loss (3 rows)"**.
   - Row 1 (`inc 3sc inc 3sc`, gap 6, exact-edge) would pass locally by moving increase **5 → 8** (`inc 6sc inc`).
   - Visual **Before / After** replay strips show Row 1's output gap shifting **8 → 7**, Row 2's decrease (`2sc dec 6sc`, worked R → L over physical stitches **7–8**) consuming the marker (highlighted **LOST**), and Row 3 losing its marker completely.
   - Row 2's mirror verdict changes **fail → unavailable**, Row 3's changes **pass → unavailable**, and **Apply blocked** stays disabled.
6. **Inspect conflicting rules, invalid inputs, & JSON import**: click **"4. Conflicting rules (gap 3)"** (width 8, gap 3, `inc 5sc inc sc` — moving 7 → 6 fixes mirror while 7 → 8 fixes exact-edge), try **"Bad input: unsupported stitch token (dc)"** and **"Bad input: oversized repeat (201sc)"**, or click **Import / export JSON** to paste any hostile/malformed JSON input (or load a file from `examples/`).
7. **Copy report or print sampler card**: click **Copy report** for a scoped plain-text verdict summary, or **Print sampler card** for plain US single-crochet instructions through the first failing row alongside the uncounted turning-chain convention. When a candidate repair exists, original and proposed cards appear side by side (marked *verified safe* or *BLOCKED*).

## Notation & Input Limits

| Input | Rule |
|---|---|
| Foundation width | Whole number `1..200` (no leading zeros) |
| Marker after stitch `k` | Optional gap between physical stitches `k` and `k+1`, with `1 <= k < width` |
| First working direction | `ltr` (left to right) or `rtl` (right to left); subsequent rows alternate automatically |
| Operations | Space-separated tokens in working order: `sc` (1→1), `inc` (1→2), `dec` (2→1), with optional positive repeat like `2sc` |
| Per-row options | Optional expected output count (`1..200`), optional replacement marker on input row, turning-chain setup (`uncounted` / `none` / `counted` / `unknown`), independent toggles for **Mirror shaping** and **Exact-edge widening** |
| Hard limits (checked before expansion) | Max **100 rows**, max **200 consumed or produced stitches per row**, max **4,096 characters** per row text |

**Turning-chain convention:** Turning chains are **uncounted** and do not consume a stitch. Authors must explicitly confirm this before tracing runs. Setting any row to `counted` or `unknown` stops tracing before placement checks run.

## Design Decisions

- **Core separated from rendering (`src/core/`):** `model.ts`, `parse.ts`, `trace.ts`, `check.ts`, `repair.ts`, and `examples.ts` have zero DOM imports. `src/ui/` renders verdicts, the fabric diagram, repair previews, and print cards from shared typed results.
- **Physical positions vs. working order:** Every stitch in a row receives a fixed 1-based left-to-right fabric position regardless of turn direction. Written instructions remain in working order; `trace.ts` maps each working-order instruction to its physical input/output positions.
- **Marker propagation and explicit loss:** Outputs produced on the left side of the input gap (`position <= inputGap`) determine the next gap (`leftOutputs`), regardless of working direction. A `dec` spanning the gap erases the marker (`lostBy`), emits a `marker-loss` finding, and makes mirror checks `unavailable` until a replacement marker is entered on a later input row. Count and exact-edge checks continue.
- **Two independent placement rules:**
  - *Mirror shaping:* reflects each shaping operation around input gap `k` via `2k + 1 - i`. Requires a matching `inc` or `dec` at the reflected position(s). Plain `sc` stitches need no mirror counterpart, so unequal side widths alone do not fail.
  - *Exact-edge widening:* requires `inc` at physical `1` and `width`, and `sc` everywhere between. Any `dec` fails even when mirrored. Works without a marker and on odd widths; width 1 reports that two distinct edges are required.
- **Repair replay (`src/core/repair.ts`):** searches single `inc ↔ sc` swaps and replays the entire pattern from the foundation.
  - When mirror shaping is enabled (with a known gap), both swap positions stay strictly on the editable side of the marker.
  - When only exact-edge widening is enabled, swaps may cross the gap (without moving an already-correct preserved edge stitch) so edge repairs like the reviewed fixtures (`6 → 8` across gap 7, `5 → 8` across gap 6) are discovered and replayed against downstream markers.
  - `Apply` is enabled only when the edited row keeps its original count, satisfies every enabled local rule, and introduces no downstream `fail`, `unavailable`, `marker-loss`, or stopping error.
  - When separate single swaps satisfy conflicting enabled rules, no candidate is generated and both partial moves are reported.
- **Independent reference simulator (`tests/reference.ts`):** deliberately imports nothing from `src/core/`. It simulates rows with an explicit `gap` sentinel token inside a physical stitch strip and checks mirror symmetry using outward distance signatures from the gap rather than `2k + 1 - i`.

## Verification Results

All results below were measured locally against this repository:

- **Single-command test suite (`npm test`):** **4 test files, 50 passed (50)** in ~4.2 s (`tests/checker.test.ts`: 29, `tests/workflow.test.ts`: 9, `tests/properties.test.ts`: 6, `tests/state.test.ts`: 6).
- **Exhaustive small-row comparison:** `tests/properties.test.ts` enumerates every legal one-row sequence of `sc`/`inc`/`dec` for widths **1–6** (`2 + 5 + 12 + 29 + 70 + 169 = 287` sequences), across both directions (`ltr`, `rtl`) and every interior gap plus no marker — **3,056 total checks** matching `tests/reference.ts` on output width, carried gap, marker loss, physical input positions, mirror verdict, and exact-edge verdict.
- **Seeded multi-row & repair differential oracles (run on every `npm test`):** `tests/properties.test.ts` also runs **400 deterministic seeded multi-row patterns** (2–5 rows, widths 2–12, alternating turns, random marker loss and replacement markers) against the independent `simulatePattern` token-strip oracle, plus **200 deterministic seeded multi-row repair patterns** against a full brute-force `checkPattern` oracle over every allowed `inc ↔ sc` swap.
- **Pure UI state & strict JSON import tests (`tests/state.test.ts`):** exercises `createInitialState`, `loadExampleState`, `resetExampleState`, `startNewSwatchState`, `addRowState`, `removeRowState`, `moveRowState`, `selectStitchState`, `applyRepairState`, transient error clamping, `formatPlainReport`, strict JSON validation (rejecting `__proto__`, oversized payloads, bad types/setups/directions), and every sample file under `examples/`.
- **Reproducible mutation check (`npm run verify:mutations`):** **8/8 mutations caught** in an isolated temporary copy (never mutating the working tree):
  | Injected defect | Result |
  |---|---|
  | Omit turn reversal (`src/core/trace.ts`) | **Caught** (4/4 test files failed) |
  | Shift mirror reflection by 1 (`src/core/check.ts`) | **Caught** (4/4 test files failed) |
  | Check counts alone, ignore mirror failures (`src/core/check.ts`) | **Caught** (4/4 test files failed) |
  | Retain gap after decrease crosses it (`src/core/trace.ts`) | **Caught** (3/4 test files failed) |
  | Drop `fail → worse fail` downstream regression check (`src/core/repair.ts`) | **Caught** (4/4 test files failed) |
  | Break `swapSatisfiesMirror` off-by-1 (`src/core/repair.ts`) | **Caught** (4/4 test files failed) |
  | Allow exact-edge widening on width 1 (`src/core/check.ts`) | **Caught** (3/4 test files failed) |
  | Allow non-ASCII BOM whitespace in `parseRow` (`src/core/parse.ts`) | **Caught** (2/4 test files failed) |
- **Scale & responsiveness check:** `suggestRepair` evaluates local `O(W)` mirror / `O(1)` exact-edge validity before running full downstream replay. Across adversarial `100`-row / `200`-stitch runs (`198→200`, `150→200` edge/mirror, `102→200` with 49 symmetric increase pairs), checks ran in **~25–102 ms** (down from **5.8 s** to **>55 s** before local pre-filtering; test gate is `< 500 ms`).
- **Adversarial review & external differential fuzzing:** two independent subagent audits (plus a final targeted pass) verified fixes for `fail → worse fail` regressions, `100 × 200` replay speed, `partialFixes` wording (including **4,000** `mirror+edge` fuzz cases with 0 bugs), **9,000** brute-force differential repair checks (0 mismatches), **29/29** Unicode `Cc`/`Cf`/`Zs`/`Zl`/`Zp` characters plus `CGJ` (`U+034F`), `print.ts` notices, `main.ts` state sync, modal `Tab`/`Escape` focus trapping, and subpath hosting (`vite.config.ts` `base: './'`).
- **Real browser verification (headless Chrome via Playwright against `dist/`):** verified initial 2 & 7 pass, live rule switch to exact-edge fail, manual edit to 3 & 7 with linked highlight, safe apply, 3-row blocked downstream marker loss with visual **Before / After** replay strips (`3` diff rows, `LOST` tag), **60s judge tour** buttons, **Copy report**, **Import / export JSON** (rejecting `__proto__` and loading a valid 2-row pattern), conflicting rules, `dc` and `201sc` rejections, printable sampler modal, `@media print` card isolation, `Tab`/`Escape` focus trap, subpath `/pattern-witness/` hosting, and zero horizontal overflow at `390px` — **0 console errors, 0 page errors**.

*Note: the Playwright browser scripts were run outside the repository during development and are not committed here; `npm test` and `npm run verify:mutations` reproduce the full 50-test suite and 8-mutation check directly.*

## Covered & Unsupported Cases

### Covered
- Flat rows composed of `sc`, `inc`, and `dec` with positive integer repeats (`2sc`, `4sc`, etc.)
- Alternating left-to-right and right-to-left turns with fixed physical stitch coordinates
- Mirror shaping (increases, decreases, or both) around a single interior marker gap
- Exact-edge widening on even or odd widths (`>= 2`), with or without a marker
- Marker carry, marker loss on spanning decrease, and explicit replacement marker
- Single-move increase repair with full-excerpt replay, downstream regression blocking, and conflict detection
- Input rejection with row, token, and character offsets for empty, malformed, ambiguous, oversized, and unsupported inputs
- Printable sampler cards with plain US single-crochet wording and chart symbol key

### Unsupported / Out of Scope
- Counted or unknown turning chains
- Any stitch outside `sc`, `inc`, `dec` (e.g., `dc`, `hdc`, `ch`, `sl st`, `inc3`/3-into-1)
- Pieces worked in the round, front/back-loop stitches, or wrong-side/right-side orientation errata
- Multiple simultaneous markers or exact-edge decrease rules
- Multi-stitch repairs (e.g., moving two increases or adding/removing a decrease)
- Whole-pattern correctness claims: verdicts apply strictly to the declared rule(s) on the entered excerpt

### Prior Art & Related Tools
- **[StitchCheck](https://stitchcheck.app/)** — stitch counts and shape previews.
- **[NodeStitch](https://nodestitch.app/blog/posts/pattern-review-check-your-pattern-for-errors)** — consumption, count, repeat, and numbering checks with accepted fixes.
- **[CrochetPARADE](https://github.com/stassev/CrochetPARADE/blob/main/Manual.md)** — stitch-level references and connected diagrams.
- **[Seitz et al. (2021)](https://www.hpi.uni-potsdam.de/hirschfeld/publications/media/SeitzLinckeReinHirschfeld_2021_LanguageAndToolSupportFor3DCrochetPatternsVirtualCrochetWithAGraphStructure_HPI137.pdf)** — graph-based crochet pattern verification research.
- **[Craft Yarn Council chart symbols](https://media.craftyarncouncil.com/standards/crochet-chart-symbols)** — standard chart symbol guidance (motivating the explicit key and plain US wording on sampler cards).

Pattern Witness focuses narrowly on applying **two independent, author-declared placement rules** (mirror shaping around a carried marker and exact-edge widening) to an unchanged, count-correct excerpt and **replaying proposed single-increase edits across turns** before allowing Apply.

### Provenance & Claim Limits
- Most built-in presets are labeled **Constructed example**. Two presets are labeled **Published control (adapted)**: the 3-stitch exact-edge control adapted from Modern Grace Design's *Easy Crochet Triangle* row 4, and the 8-stitch mirrored-decreases control adapted from Sandi Marshall's triangle row 2.
- **Verdicts are intentionally narrow:** e.g., *"Increases mirror around the marker"* or *"Decreases mirror around the marker."* The tool never claims that an entire crochet pattern is correct.
- **No human designer trial has been conducted.** All examples and benchmarks are hand-traced and synthetic; designer time savings remain unverified.

## Repository Layout

```text
.github/workflows/ci.yml   GitHub Actions CI (npm ci, test, build, verify:mutations)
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
  mutation-check.mjs        Isolated 8-mutation test runner (npm run verify:mutations)
tests/
  fixtures/reviewed.ts      Hand-traced multi-row and edge fixtures
  reference.ts              Independent 1-row and multi-row token-strip simulator
  checker.test.ts           Fixtures, rule-switching, marker loss, bad input
  properties.test.ts        3,056 exhaustive + 400 multi-row + 200 repair oracle checks
  state.test.ts             Pure UI state transitions, JSON import/export, examples/
  workflow.test.ts          Rule switching, highlight sync, replay diff, cards, XSS
```

## AI Assistance Disclosure

Built using AI coding assistance (**Antigravity** / **Gemini Helium (High / XHigh)**) during the Code Olympics Winter 2026 build window. AI assistance was used to implement `src/core/repair.ts`, `src/core/io.ts`, `src/core/examples.ts`, the browser UI and pure state controller (`vite.config.ts`, `index.html`, `src/styles.css`, `src/ui/*`, `src/main.ts`), `examples/*.json`, `scripts/check.mjs`, `scripts/mutation-check.mjs`, `.github/workflows/ci.yml`, the test suite (`tests/*`), this `README.md`, and automated browser/mutation/fuzz verification scripts (including multi-round adversarial review subagents that surfaced and verified fixes for `fail → worse fail`, `100 × 200` performance, `print.ts`, Unicode formatting, JSON nesting safety, `main.ts` state sync, and modal focus trapping). The project blueprint and research notes (`pattern-witness-structure.md`, `pattern-witness-research.md`) and initial core scaffolding (`src/core/model.ts`, `parse.ts`, `trace.ts`, `check.ts`, `package.json`, `tsconfig.json`) were present in the repository at the start of the session; a TypeScript narrowing fix was applied to `src/core/check.ts` and strict ASCII whitespace parsing plus Unicode property formatting were applied to `src/core/parse.ts`. All reported test counts, timings, mutation results, and browser checks were executed directly against the code in this repository.
