# Pattern Witness project blueprint

Pattern Witness helps a crochet designer check where a flat piece widens. The designer marks a gap, enters the rows in working order, and identifies the rows that should widen symmetrically. The checker follows that gap through each turn and points to the first instruction that breaks the declared rule.

This is the planning document for the Precision entry. The proposed stack is TypeScript, a static browser interface, and a test runner. Keeping the checker independent of the browser lets a judge exercise the same rules through the interface and the automated suite. The project can run locally without an account, external service, or uploaded pattern.

**Research update (December 12).** Offer two selectable placement checks: mirrored shaping operations around a marked gap, and widening only at the two edges. Edge-only rows need no marker and support odd widths. A pair of increases can be symmetric yet sit too far inward. A repair must pass the edited row and preserve downstream checks before it can be applied. See the [research and judge-operated examples](pattern-witness-research.md) for the published design reference and hand-traced verdicts.

## 1. The experience to build first

1. **Open a sample or start a swatch.** The initial example has eight foundation stitches and a marker after stitch four. A new swatch asks for its width, optional marker gap, first working direction, and confirmation that the turning chain is uncounted.
2. **Enter a row.** Write the stitches in the order they will be worked. Each row shows its working direction, optional expected output count, and independent toggles for mirror shaping and widening only at the two edges. Later rows alternate direction automatically.
3. **Check the pattern.** Keep written instructions in working order and display the diagram in fixed fabric order. Selecting a finding highlights the same stitch in both views. Show the expected count check and placement check separately.
4. **Inspect and correct.** On a placement error, show the row, source stitch, distance from the marker, and which side the designer wishes to preserve. Preview a verified edit alongside the original. Applying it is an explicit action.
5. **Print a sampler.** Export the foundation setup and all instructions through the first failing row. When a verified edit exists, print original and corrected cards together. Include the marker position and working direction so someone can reproduce the comparison away from the screen.

## 2. Pattern format and stitch model

| Input | Meaning |
|---|---|
| Foundation width | Positive integer giving the initial number of stitches |
| Marker after stitch k | Gap between physical stitches k and k+1, counted from the left, with 1 ≤ k < row width |
| First direction | Left to right or right to left as seen in the diagram |
| Row instructions | Space-separated operations in working order. A positive repeat such as `2sc` expands to two operations and retains its original text location |
| Row options | Optional expected output count, independent mirror-shaping and exact-edge toggles, and an optional replacement marker on the input row |

| Operation | Consumes from previous row | Produces in new row |
|---|---:|---:|
| `sc` (single crochet) | 1 | 1 |
| `inc` (increase) | 1 | 2 |
| `dec` (decrease) | 2 adjacent stitches | 1 |

The foundation represents an already established row. Turning chains are outside this initial notation and do not consume a stitch. The interface and printed card must state this convention. Set explicit limits before expansion; proposed demo limits are 100 rows and 200 stitches per row. Reject oversized repeats, unknown operations, missing rows, and invalid markers with a location and a reason.

## 3. Checker behavior

- **Trace a row.** Assign fixed, one-based fabric positions to its input stitches. Walk from the specified end, recording the input positions and output stitches of each operation. A valid row consumes every input stitch exactly once. Stop at the first malformed or structurally invalid row because subsequent positions cannot be trusted.
- **Carry the marker.** Outputs from one side inherit that side. The next gap falls after the number of outputs produced by the left side, regardless of working direction. A decrease spanning the gap erases the marker. Report the operation and require an explicit replacement marker before evaluating symmetry again. Count checks can continue.
- **Mirror shaping around a gap.** Use the input marker after physical stitch k. Reflection maps source position i to 2k+1−i. Every increase needs an increase at its reflected position. Every decrease needs a decrease consuming the reflected pair of source positions, in either working direction. A shaping operation whose counterpart falls outside the row fails. Plain single crochets need no reflected counterpart, so unequal left and right widths alone do not fail. A decrease spanning the marker is structurally valid but consumes the gap. Report the current mirror check as unavailable due to marker loss; count and independent edge checks still run. Compare source operations even if the output count matches.
- **Widen only at the two edges.** For width at least two, require an increase at each physical endpoint and single crochets everywhere between. Any decrease fails this assertion, even a mirrored pair. Rows intentionally combining edge increases and interior decreases should leave this rule off. On a width-one input, report that two distinct edges are required.
- **Preview and apply.** Move one increase by swapping it with a single crochet on the editable side. Replay the original and proposed patterns from the foundation, including all subsequent rows. Compare diagnostics by row, rule, and affected source location. Show changed marker positions and newly failed or unavailable checks. Enable Apply only if the edited row satisfies all enabled checks with its original count and the replay introduces no new failure, unavailable check, or marker loss. If no single swap satisfies every enabled local check, show the conflicting findings and generate no candidate. A locally valid swap that introduces a downstream regression gets a blocked preview explaining its first downstream consequence. Unrelated existing findings remain visible.
- **Turning convention.** Ask the author to confirm that the turning chain is uncounted before entering rows. Support an explicitly labeled uncounted turning chain as row setup in the editor. A counted or unknown turning chain is unsupported; stop with an explanation before tracing. Only a structurally valid, supported row can receive a placement verdict.

