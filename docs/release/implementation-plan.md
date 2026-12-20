# Pattern Witness — Competition Release Implementation Plan

## 1. Release Metadata & Schedule

- **Competition**: Code Olympics Winter 2026 — Precision
- **Deadline**: `2026-12-21T18:00:00Z` (December 21, 2026 at 11:30 PM IST)
- **Feature Freeze Target**: `2026-12-21T12:00:00Z`
- **Baseline Inspection UTC**: `2026-12-20T09:25:31Z` (Plan authored: `2026-12-20T09:27:34Z`)
- **Repository**: `C:\Users\LAKSHYA VARSHNEY\Onedrive\documents\My-code\pattern-witness`
- **Branch & Tracking**: `* main 4376408 [origin/main] Allow subpixel rounding in ruler check`
- **Recent Commits (`git log -n 5 --oneline`)**:
  - `4376408` Allow subpixel rounding in ruler check
  - `457a30b` Fix stitch review interactions
  - `0fb6749` Update README and mutation check for chart-first workflow
  - `bf49ba8` Polish sticky chart, verdict cards, and aligned ruler
  - `7dc4cec` Add aligned physical ruler to baseline comparison
- **Environment**: Node `v22.14.0`, npm `11.19.0`, Chromium `161.0.8219.4` (via Playwright Core)
- **Git Author Policy**: `Lakshya Varshney <gq0396@myamu.ac.in>`; short descriptive local commits without `Co-authored-by` trailers; no remote push, publish, deploy, or form submission.

---

## 2. Protected Working Tree Inventory & Preservation Rules

The local workspace contains user modifications and untracked toolkit files that must be preserved verbatim across all phases:

- **7 Modified Tracked Files**:
  1. `.github/workflows/ci.yml` — switches CI check step to `npm run verify`
  2. `.gitignore` — ignores `graphify-out/` and `.venv-graphify/`
  3. `README.md` — appends local harness/contributor documentation lines at lines 130–135
  4. `package-lock.json` — lockfile entries for local lint/rule-check devDependencies
  5. `package.json` — adds `lint`, `lint:typed`, `typecheck`, `verify:rules`, `verify` scripts and ESLint devDependencies
  6. `scripts/browser-check.mjs` — blocks and asserts zero external/third-party browser requests in the top context setup
  7. `src/core/io.ts` — fixes regex character-class escape lint in `inspectJsonStructure`
- **Untracked Vibe Coding Toolkit Files**:
  - `.agents/`, `.claude/`, `.codex/`, `.graphifyignore`, `.mcp.json`, `AGENTS.md`, `CLAUDE.md`, `PRODUCT.md`, `RTK.md`, `docs/architecture.md`, `docs/design.md`, `docs/onboarding.md`, `docs/quality.md`, `docs/setup.md`, `eslint-rules/`, `eslint.config.mjs`, `eslint.typed.config.mjs`, `scripts/verify-quality-rules.mjs`, `skills-lock.json`
- **Preservation Rules**:
  - Never run `git stash`, `git reset`, `git checkout --`, or broad `git add -A` / `git add .` that would drop or sweep protected changes into commits.
  - Never modify `src/core/io.ts`, `package.json`, `package-lock.json`, `.github/workflows/ci.yml`, or `.gitignore`.
  - When modifying `README.md` (Phase C/D) or `scripts/browser-check.mjs` (Phase C/D), preserve existing user hunks verbatim, keep a clean context buffer above `README.md` lines 130–135, and stage selectively after inspecting `git diff --cached`.
  - On `README.md` and `scripts/browser-check.mjs`, ensure any new Playwright browser contexts created in `scripts/browser-check.mjs` attach their own external-request block/check so clean-checkout verification passes independently of unstaged user hunks.

---

## 3. Tracked Revision (`4376408`) vs. Local Configuration & Observed Baseline

### Script & Configuration Differences (`4376408` vs. local `package.json`)
- **Tracked `4376408` (`origin/main`) scripts**: `dev`, `test`, `check`, `verify:browser`, `verify:mutations`, `build` (`tsc --noEmit && vite build`), `preview`.
- **Local modified `package.json` additions**: adds `lint`, `lint:typed`, `typecheck`, `verify:rules`, and `verify` (`npm run lint && npm run lint:typed && npm run verify:rules && npm test && npm run build`), plus devDependencies `@eslint/js` (`9.39.4`), `eslint` (`9.39.5`), and `typescript-eslint` (`8.76.0`), and adjusts `build` to `npm run typecheck && vite build`.

