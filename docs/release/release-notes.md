# Pattern Witness — Competition Release Notes

- **Competition**: Code Olympics Winter 2026 — Precision
- **Submission Deadline**: `2026-12-21T18:00:00Z` (December 21, 2026 at 11:30 PM IST)
- **Feature Freeze**: `2026-12-21T12:00:00Z`
- **Branch**: `main`
- **Commit Lineage**:
  - `4376408` — Pre-release baseline (`Allow subpixel rounding in ruler check`)
  - `b75e18e` — Phase A: release implementation plan & progress log
  - `6fea8f3` — Phase B: `pattern-witness-intent-test` v1 core schema, recomputed replay, CLI `--intent [--json]`, fixtures, and unit/CLI tests
  - `de4b116` — Phase C: browser Save/Open Intent Test preview-before-load workflow, bounded UTF-8/epoch-guarded file import, guided `[2, 7] -> [3, 6]` mismatch demo, screenshots, README, Playwright & mutation tests
  - `d85b3fb` — Phase D: bounded read-only alternative placement search (`Find another passing placement`, widths `2–24`, `276`-pair cap), independent brute-force oracle, browser & mutation checks
  - `fe97c5c` — Gate 2 repair & prior verified code commit: standalone `intentExternalOrigin` helper in `scripts/browser-check.mjs`, exact-byte/BOM preservation in auto-detected `scripts/check.mjs` + 2 regression tests in `tests/cli.test.ts`, and `quality/max-lines` trim (`340` lines) in `src/core/intent-test.ts`
  - `686972d` — Prior Phase E release docs (`docs/release/review-log.md`, `docs/release/release-notes.md`, `docs/release/progress.md`, `README.md`)
  - `6e451b6` — Intent history & file import fixes (`Fix intent history and file imports`)
  - `0008dc3` — **Final verified code commit** (`Add alternative replay, judge challenge, and Intent Test v2`): downstream alternative replay + `pattern-witness-case` v1 witness export, opt-in 30s judge challenge, and portable multi-row `pattern-witness-intent-test` v2 (core, CLI, browser, fixtures, tests, mutations)
  - Extension release docs commit (follows `0008dc3` on `main`): `docs/release/implementation-plan.md`, `docs/release/progress.md`, `docs/release/release-notes.md`, and `README.md`

---

## 1. Summary of Release Capabilities

1. **Portable Intent Tests (`pattern-witness-intent-test` v1)**:
   - Strict RFC 8259 raw JSON token scanner (`src/core/intent-test.ts`) rejecting duplicate/escaped keys, forbidden keys, depth > 32, extra fields, non-integer/unsafe numeric tokens, leading UTF-8 BOM, > 262,144 chars, and > 256 KiB raw bytes with zero stored verdicts.
   - Recomputed replay (`replayIntentTest`) surfacing explicit `unavailable` codes (`stopped`, `missing-row`, `width-mismatch`, `unsupported-op`), physical-only `missing` positions, and source-linked `unexpectedRefs`.
   - CLI support via `node scripts/check.mjs <path|-> [--intent] [--json]` with deterministic exit codes `0` (clean match), `1` (mismatch or other findings), and `2` (unavailable, invalid JSON/schema/UTF-8/BOM/size, or conflicting flags), plus clean `--json` stdout vs. `stderr` diagnostics.
2. **Browser Save/Open Intent Test & Import Hardening**:
   - Preview-before-load workflow (`src/ui/intent-test.ts`) allowing explicit **Load Intent Test** only on `match`/`mismatch` (disabled for invalid/unavailable files) as a single undoable step that clears any pinned baseline while preserving draft, baseline, and history on cancel, error, or late async completion.
   - Harmonized `ImportGuard` + `draftEpoch` + bounded fatal UTF-8 (`ignoreBOM: true`) reader (`src/ui/file-import.ts`) across `intent-file`, `witness-file`, and `json-file` inputs.
   - Guided `[2, 7] -> [3, 6]` mismatch action demonstrating unchanged count/mirror pass alongside missing vs. unexpected increase attribution.