### Hand-traced regression fixtures from the independent review

| Case | Inputs in working order | Expected result |
|---|---|---|
| Off-center marker and turn | Width 7, gap 4. Left to right: `2sc inc sc 3sc` unchecked. Right to left: `sc inc 2sc inc 3sc` with mirror shaping. | First row outputs 8, gap 5. Second row increases at physical 7 and 4, each two from the gap; outputs 10 and passes. |
| Unmatched decrease | Width 10, gap 5. Left to right: `dec sc inc 2sc inc 3sc`. | Outputs 11. Increases at 4 and 7 mirror. The decrease at 1–2 needs a decrease at 9–10; mirror shaping fails even with no expected count. |
| Locally correct edit breaks next row | Width 8, gap 7. Left to right: `inc 4sc inc 2sc` with edge widening. Next, right to left: `inc inc 8sc` with mirror shaping. Move the first row's increase from 6 to 8. | Before the edit the next gap is 9; after it the gap is 8. The second row still outputs 12, but its increases at 9 and 10 now lie on the same side. Show the preview and block Apply. |
| Repair causes downstream marker loss | Width 8, gap 6. Edge row L→R: `inc 3sc inc 3sc`. Mirror rows: R→L `2sc dec 6sc`, then L→R `5sc inc 2sc inc`. Preview moving increase 5 to 8. | Counts remain 10, 9, 11. The first output gap moves from 8 to 7. The second row's decrease over 8 and 7 now consumes the marker. The second mirror verdict changes from fail to unavailable and the third from pass to unavailable. Block Apply. |
| Conflicting local rules | Width 8, gap 3. L→R `inc 5sc inc sc`, both rules enabled. | Moving increase 7 to 8 satisfies edges; moving it to 6 satisfies reflection around gap 3. Exact edges require 1 and 8, but 1 reflects to 6. No single move satisfies both. Generate no candidate. |
Acceptance target during the build: enumerate every legal one-row operation sequence for input widths 1–6 in both directions and for every interior gap, plus edge-only rows without a marker. Compare counts, carried gap or marker loss, and each enabled rule against the independent simulator. Require complete agreement and exercise the multi-row fixtures separately. This is a target for the event, not a test result.

## 4. Worked acceptance example

Use eight input stitches, a gap after four, and a first row worked left to right.

| Written row | Increase positions | Output count | Placement |
|---|---|---:|---|
| `2sc inc 2sc inc 2sc` | 3 and 6 | 10 | Pass. Both are second from the marker |
| `2sc inc 3sc inc sc` | 3 and 7 | 10 | Fail. The right increase is third from the marker |

Preserving the left side should move the right increase from 7 to 6. The preview should highlight both edited positions and show a passing replay. With a fresh eight-stitch foundation worked **right to left**, the failing example in the same physical positions reads `sc inc 3sc inc 2sc`. This catches an implementation that confuses the instruction number with the fabric position.

## 5. Proposed repository layout at kickoff

~~~text
README.md                   Setup, demo, notation, design decisions, AI disclosure
package.json                Development, build, and one-command test scripts
index.html                  Browser entry point
src/
  core/
    model.ts                Pattern, row, operation, marker, trace, and finding types
    parse.ts                Parse and bound repeats; retain text positions
    trace.ts                Execute rows and propagate the marker
    check.ts                Evaluate counts, mirror shaping, and exact-edge placement
    repair.ts               Generate a candidate edit and verify it by replay
  ui/
    editor.ts               Pattern entry, row options, and example selection
    diagram.ts              Fabric view and links back to written operations
    results.ts              Findings, preservation-side choice, and edit preview
    print.ts                Printable original and corrected sampler cards
  main.ts                   Connect editor, checker, results, and print action
  styles.css                Screen and print layouts
examples/                   Symmetric, shifted, turned, and lost-marker patterns
tests/
  fixtures/                 Hand-traced patterns with expected findings
  reference.ts              Independent small-row simulator
  checker.test.ts           Fixtures, malformed input, turns, and marker loss
  properties.test.ts        Exhaustive small rows, mirror checks, and replay
  workflow.test.ts          Sample selection through correction and card output
