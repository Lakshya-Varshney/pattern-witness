# Pattern Witness — Independent Release Review Log

- **Competition**: Code Olympics Winter 2026 — Precision
- **Review Date (UTC)**: `2026-12-20T13:52:10Z`
- **Commit Range Audited**: `4376408..fe97c5c`
  - Initial Gate 2 cold-start audit: `4376408..d85b3fb` (`b75e18e`, `6fea8f3`, `de4b116`, `d85b3fb`)
  - Gate 2 repair & re-verification commit: `fe97c5c`
- **Baseline Reference**: `4376408` (`Allow subpixel rounding in ruler check`)

---

## 1. Review Scope & Methodology

Independent cold-start reviews were conducted across Core/CLI, UI/Browser/Mutation/Docs, and empirical boundary probes without sharing context with the initial implementer session. All automated checks were re-executed after `fe97c5c` both in the local workspace (`npm run verify`) and in an isolated clean checkout of `fe97c5c` (`npm ci`, `npm test`, `npm run build`, `npm run verify:browser`, `npm run verify:mutations`, CLI exit-path probes, and `vite preview` on `/` and `/pattern-witness/`).

---

## 2. Coverage Summary

### 2.1 Schema & Format Compatibility
- **`pattern-witness-intent-test` v1 (`src/core/intent-test.ts`)**: Strictly requires `format: "pattern-witness-intent-test"`, numeric `version: 1`, `pattern`, and `target` (`row`, bound `inputWidth`, strictly ascending positive integer `increases` array) with zero stored verdicts.
- **Raw JSON token scanner (`inspectIntentJson`)**: Executes over raw RFC 8259 JSON before nested `parsePatternJson(JSON.stringify(parsed.pattern))` reserialization. Rejects duplicate keys including escaped forms (e.g., `"row"` and `"\u0072ow"`), forbidden prototype-pollution keys (`__proto__`, `constructor`, `prototype`), nesting depth > 32, extra fields, non-integer/fraction/exponent/leading-zero/boolean/unsafe numbers, comma strings, leading UTF-8 BOM (`\uFEFF`), `> 262,144` characters, and `> 256 KiB` raw bytes.
- **Format preservation**: `PatternInput`, `pattern-witness-case` v1, `src/core/io.ts`, and `src/core/witness-file.ts` remain untouched by the Phase B–D commits and pass characterization tests.

### 2.2 State Transitions & Import Concurrency
- **Intent workflow (`src/ui/intent-test.ts`, `src/ui/state.ts`)**: **Open Intent Test** validates and renders a preview before offering **Load Intent Test** (disabled for invalid or `unavailable` files). Loading via `loadIntentTestState` runs as a single undoable history step restoring `pattern`, `rowIds`, and `expectedIncreases`, and clears any pinned baseline (consistent with pattern/example load behavior).
- **Guided mismatch & error preservation**: `loadMismatchDemoState` loads `[2, 7] -> [3, 6]` cleanly. Canceling preview, invalid JSON/schema, invalid UTF-8/BOM, `unavailable` replays, and late async completions preserve the current draft, pinned baseline, and undo stack untouched.
- **Import guard (`src/ui/file-import.ts`)**: Harmonizes `intent-file`, `witness-file`, and `json-file` channels using bounded pre-read byte checks, fatal UTF-8 decoding (`ignoreBOM: true`), monotonic request token (`ImportGuard`), and `draftEpoch` cancellation.
- **Bounded alternative preview (`src/ui/placement-alternatives.ts`, `src/ui/state.ts`)**: Phase D `alternativePreview` is strictly read-only, leaves draft/baseline/undo untouched, and clears on edit, load, undo/redo, or row switch.

### 2.3 Checker Semantics & Independent Verification
- **Validation vs. replay separation (`parseIntentTestJson` vs. `replayIntentTest`)**: Valid envelopes with un-recomputable targets resolve cleanly to `unavailable` with explicit `code` (`stopped`, `missing-row`, `width-mismatch`, `unsupported-op`) and row metadata rather than schema errors.
- **Finding attribution**: `missing` expected increase positions highlight physical stitch positions only (without fabricating tokens), while `unexpectedRefs` retain written instruction numbers and input spans (`source`). `hasOtherFindings` propagates non-target row findings so CLI exit `0` only fires when both the intent target matches and all rows are clean.
- **Bounded alternative search (`src/core/placement-alternatives.ts`)**: Reuses `formatTwoIncRow` and `checkPattern` across widths `2..24` (exact two-`inc` + `sc`, mirror/edge rules, no `edgeDec`/`singleEdge`, active row passing), caps enumeration at `276` physical-order pairs excluding the original pair, and agrees with an independent brute-force oracle across widths `2..10`.

### 2.4 Accessibility, Browser & CLI Behavior
- **Accessibility & layout**: WCAG 2.2 keyboard navigation (`ArrowRight`/`Home`/tablist, `Enter`/`Escape`, focus restoration on dialog/preview close), `role="alert"` / `role="status"` announcements, text+symbol badges (`PASS`, `FAIL`, `MISSING`, `UNEXPECTED`), HTML escaping against XSS, and zero horizontal overflow at `1440×900`, `390×844`, and `320×844`.
- **Network & subpath isolation**: Zero third-party requests enforced and asserted across all Playwright browser contexts (primary, fresh witness, focused witness, and fresh intent contexts). Vite `preview` verified under both root `/` and `/pattern-witness/`.
- **CLI parity (`scripts/check.mjs`)**: Verified exit `0` (clean match), `1` (mismatch or other findings), and `2` (unavailable, invalid JSON/schema, UTF-8/BOM, > 256 KiB, flag conflicts), plus clean `--json` stdout vs. `stderr` separation across file and stdin (`-`).