3. **Bounded Alternative Placement Search (`Find another passing placement`)**:
   - Read-only active-row inspection (`src/core/placement-alternatives.ts`, `src/ui/placement-alternatives.ts`) across widths `2–24` (two `inc` + `sc`, mirror/edge rules, no `edgeDec`/`singleEdge`, current row passing, max `276` physical-order pairs excluding the original pair).
   - Read-only chart and detail preview cleared on edit/load/undo/row switch without mutating draft, pinned baseline, or undo history.

---

## 2. Preserved Local Working Tree State (Excluded from Commits)

The following pre-existing local workspace entries were intentionally left unstaged and excluded from all commits:
- **7 modified tracked files**: `.github/workflows/ci.yml`, `.gitignore`, `README.md` (local contributor/harness lines 146–152), `package-lock.json`, `package.json`, `scripts/browser-check.mjs` (top-level external-origin block hunk lines 12–30), `src/core/io.ts`.
- **Untracked Vibe Coding Toolkit entries**: `.agents/`, `.claude/`, `.codex/`, `.graphifyignore`, `.mcp.json`, `AGENTS.md`, `CLAUDE.md`, `PRODUCT.md`, `RTK.md`, `docs/architecture.md`, `docs/design.md`, `docs/onboarding.md`, `docs/quality.md`, `docs/setup.md`, `eslint-rules/`, `eslint.config.mjs`, `eslint.typed.config.mjs`, `scripts/verify-quality-rules.mjs`, `skills-lock.json`.

---

## 3. Observed Verification Results (`fe97c5c`)

### Isolated Clean Checkout of `fe97c5c`
- `npm ci`: exit `0` (`46` packages added, `0` vulnerabilities).
- `npm test`: exit `0` (`18` test files, `138` tests passed, including `6` in `tests/cli.test.ts`).
- `npm run build` (`tsc --noEmit && vite build`): exit `0`, `47` modules transformed (`dist/index.html` 0.78 kB, `dist/assets/index-SnZbhvpb.css` 42.59 kB, `dist/assets/index-DqJR9Oiz.js` 207.06 kB).
- `npm run verify:browser`: exit `0`, `20/20` `PASS` checks in Chromium `161.0.8219.4` (including `1440×900`, `390×844`, `320×844`, subpath hosting, and zero third-party requests).
- `npm run verify:mutations`: exit `0`, `29/29` isolated mutations caught against `138` baseline tests.
- CLI exit-path probes (`node scripts/check.mjs`):
  - `examples/intent-test-2-and-7.json` (`--intent`, `--intent --json`, and auto-detect): exit `0` (`MATCH`)
  - `examples/intent-test-mismatch-3-6.json` (`--intent`, `--intent --json`): exit `1` (`MISMATCH`)
  - `examples/intent-test-unavailable-inc3.json` (`--intent`, `--intent --json`): exit `2` (`UNAVAILABLE [unsupported-op]`)
  - `examples/intent-test-invalid-duplicate-key.json --intent --json`: exit `2`, `stdout` empty, `stderr` `Duplicate JSON field "row".`
  - `examples/downstream-marker-loss.json --repair --json`: exit `1` (`repair.status = "blocked"`)
  - `examples/safe-repair-3-and-7.json --repair --json`: exit `1` (`repair.status = "safe"`)
- Vite `preview` inspection (`dist/`): verified on both root `/` and subpath `/pattern-witness/` with zero console/page/request/HTTP errors and zero third-party requests.

### Local Workspace Verification (`npm run verify`)
- `npm run verify`: exit `0` (`lint` and `lint:typed`: `0` errors and `3` pre-existing `quality/max-lines` warnings on `src/core/repair.ts`, `src/main.ts`, `src/ui/state.ts`; `verify:rules`: all 3 rules `ok`; `npm test`: `138/138`; `npm run build`: `47` modules).

---

## 4. 20-Repeat Performance Benchmarks (`4376408` vs. `fe97c5c`)

- **Environment**: `Windows_NT 10.0.26300` (`win32 x64`), `Intel(R) Core(TM) Ultra 7 155H` (`22` logical cores), `15.5 GiB` RAM, Node `v22.14.0`, Chromium `161.0.8219.4` (`1440×900`, `serviceWorkers: 'block'`), Vite `preview` serving production `dist/`.
- **Protocol**: Uncontended sequential runs per commit, `3` warmups + `N = 20` timed iterations (`performance.now()`), median `(sorted[9] + sorted[10]) / 2`, nearest-rank p95 `sorted[18]`.