### Observed Baseline Results (before any product code edits)
- `npm run verify`: **Passed (exit 0)**
  - `lint` and `lint:typed`: 0 errors, 3 `quality/max-lines` warnings (`src/core/repair.ts` 497 lines, `src/main.ts` 1065 lines, `src/ui/state.ts` 518 lines).
  - `verify:rules`: `quality/max-lines: ok`, `quality/no-direct-console: ok`, `quality/no-direct-data-access: ok`.
  - `npm test`: `14` test files passed, `112` tests passed.
  - `npm run build`: `tsc --noEmit` + `vite build` succeeded (42 modules transformed into `dist/`).
- `npm run verify:browser`: **Passed (exit 0)**
  - `16/16` browser check groups passed in Chromium `161.0.8219.4` (including `100x200` excerpt load 198 ms, edit 22 ms, undo 133 ms, mobile 390px/320px, and subpath hosting).
- `npm run verify:mutations`: **Passed (exit 0)**
  - `21/21` isolated mutations caught against the `112` baseline tests.
- `npm ci`: **Deferred to clean-checkout verification (Phase E)**
  - Reason: `package-lock.json` and `package.json` carry protected local modifications relative to `4376408`. Running `npm ci` directly in the dirty working tree risks mutating or conflicting with protected local workspace state; `npm ci` will be verified in a fresh isolated clone/worktree of the final tracked commit during Phase E.

---

## 4. Phased Implementation Plan & Feature Checklist

### Phase A — Baseline, Working Tree Protection, and Persistent Plan
- **Goal**: Establish verified baseline metrics, document protected working tree boundaries, and create durable plan and progress tracking before editing any product code.
- **Owned Files**: `docs/release/implementation-plan.md`, `docs/release/progress.md`.
- **Architecture & Constraints**: Zero changes to product code, tests, or protected files.

### Phase B — Portable Intent Test Core and CLI (`pattern-witness-intent-test`)
- **Goal**: Deliver pure core v1 envelope validation and recomputed replay (`src/core/intent-test.ts`) plus CLI support (`scripts/check.mjs --intent [--json]`) and hand-derived fixtures.
- **Dependencies**: Phase A complete.
- **Owned Files**:
  - Create: `src/core/intent-test.ts` (< 350 lines), `examples/intent-test-2-and-7.json`, `examples/intent-test-mismatch-3-6.json`, `examples/intent-test-unavailable-inc3.json`, `examples/intent-test-invalid-duplicate-key.json`, `tests/intent-test.test.ts`.
  - Modify: `scripts/check.mjs`, `tests/cli.test.ts`, `tests/state.test.ts`.
  - Forbidden: `src/core/io.ts`, `src/core/witness-file.ts`.
- **Checklist**:
  - [ ] `B1`: Pure core `pattern-witness-intent-test` v1 schema, raw JSON token scanner (pre-reserialization guard for duplicate/escaped keys, forbidden keys, depth > 32, strict positive integer number tokens), bounds (`256 KiB` / `262,144` chars), and no stored verdicts.
  - [ ] `B2`: Recomputed replay (`replayIntentTest`), export gating (`buildIntentTestEnvelope` allowing verified mismatches, rejecting stopped/unsupported/invalid), `formatIntentTestReport`, and `isIntentTestEnvelope`.
  - [ ] `B3`: CLI `scripts/check.mjs --intent [--json]` with bounded stream byte counting, fatal UTF-8 (`ignoreBOM: true`), flag conflict checks (exit `2`), and exit codes `0` (match + clean), `1` (mismatch or other findings), `2` (invalid input/args or unavailable).
  - [ ] `B4`: Hand-derived fixtures (`examples/intent-test-*.json`), unit tests (`tests/intent-test.test.ts` including characterization of `parsePatternJson` / `parseWitnessCaseJson`), CLI fresh-Node file/stdin tests (`tests/cli.test.ts`), and `tests/state.test.ts` fixture scan update.

### Phase C — Browser Intent Flow, Import Hardening, README, Playwright & Mutations
- **Goal**: Add unobtrusive Save/Open Intent Test workflow with preview-before-load, explicit load as one undoable state transition, bounded async UTF-8 import hardening across all file channels, guided `[2, 7] -> [3, 6]` mismatch action, updated `README.md` with production screenshots and walkthroughs, Playwright browser verification, and new-boundary mutations.
- **Dependencies**: Phase B verified green.
- **Owned Files**:
  - Create: `src/ui/file-import.ts` (< 120 lines), `src/ui/intent-test.ts` (< 250 lines), `tests/file-import.test.ts`, `tests/intent-ui.test.ts`, plus production layout screenshots in `docs/screenshots/`.
  - Modify: `src/ui/expected-increases.ts`, `src/ui/expected-state.ts`, `src/ui/state.ts`, `src/main.ts`, `src/styles.css`, `README.md`, `scripts/browser-check.mjs`, `scripts/mutation-check.mjs`.
