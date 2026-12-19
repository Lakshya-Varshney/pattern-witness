# Pattern Witness

**Code Olympics Winter 2026 · Precision**

Pattern Witness checks where shaping occurs in a flat single-crochet excerpt. An author declares the placement rule, and the checker traces stitches through turns. A proposed repair keeps the stitch count and is replayed from the foundation before it can be applied. The browser app runs locally with no account, backend or external CDN. [Official Precision brief](https://codeolympics.com/winter-2026/brief/#precision)

![Default workspace showing eight input stitches with increases at 2 and 7](docs/screenshots/overview.png)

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

The build is in `dist/`. Serve that directory with a static HTTP server to use it on another machine or under a path such as `/pattern-witness/`.

## One-minute judge demo

1. Open **Switch rule (2 & 7)**. From eight input stitches, increases at 2 and 7 produce **ten** and pass mirror shaping around gap 4. Click **Switch to exact-edge**. The same instructions still produce **ten**, and exact-edge widening fails. Click an interior increase finding to link the physical stitch and the written `inc`.
2. Open **Compare a manual edit**, click **Pin baseline**, then replace row 1 with `sc inc 5sc inc`. Counts stay **10, 8, and 10**. The panel shows row 1's output marker moving from **8 to 7** and identifies row 2's `2dec` as the first new consequence at physical **7–8**. Click **Print witness** to see both versions, declared rules, counts, marker shifts, and row 2–3 mirror checks changing from **pass** to **unavailable**, then press `Escape` to return focus.

A blind hand-trace review kit is kept for an independent crocheter: [blind worksheet](docs/review/blind-worksheet.md) and separate [answer key](docs/review/answer-key.md). Human review status is **pending** (no human reviewer available); automated checks below are reported separately.

## Longer walkthrough

- **Safe repair (3 & 7):** With the left side preserved, the proposed move is **7 → 6**. Open **Print sampler card** to compare the two versions, close it, then click **Apply verified repair**. The row still produces **ten** and passes mirror shaping.
- **Blocked marker loss (3 rows):** Moving **5 → 8** passes row 1 locally but moves its output marker from **8 to 7**. In row 2, the right-to-left decrease over physical **8 and 7** now consumes that marker. Row 2 changes from fail to unavailable, and row 3 changes from pass to unavailable. Counts remain **10, 9, 11**. Apply stays disabled.
- **Conflicting rules (gap 3):** The edge rule requires moving the increase from 7 to 8, while mirror shaping around gap 3 requires moving it to 6. The checker offers no applicable single move.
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
- Certifying an entire pattern, catching instruction errors outside the supplied excerpt, or verifying fit, tension or drape. No designer trial has been run, so time savings and usability for professional editors remain unmeasured.
- JSON input over 262,144 characters, uploads over 256 KiB or share links over 65,536 characters. The editor rejects share links that would exceed its decoder limit.

## Verification evidence

| Check | What the judge can reproduce |
|---|---|
| `npm test` | **78 passing tests in 7 files**. Includes hand-traced fixtures, source-coordinate checks, stitch lineage trace-back, malformed and ambiguous inputs, baseline comparison, printable witness rendering, repair replay, print rendering, JSON and CLI behavior. |
| Independent simulation | **3,056** small-row cases cover every legal `sc`/`inc`/`dec` sequence at widths 1–6, both directions and every gap plus no marker. Another **2,232** cases exercise `inc3`, narrowing and single-edge rules at widths 1–4. |
| Seeded checks | **400** multi-row patterns and **200** multi-marker rows against the independent simulator, plus **200** multi-row repair searches against brute-force enumeration and production replay. |
| `npm run verify:mutations` | **12 of 12** deliberate defects caught. The script first requires the unmodified suite to pass in a temporary copy. Each caught mutation must fail a test assertion. |
| Production browser smoke check | Rule switch and undo, right-to-left source linking, safe application, print layout, blocked marker loss, manual baseline comparison and printable witness (keyboard open, focus trap, grayscale print view, A4/Letter single-page PDF check, focus return, withheld on paused/stopped drafts), stitch lineage trace-back (shared ancestor and edit invalidation), a 100-row × 200-stitch excerpt (local measurement: load 1,376 ms, edit 139 ms, undo 1,169 ms; no CI timing threshold), conflict, ambiguous JSON, malformed notation, mobile width and nested-path hosting. Configured in GitHub Actions CI after `npm run build` (live CI run pending until local commits are pushed). |
| Human blind review | **Pending** (no human reviewer available; worksheet and answer key kept separate under `docs/review/`). |

To rerun the browser smoke check against the production bundle, use Playwright's Chromium.
The smoke test exports the manual-edit witness as A4 and Letter PDFs and checks that the three-row demo fits on one page in both formats.

~~~sh
npm run build
npx playwright-core install chromium
npm run verify:browser
~~~

The smoke check can also use a local Chrome executable by setting `PW_CHROME_PATH` to its path. It starts its own preview server.

For terminal input, run the shared checker with an example file or pass `-` for stdin. Exit status is 0 when no issues are found, 1 for findings on traced rows and 2 for invalid input or CLI arguments. The following example intentionally returns 1.

~~~sh
node scripts/check.mjs examples/downstream-marker-loss.json --repair
~~~

## Design and evidence boundaries

- `src/core/` is independent of the browser. The CLI and UI run the same parser, tracer, checks and repair replay. The input spans retained through expansion link the exact written token and expanded instruction to physical stitches.
- The tracer maps each physical operation boundary to its output boundary. A gap between the two inputs of a decrease has no output boundary. Replay also keeps each marker's original placement, so losing a different marker at the same downstream coordinate still blocks Apply.
- `tests/reference.ts` independently models a strip of labeled tokens with explicit gaps and checks outward distances. The reference imports no production helpers. The hand-traced cases in `tests/fixtures/reviewed.ts` fix expected coordinates and consequences across turns.
- Examples are labeled constructed or adapted from published controls. The core demo is a constructed case. The checker applies author-declared placement rules and reports only those verdicts. Related work includes stitch review, connected diagrams and graph-based crochet verification. [NodeStitch](https://nodestitch.app/blog/posts/pattern-review-check-your-pattern-for-errors) · [CrochetPARADE](https://github.com/stassev/CrochetPARADE/blob/main/Manual.md) · [Seitz et al.](https://www.hpi.uni-potsdam.de/hirschfeld/publications/media/SeitzLinckeReinHirschfeld_2021_LanguageAndToolSupportFor3DCrochetPatternsVirtualCrochetWithAGraphStructure_HPI137.pdf)

## AI assistance

Antigravity (Gemini Helium) assisted with the existing implementation, including repair, JSON/CLI tooling, the browser UI and state controller, testing, CI and documentation; later added the printable comparison witness, grayscale print styles, extended browser/CI checks, and separate blind hand-trace worksheet and answer key; and subsequently built Trace a stitch back (lineage helper, output-stitch picker, shared-ancestor rendering, tests), added the 100-row × 200-stitch Chromium regression check, shortened the README judge demo into two quick actions with a longer walkthrough, and verified from a clean export. OpenAI Codex contributed initial checker scaffolding, then independently audited the existing implementation. Codex reproduced the marker-identity bug and invalid mutation baseline, implemented and tested the replay, input, CLI, print and interaction fixes, wrote the repeatable browser check, and revised this handoff. Codex brainstormed and implemented the approved baseline comparison, hand-traced the demo fixture, and verified it with unit tests and Chromium. The examples and verification results above distinguish executed software checks from the pending human blind review and unmeasured designer workflow.

Codex reviewed Antigravity's witness and added Chromium PDF pagination checks and the corresponding print stylesheet fix.