| Benchmark | Commit | Min (ms) | Median (ms) | p95 (ms) | Max (ms) | Mean (ms) | Target / Delta | Verdict |
|---|---|---:|---:|---:|---:|---:|---|---|
| Ordinary 8-st edit | `4376408` | 8.19 | 8.92 | 12.16 | 22.48 | 9.82 | — | — |
| Ordinary 8-st edit | `fe97c5c` | 8.05 | 9.62 | 11.14 | 11.27 | 9.71 | `p95 <= 150 ms`; p95 `-8.39%` | PASS |
| 100×200 load | `4376408` | 78.11 | 84.90 | 95.82 | 110.56 | 86.91 | — | — |
| 100×200 load | `fe97c5c` | 79.66 | 85.91 | 103.20 | 103.74 | 88.74 | median `+1.19%`, p95 `+7.70%` (`<= 20%`) | PASS |
| 100×200 edit | `4376408` | 9.67 | 11.10 | 12.45 | 15.86 | 11.32 | — | — |
| 100×200 edit | `fe97c5c` | 10.37 | 11.74 | 12.83 | 13.07 | 11.75 | median `+5.77%`, p95 `+3.05%` (`<= 20%`) | PASS |
| 100×200 undo | `4376408` | 79.72 | 85.83 | 104.07 | 121.82 | 90.68 | — | — |
| 100×200 undo | `fe97c5c` | 82.07 | 89.33 | 105.27 | 110.35 | 92.74 | median `+4.08%`, p95 `+1.15%` (`<= 20%`) | PASS |
| Width-24 alternatives | `fe97c5c` | 35.32 | 36.48 | 37.81 | 39.73 | 36.60 | `p95 <= 250 ms` | PASS |

---

## 5. Known Limitations & Deferred Scope

- **Human blind review pending**: `docs/review/blind-worksheet.md` and `docs/review/answer-key.md` remain awaiting an independent human crocheter review.
- **Designer trial unmeasured**: No formal designer or tech-editor usability/time-savings trial has been run.
- **Notation & intent scope**: Strictly covers flat single-crochet excerpts (`sc`, `inc`, `inc3`, `dec`, uncounted turning chains); intent tests and bounded alternative search cover ordinary `inc` + `sc` rows (`inc3`/`dec` marked `unavailable` or unsupported).
- **Size & link ceilings**: Excerpts up to `100` rows × `200` stitches, JSON up to `262,144` chars / `256 KiB` files, share links up to `65,536` chars.
- **Deferred**: Backend/accounts/telemetry, new runtime dependencies, multi-row intent contracts, mixed shaping footprints, and 3D/round crochet notation.

---

## 6. Runnable Artifact

- **Production static bundle**: `dist/` at the repository root, built with Vite relative base (`./`), requiring no account, backend, API keys, or external network access.

---

## 7. Next Release Extension (`0008dc3`, on top of `6e451b6`)

### New Capabilities
1. **Full-excerpt replay of passing placement alternatives** (`src/core/alternative-replay.ts`, `src/ui/alternative-replay.ts`, `examples/two-row-alt-marker-loss.json`): Reuses `checkPattern`, `compareReports`, `buildFocusedWitnessCase`, and `serializeWitnessCase` without changing `findPassingAlternatives` or `suggestRepair`. Distinguishes shifted surviving markers from newly consumed markers and pre-existing findings from new regressions, renders candidate-only downstream rows read-only, preserves draft/intent/baseline/undo stack, and exports `pattern-witness-case` v1 witness cases on regressions.
2. **Opt-in 30-second marker-loss judge challenge** (`src/ui/marker-challenge.ts`): Reachable via **Judge tour** → **30s marker-loss challenge**. Computes every outcome dynamically from Phase B replay (`[1, 8]` clean; `[3, 6]` and `[4, 5]` keep counts `10, 9` and mirror `pass` yet shift origin gap `6` from `7 → 8`, consumed by Row 2 `dec` instr `#2` at physical `8–9`). Keyboard-operable, fits `320 CSS px`, grayscale-legible, and keeps the draft unchanged until explicit load.
3. **Portable multi-row Intent Tests (`pattern-witness-intent-test` v2)** (`src/core/intent-test-v2.ts`, `scripts/check.mjs`, `src/ui/intent-test.ts`, `examples/intent-test-v2-*.json`): Strict `targets` array (`2..100` unique ascending rows) alongside unchanged v1 (`target`), `PatternInput`, and `pattern-witness-case` v1. Single-trace per-target evaluation (`match` / `mismatch` / `unavailable`), CLI exit precedence `2 > 1 > 0`, browser `Save all targets` (blocked if any target needs reconfirmation), unified `Open Intent Test`, and single undoable load clearing any pinned baseline.