- **Checklist**:
  - [ ] `C1`: Bounded fatal UTF-8 file reader and epoch-guarded async import channel (`src/ui/file-import.ts`), harmonizing `witness-file`, `json-file`, and `intent-file` handlers against size limits, malformed UTF-8, and stale async race completions.
  - [ ] `C2`: Browser Save/Open Intent Test UI (`src/ui/intent-test.ts`, `src/ui/expected-increases.ts`, `src/ui/state.ts`) with preview-before-load, explicit load only for `match`/`mismatch` (refusing `unavailable`), single-step undo restoring `pattern`/`rowIds`/`expectedIncreases`, documented baseline-clearing policy, and cancel/error/late-completion draft preservation.
  - [ ] `C3`: Explicit guided same-count mismatch action (`[2, 7] -> [3, 6]`), verifying count/mirror pass, physical-only missing markers, and written `inc` + physical stitch unexpected links, with accessible keyboard focus, text+symbol badges, and zero horizontal overflow (`1440x900`, `390x844`, `320px`).
  - [ ] `C4`: `README.md` updates (Precision context, production screenshots, canonical commands, clean local setup, CLI exit codes `0`/`1`/`2` and stderr/stdout diagnosis, supported/unsupported scope, measured verification, AI assistance, 1-minute path, downstream marker walkthrough, intact blocked repair fixture) preserving user lines 130–135 verbatim.
  - [ ] `C5`: Expanded `scripts/browser-check.mjs` (fresh-context checks, delayed async race test, RTL, mobile overflow, zero 3rd-party requests on new contexts) and `scripts/mutation-check.mjs` (mutations on `src/core/intent-test.ts`).

### Phase D — Bounded Alternative Search (Optional, Only After Green Phase C & Before `12:00 UTC` Freeze)
- **Goal**: Add read-only `"Find another passing placement"` active-row inspection for narrow bounded 2-`inc` rules without modifying draft, baseline, undo stack, or Rule Lab semantics.
- **Dependencies**: Phase C completely green and sufficient time remaining before `2026-12-21T12:00:00Z`.
- **Owned Files**:
  - Create: `src/core/placement-alternatives.ts` (< 250 lines), `src/ui/placement-alternatives.ts` (< 200 lines), `tests/placement-alternatives.test.ts`.
  - Modify: active-row inspection UI (`src/ui/chart.ts` / `src/ui/expected-increases.ts` / `src/ui/results.ts`), `src/ui/state.ts`, `src/main.ts`, `src/styles.css`, `scripts/browser-check.mjs`, `scripts/mutation-check.mjs`, `README.md`.
- **Checklist**:
  - [ ] `D1`: Pure bounded enumerator (`src/core/placement-alternatives.ts`) reusing `formatTwoIncRow` and `checkPattern`, scoped to width `2..24`, exactly two `inc` + `sc`, mirror (with active primary gap) and/or exact-edge widening, no `edgeDec`/`singleEdge`, passing current row checks, max `276` pairs, physical-order enumeration excluding original `[origA, origB]`.
  - [ ] `D2`: Read-only UI preview (`src/ui/placement-alternatives.ts`) cleared on edit/load/undo/row switch without mutating draft, baseline, or history.
  - [ ] `D3`: Independent brute-force oracle tests across widths `2..10`, exact edge cases (`[2, 7]` -> 3 alternatives, mirror+edge `[1, 8]` -> 0, RTL, width 24 cap 276, unsupported cases) plus browser/mutation checks.