---

## 3. Gate 2 Findings & Verified Resolutions (`fe97c5c`)

1. **`[BLOCKING]` `scripts/browser-check.mjs` (`d85b3fb`) — Clean-checkout `ReferenceError` in `intentCtx`**
   - **Finding**: Lines 684–686 inside `intentCtx` called `externalOrigin(...)`, which only existed in the protected unstaged top hunk (lines 18–22) and threw `ReferenceError: externalOrigin is not defined` in a clean checkout of `d85b3fb`.
   - **Fix (`fe97c5c`)**: Defined local `intentExpectedOrigin` and `intentExternalOrigin` directly above `await intentCtx.route(...)` without touching lines 1–50 of `scripts/browser-check.mjs`.
   - **Verification**: Clean checkout of `fe97c5c` passed `npm run verify:browser` (`20/20` checks in Chromium `161.0.8219.4`).

2. **`[BLOCKING / FAIL]` `scripts/check.mjs` (`6fea8f3`/`d85b3fb`) — Auto-detected intent BOM & 256 KiB byte boundary bypass**
   - **Finding**: When `--intent` was omitted, `scripts/check.mjs` decoded stdin/file bytes with default `new TextDecoder('utf-8', { fatal: true })`, stripping leading UTF-8 BOM (`0xEF 0xBB 0xBF`) before `isIntentTestEnvelope(raw)` and `runIntent(raw)` ran. That allowed BOM-prefixed intent files and `3 BOM + 262,142` (`262,145` total bytes) payloads to exit `0` instead of `2` in auto-detect mode.
   - **Fix (`fe97c5c`)**: Preserved legacy `raw` decoding for `PatternInput` and `--witness` compatibility while also retaining `buf`, `rawByteLength = buf.byteLength`, and `rawExact = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf)`. Both `--intent` and auto-detected intent branches now pass `(rawExact, rawByteLength)` to `runIntent`, enforcing `byteLength > MAX_INTENT_TEST_BYTES` and BOM rejection (`exit 2`). Added 2 CLI regression tests (file + stdin) in `tests/cli.test.ts`.
   - **Verification**: `tests/cli.test.ts` (`6/6` passed) and direct CLI probes on `fe97c5c` confirmed exit `2` with `UTF-8 BOM` / `256 KiB` stderr diagnostics.

3. **`[NON-BLOCKING]` `src/core/intent-test.ts` (`6fea8f3`) — `quality/max-lines` lint budget exceeded**
   - **Finding**: `src/core/intent-test.ts` stood at `355` lines, triggering a `quality/max-lines` (`350`) warning.
   - **Fix (`fe97c5c`)**: Condensed `POSITIVE_INT_PATHS` and two multi-line return object literals, bringing `src/core/intent-test.ts` to `340` lines while preserving all 5 `scripts/mutation-check.mjs` target lines verbatim.
   - **Verification**: `npm run lint` and `npm run lint:typed` report `0` errors and `0` warnings on `src/core/intent-test.ts`; `npm run verify:mutations` catches `29/29` mutations.

---

## 4. Post-Fix Verification Outcome (`fe97c5c`)

- Both independent review tracks (Core/CLI and UI/Browser/Mutation/Docs) returned **PASS** on `fe97c5c`.
- **Clean-checkout `fe97c5c` checks**: `npm ci` (`46` packages, `0` vulnerabilities), `npm test` (`18` files, `138` tests), `npm run build` (`47` modules), `npm run verify:browser` (`20/20` Chromium `161.0.8219.4`), `npm run verify:mutations` (`29/29` caught), CLI `0`/`1`/`2` & `--json` probes, and Vite `preview` on `/` and `/pattern-witness/` all passed.
- **Local workspace `npm run verify`**: Passed (`0` errors; `3` pre-existing `quality/max-lines` warnings in `src/core/repair.ts`, `src/main.ts`, `src/ui/state.ts`).

---

## 5. Residual Risks & Honest Disclaimers

- **Human blind hand-trace review**: Remains **pending** (`docs/review/blind-worksheet.md` and `docs/review/answer-key.md` kept separate; no independent human crocheter review was completed during this release window).
- **Designer workflow evaluation**: Remains **unmeasured** (no formal usability or time-savings trial with pattern designers/tech editors was run).
- **Scope boundaries**: Multi-row intent contracts, mixed shaping footprints (`inc3`/`dec` within intent targets or bounded alternative search), and non-single-crochet/circular/counted-chain notation remain outside v1 scope and deferred post-event.
- **Working tree hygiene**: 7 tracked files with local harness/preservation edits and the untracked local Vibe Coding Toolkit directories/files remain intentionally unstaged outside tracked commits.

## 6. Follow-up on the release candidate

The separate browser rehearsal on `686972d` reproduced three issues that the original suite missed. Undo restored the pattern while retaining an imported target. A pending witness read could replace the draft and dismiss a newer Intent Test preview. A leading UTF-8 BOM prevented legacy browser uploads that the CLI accepted.

The fixes make an Intent Test load restore its target, editor fields, and selected row with the pattern on Undo and Redo. File controls share a single latest read, with cancellation scoped to its control. Fatal UTF-8 decoding strips a leading BOM for legacy pattern and witness uploads and preserves it for Intent Test validation. The unit and production browser suites exercise these cases.

## 7. Follow-up on the extension candidate

Codex reproduced four browser issues on `810150d` and added regression coverage. Mixed v2 previews display every target but only allow loading when all targets are available. Save all reports the row with unconfirmed or invalid input, including rows without a previous saved target. Alternative replay compares marker positions by origin so a consumed marker does not appear as an output shift. The opt-in challenge uses its own read-only preview even while the current draft cannot be traced.