### Clean-Checkout Verification (`0008dc3` via `git archive`)
- `npm ci`: exit `0` (`46` packages added, `0` vulnerabilities).
- `npm test`: exit `0` (`20` test files, `149` tests passed).
- `npm run build` (`tsc --noEmit && vite build`): exit `0`, `51` modules transformed (`dist/index.html` 0.78 kB, `dist/assets/index-DHUB6CHa.css` 44.98 kB, `dist/assets/index-5JztvWDr.js` 239.32 kB, built in `639 ms`).
- `npm run verify:browser`: exit `0`, **`23` `PASS` checks** in Chromium `161.0.8219.4` (including Phase B witness fresh reopen + CLI exit `1`, opt-in 30s challenge in `232 ms` automated run / `320px` overflow clean, Phase D v2 load/nav/Undo/Redo/width-block, and `100×200` load `218 ms` / edit `27 ms` / undo `104 ms`).
- `npm run verify:mutations`: exit `0`, **`31/31` isolated mutations caught** (including dropping new downstream marker-loss regressions in `src/core/alternative-replay.ts` and silently ignoring later targets in `src/core/intent-test-v2.ts`).
- CLI probes (`node scripts/check.mjs`): `intent-test-v2-multi-row.json --intent` exit `0` (`MATCH`); `intent-test-v2-mismatch.json --intent --json` exit `1`; `two-row-alt-marker-loss.json` exit `0`; `intent-test-2-and-7.json --intent` exit `0`; `intent-test-mismatch-3-6.json --intent --json` exit `1`; `intent-test-unavailable-inc3.json --intent --json` exit `2`; `intent-test-invalid-duplicate-key.json --intent --json` exit `2` (`stderr`: `Duplicate JSON field "row".`).
- Vite `preview` smoke on `dist/`: root `/` and subpath `/pattern-witness/` both returned HTTP `200` with zero console/page/third-party errors.
- Node `v22.14.0` max-size core benchmarks (`3` warmups + `N = 20`, Intel Core Ultra 7 155H, 22 logical cores, 15.5 GiB RAM, `Windows_NT 10.0.26300`):
  - Width-24 × 100-row alternative replay (11 candidates): median `23.10 ms`, p95 `27.04 ms`, min `19.22 ms`, max `33.26 ms`.
  - `100×200` Intent Test v2 replay (3 targets): median `10.60 ms`, p95 `11.22 ms`, min `9.19 ms`, max `11.52 ms`.

---

## 8. Owner Publication Checklist (Pre-Submission)

- [ ] Review all public-facing files (`README.md`, `docs/release/release-notes.md`, `docs/release/review-log.md`, `docs/release/progress.md`), `git log`, and `git status` to confirm zero secrets, personal caches, or unintended local machine details before pushing.
- [ ] Explicitly authorize and push the final `main` commit SHA (containing Phase E release docs) to `origin/main` (keeping the 7 protected modified tracked files and untracked local toolkit files out of Git).
- [ ] Open the public GitHub repository anonymously in an incognito/private browser window to verify the intended `main` SHA, `README.md`, screenshots (`docs/screenshots/overview.png`, `docs/screenshots/intent-mismatch.png`), and links render cleanly.
- [ ] Verify the live static build / GitHub Pages link (and any demo video if included) in an incognito window with zero credentials required and zero third-party network requests.
- [ ] Run a final clean-checkout smoke verification (`npm ci && npm test && npm run build`) and CLI sample (`node scripts/check.mjs examples/intent-test-2-and-7.json --intent`) from a fresh clone of the pushed SHA.
- [ ] Submit the official entry form at `https://tally.so/r/YjOzrd` before `2026-12-21T18:00:00Z` (11:30 PM IST).