### Phase E — Performance Benchmarks, Clean-Checkout Verification, Review & Handoff
- **Goal**: Validate final tracked commit from an isolated clean checkout, record 20-repeat benchmarks, perform independent read-only review, and prepare release notes and owner publication checklist.
- **Dependencies**: Phases B and C (and D if shipped) complete and committed locally before freeze.
- **Owned Files**: `docs/release/release-notes.md`, `docs/release/review-log.md`, updates to `docs/release/progress.md`.
- **Checklist**:
  - [ ] `E1`: 20-repeat benchmarks (throwaway scratch runner, never committed) on `dist/` at `1440x900` for ordinary 8-stitch edit (`p95 <= 150 ms` target), `100x200` load/edit/undo (`<= 20%` regression check), and width-24 alternative search if shipped (`p95 <= 250 ms` target).
  - [ ] `E2`: Isolated clean-checkout verification (`npm ci`, `npm run verify`, `npm run verify:browser`, `npm run verify:mutations`, CLI exit `0`/`1`/`2`, `npm run preview` root and `/pattern-witness/` subpath checks).
  - [ ] `E3`: Independent read-only review log (`docs/release/review-log.md`) covering schema, state transitions, checker semantics, accessibility, browser behavior, findings, fixes, and residual risk (noting human hand-trace review status honestly).
  - [ ] `E4`: Release notes and owner pre-submission checklist (`docs/release/release-notes.md`) ready ahead of `2026-12-21T18:00:00Z`.

---

## 5. Deferred Backlog (Post-Competition)

The following items are explicitly excluded from this release to preserve checker soundness, small scope, and schedule reliability:

| Item | Reason for Deferment |
| --- | --- |
| Backend storage, accounts, or telemetry | Violates account-free local-only architecture and competition scope constraints. |
| New runtime dependencies or AI/NL pattern parsing | Increases bundle risk and supply-chain surface; out of scope for deterministic flat-crochet verification. |
| Multi-row intent test contracts | Deferred beyond competition to keep v1 `pattern-witness-intent-test` single-row physical target unambiguous. |
| Mixed shaping footprints, general solver expansion, or 3D rendering | Requires new topological/geometric semantics outside verified flat-row mirror/edge rules. |
| Web Workers, persistent caches, or external tool integrations | Unnecessary complexity given current sub-200 ms `100x200` browser performance. |


---

## Next Release Extension (Baseline `6e451b6`, UTC `2026-12-20T14:29:28Z`)

- **Goal**: (1) Replay passing placement alternatives through the full excerpt with candidate source linking and v1 witness export, (2) opt-in 30-second judge challenge on the reviewed 2-row marker-loss swatch, (3) portable multi-row `pattern-witness-intent-test` v2 (`targets` array) in core, CLI, and browser.
- **Deadline / Freeze**: `2026-12-21T18:00:00Z` / feature freeze `2026-12-21T12:00:00Z`.
- **Verified Baseline on `6e451b6`**: `npm run verify` exit `0` (`0` errors, 3 pre-existing `max-lines` warnings, `verify:rules` ok, `138/138` tests in `18` files, `vite build` 47 modules); `npm run verify:browser` exit `0` (`20/20` Chromium `161.0.8219.4` checks; `100x200`: load `244 ms`, edit `26 ms`, undo `142 ms`).
- **Protected files**: Same 7 unstaged tracked files (`1481 insertions(+), 13 deletions(-)`) and untracked Vibe Coding Toolkit files preserved byte-for-byte.
- **Pass/Fail Criteria**:
  - **Phase B**: Reuses `checkPattern`, `compareReports`, `buildFocusedWitnessCase`, and `serializeWitnessCase`; preserves existing `findPassingAlternatives` and `suggestRepair`; exact match on reviewed 2-row fixture (`[1, 8]` no regression; `[3, 6]` and `[4, 5]` consume secondary marker origin foundation gap `6`, shifted `7 -> 8`, Row 2 `dec` instr `#2` physical `8–9`, counts `10, 9`, mirror `pass`); pre-existing findings separated from new regressions; read-only preview leaves draft, intent targets, baseline, and undo stack untouched; witness export replays identically in fresh browser and exits `1` in CLI.
  - **Phase C**: Opt-in challenge in Judge tour; computes every verdict dynamically from Phase B replay; keyboard-operable, `320px` reflow clean, grayscale-legible, timed run recorded accurately without human-usability extrapolation.
  - **Phase D**: `pattern-witness-intent-test` v2 (`targets` 2..100 unique ascending rows) with v1 coexistence, strict raw JSON scanner validation (escaped duplicate keys, cross-version rejection, BOM rejection, 256 KiB / 262,144 chars), single-trace per-target replay (`match` / `mismatch` / `unavailable`), CLI exit precedence `2 > 1 > 0`, browser `Save all targets` + unified `Open Intent Test` + single undoable load + width-change invalidation.
  - **Phase E**: Clean-checkout `npm ci`, `npm test`, `npm run build`, `npm run verify:browser`, `npm run verify:mutations` (with new mutants for downstream marker loss and ignoring a later v2 target), `npm run preview`, max-size benchmarks, read-only review, and README/release-notes update.