~~~

The parser returns either located input errors or a typed pattern. The tracer produces stitch mappings. The checker reads those mappings and returns findings with row, physical position, source operation, and reason. The diagram, findings list, and print cards render those shared results. Keep the independent reference simulator in the tests so a production calculation cannot accidentally serve as its own expected answer.

## 6. Evidence for the Precision judges

| Claim | How to verify it during the build |
|---|---|
| Correct counts can hide wrong placement | Run both eight-stitch examples; expect ten outputs from each and exactly one placement failure across the pair |
| Turning preserves the physical reference | Check the right-to-left fixture and a two-row fixture where an increase changes the marker's index before the turn |
| Marker loss is explicit | Decrease across the gap; require a lost-marker finding, then set a new gap and check a later row |
| Bad input fails predictably | Cover zero or huge repeats, unknown tokens, out-of-range gaps, and over- or under-consuming a row |
| A proposed fix preserves its promises | Replay original and corrected patterns; verify the preserved side, unchanged row count, and all enabled local checks. Require no candidate for incompatible local checks and block Apply for new downstream failures, unavailable checks, or marker losses |
| The core works beyond curated examples | Enumerate legal rows up to six input stitches across every interior gap and both directions. Compare with an independently written token-strip simulator and hand-calculated fixtures |
| A designer can use the finding | Ask a designer to identify a misplaced increase independently, then compare their annotation with the tool and crochet or review the corrected card. Label constructed examples as such until this is done |

## 7. Build order and finish line

| Elapsed event time | Deliverable |
|---|---|
| Hours 0–12 | Confirm the published brief, document notation, hand-trace fixtures, and implement parsing and row execution |
| Hours 12–28 | Implement counts, turning, marker propagation, placement checks, and independent reference tests |
| Hours 28–44 | Connect the editor and fabric diagram; complete the eight-stitch demo through the normal interface |
| Hours 44–56 | Add repair replay, printable cards, and integration coverage |
| Hours 56–66 | Try a designer-reviewed example if available, challenge the checker with malformed inputs, and exercise the app from a clean checkout |
| Hours 66–72 | Finalize the README and AI disclosure, record the short demo, verify the public repository, and submit before the cutoff |

**Definition of done.** A judge can open the example, see both rows finish at ten, locate the misplaced increase, apply a verified correction, print the comparison, and run the suite with one documented command. If time tightens, simplify diagram styling and card layout first. Preserve the core checks, source locations, and independent verification.

## 8. Official build and judging requirements

Verified December 19 against the [full Winter brief, published December 17](https://codeolympics.com/winter-2026/brief/). The build window is open. The deadline is Monday, December 21 at 18:00 UTC (11:30 PM IST). Use the remaining time to complete the milestones above. All submitted project code must be written within the window and the commit history should show progress.

| Criterion | Weight | Evidence to deliver |
|---|---:|---|
| Functionality | 30% | Run the published commands from a fresh checkout. Demonstrate a supported excerpt, a diagnosis, a safe correction and a blocked repair. |
| Discipline Mastery | 30% | Judges run the repository suite with one documented command, inspect it, then supply their own empty, malformed, huge and ambiguous inputs. Name covered cases and unsupported cases in the README. Include an independently derived expected result for each claimed behavior. |
| Code Quality | 20% | Keep the core independent of rendering, use readable domain names, and explain non-obvious marker and replay decisions. |
| Innovation | 20% | Let a judge change the declared shaping rule on an unchanged, count-correct row and inspect the different verdict. Demonstrate a later marker loss before applying an edit. |

The final score uses the weighted average across reviewers. Precision allows third-party libraries and test frameworks. Untested claims count against the entry. Document the toolchain, installation, start, build and single test command. Verify them on a clean checkout, including the complete test suite. Report measured results. Keep designer time savings explicitly unverified unless a human trial has actually occurred.

### Submission handoff

- Each person registers separately before the cutoff. One person submits for the team, specifying Precision and each member's registered email. Keep personal emails in the submission form. [Registration](https://tally.so/r/5Xb5RQ) · [Submission](https://tally.so/r/YjOzrd)
- Provide a public GitHub repository accessible in a private browser window and keep it public through January 8, 2027. Include a live link, a build, or a short video. For this static app, prepare and verify a runnable build.
- The README names the discipline, commands, design decisions, covered and unsupported cases, and actual AI assistance. Someone on the team must be able to explain all submitted code. Check the repository for credentials.
- Finish and push the judged code before the cutoff. The latest form submission before the deadline is used, and later code changes do not count. Leave registration, publication and submission to the participant unless separately authorized.
