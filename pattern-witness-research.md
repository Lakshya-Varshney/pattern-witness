# Pattern Witness research and judging evidence

Prepared December 12, 2026. The proposed entry checks the placement of increases in flat single-crochet rows. The examples below are hand-worked design cases. No implementation, designer trial, or competition result is represented here.

## A real use case changes the specification

Modern Grace Design's *Easy Crochet Triangle* includes a flat single-crochet row that increases at the first and last stitches. That gives the author a precise intention a checker can evaluate. The documented fourth row has three input stitches and five outputs. There is a center stitch, so a centered gap between stitches cannot represent its symmetry axis. An edge-placement rule works on either odd or even widths. The published instructions are the correct reference. Any displaced increases in our demo are deliberately introduced errors. [Designer’s pattern](https://moderngracedesign.blogspot.com/2024/02/hello-friends-just-quick-pattern-post.html)

The existing blueprint has another blind spot. On an eight-stitch row, increases at 2 and 7 are symmetric and produce ten stitches. If the design calls for increases at **both edges**, those placements are both wrong. A count check and the proposed gap-symmetry check would both pass. Add one narrowly defined rule to the design: **exactly one increase at each edge and none elsewhere** on a selected row with at least two input stitches. Compare the set of increase source positions with the first and last physical positions. When only one input stitch exists, explain that this rule requires two distinct edges. Keep the original gap rule for interior motifs. Edge-only checking should work without a marker.

Intent must come from the designer. A deliberately asymmetric triangle can grow along one physical edge while the first and last written instructions alternate on turned rows. Include an original one-edge example with the placement check disabled as a negative control. The correct result is “placement unchecked” alongside its count verdict. [Example of one-edge shaping](https://flossfield.com/crochet/guides/granny-triangle/)

## What the external evidence establishes

| Evidence | Implication for the entry |
|---|---|
| Maggie’s Crochet publishes a correction changing which side faces the worker on the wings of its Lovebird Doily. [Publisher errata](https://www.maggiescrochet.com/pages/pb-pattern-corrections) | Direction and orientation errors occur in published instructions. This particular erratum is outside our placement checker. It is background evidence, not a defect we can claim to detect. |
| Ronique documents an incorrectly positioned chain stitch at the start of a row. [Designer’s errata](https://ronique.jp/en/about/mybook01/) | Placement is a real editing concern. Chain placement is outside our three-operation model. We did not verify a published erratum matching the original eight-stitch example exactly. |
| StitchCheck already checks counts and previews shape. Another public checker documents support for several forms of repeat notation and written totals. [StitchCheck](https://stitchcheck.app/) · [Crochet Pattern Checker](https://www.crochetpattern.io/en/crochet-pattern-checker) | A general pattern parser or count display would be a weak novelty claim. Demo the specific verdict competitors would need author intent to produce. Their public descriptions alone do not establish they could never reproduce it. |
| CrochetPARADE documents references to particular stitches and exports diagrams showing connections and positions. [Manual](https://github.com/stassev/CrochetPARADE/blob/main/Manual.md) | A clickable diagram helps explain a finding. The distinct contribution to demonstrate is a declared placement rule, a counterexample, and a replayed correction. |
| The Craft Yarn Council publishes standard chart symbols and advises readers to consult the pattern key. [Symbol reference](https://media.craftyarncouncil.com/standards/crochet-chart-symbols) | Label the operation diagram and include a key. Print plain US single-crochet instructions and working direction alongside it. A user should be able to use a sampler card without learning our editor shorthand. |

## A judge-operated experiment

Use an original eight-stitch foundation, a gap after four, and two increases per row. Every example below produces ten stitches. The edge verdict assumes the designer selected the exact-edge rule. The symmetry verdict assumes the designer selected the mirror rule. The two assertions answer different questions.

| Increase positions | Gap symmetry | Exact edges | Expected explanation |
|---|---|---|---|
| 1 and 8 | Pass | Pass | Both outermost stitches widen |
| 2 and 7 | Pass | Fail | Both increases are one position inward |
| 1 and 7 | Fail | Fail | Moving the increase at 7 to 8 satisfies both assertions |
| 3 and 6 | Pass | Fail | Valid interior motif when only gap symmetry is requested |

Start with 2 and 7. Let the judge switch the declared intent from mirrored increases to edge increases while leaving the row untouched. Then switch to 1 and 7 and preview the single verified edit. Returning “two placements differ” without offering a single-move fix is the correct behavior on 2 and 7. On the published three-stitch input, the edge control is 1 and 3; a deliberately changed row using 1 and 2 still yields five outputs and should fail. This gives the judge a new input size to try.

## Precision evidence to collect during the event

1. **Protect against shared mistakes.** Write hand-traced fixtures in physical stitch positions before implementing the evaluator. Have the independent small-row simulator operate on labeled tokens. It should not import the production indexing or marker helpers. Compare the first bad row, physical position, working-order instruction, and verdict.
2. **Measure what the tests catch.** Deliberately introduce four implementation errors one at a time: omit turn reversal, shift a mirror distance by one, check counts alone, and retain a gap after a decrease crosses it. Record the test that fails for each, restore the implementation, and report observed results. These are planned checks, not measured scores.
3. **Challenge edits across rows.** Use a row where moving an increase across the gap changes the next gap position. A repair that passes the edited row may alter a later verdict. Show that later finding before the designer applies the edit. Never describe a locally verified repair as fixing the whole pattern.
4. **Make ambiguity visible.** Distinguish valid count, placement unchecked, placement failed, and placement unavailable because a marker was lost. Include a named unsupported stitch and an oversized repeat in the live examples so judges can see predictable input rejection.
5. **Test designer value.** With a willing designer, record their intended placement before showing the verdict. Give them an original control and a deliberately modified version in shuffled order. Ask them to identify the row and edit using the sampler card. Record agreement, a false alarm if one occurs, and any wording they misunderstood. Without a participant, describe the benchmark as hand-traced and synthetic. A publisher reference establishes a design convention; it does not substitute for a user trial.

## Scope decision

### Second research pass — where the tool fits in an editor's workflow

Crochet technical editors already compare written instructions, counts and schematics. The Craft Yarn Council assigns the designer responsibility for specifying shaping and the editor responsibility for checking accuracy. That suggests a realistic workflow: a designer or technical editor supplies the intended placement independently of the written row, then checks a suspect shaping section. Automatically inferring the rule from the row under review risks validating the original mistake. [Craft Yarn Council guidelines](https://media.craftyarncouncil.com/sites/default/files/images/standards/CYC_YarnStandards-2018-11-06.pdf) · [Edie Eckman on technical editing](https://www.edieeckman.com/working-with-a-technical-editor/)

NodeStitch already reviews consumption, counts, repeats, and numbering and lets an author accept a suggested fix. Its documentation does not establish whether it supports our particular placement checks. Graph-based crochet verification also has published research precedent. Credit these when presenting the project. Demonstrate the narrower benefit by applying two author-specified rules to one unchanged row. A literature or feature comparison does not prove uniqueness. [NodeStitch review documentation](https://nodestitch.app/blog/posts/pattern-review-check-your-pattern-for-errors) · [Seitz et al., Language and Tool Support for 3D Crochet Patterns](https://www.hpi.uni-potsdam.de/hirschfeld/publications/media/SeitzLinckeReinHirschfeld_2021_LanguageAndToolSupportFor3DCrochetPatternsVirtualCrochetWithAGraphStructure_HPI137.pdf)

**A harder acceptance case.** On a six-stitch row, exact-edge widening requires increases at 1 and 6. An input with increases at 1, 3, and 6 must fail even though both edges have increases. Now take six stitches with exactly one increase at 1 and one at 5. A single-move candidate at 1 and 6 should pass. Reverse working direction and require the suggested edit to identify the correct written instruction again. These examples distinguish an exact placement check from testing only for the presence of the two edge operations.

**Adoption question for a trial.** Time the complete task, including translating one suspect row into the supported notation and declaring intent. Compare with reviewing a different, similarly difficult row manually. Alternate which approach comes first if multiple editors participate. Record time, diagnosis accuracy, and transcription mistakes. A judge should be able to see if setup cost outweighs the checking benefit. No user trial or live competitor comparison has been performed.

Prioritize the two placement rules, replay, and clear diagnostics. Drop card styling or diagram animation first if time is tight. Keep the printout readable. Judge-facing materials should identify which examples were sourced, constructed, and independently checked. Functionality and discipline mastery together account for 60% of the published Winter rubric, so the most valuable demonstration is one a judge can change and independently verify. [Winter rubric](https://codeolympics.com/winter-2026/#scoring)

## Paper pilot — can a technical editor use the proposed notation?

Method: read two designers' published instructions, choose three shaping excerpts, derive the consumed and produced counts by hand, and compare the author's stated placement with what each supported rule actually checks. This is analytical evidence from one AI reader, with no measured human times or running product.

| Excerpt | Hand trace | Scope finding |
|---|---|---|
| Modern Grace Design, row 4 | From 3 input stitches, `inc sc inc` produces 5. Exact-edge widening passes without a marker. The preceding straight row establishes the input width. | A suspect excerpt can be entered directly. On this short row the designer can also inspect both endpoints directly, so the example establishes correctness without establishing a speed advantage. |
| Modern Grace Design, row 2 | One input stitch produces three outputs. Two consecutive increases would consume two input stitches. | Unsupported. Silently translating this instruction into two increases would corrupt the trace. Start a later excerpt at an explicitly supplied width; label everything before that boundary unverified. |
| Sandi Marshall, row 2 | The author allows a variable starting width. At a chosen width of 8, `dec 4sc dec` consumes 8 and produces 6. With a midpoint gap after 4, the decreases cover reflected pairs 1–2 and 7–8. | Mirror shaping passes, but it verifies only part of the author's requirement. The original control and the deliberately altered `sc dec 2sc dec sc` both yield 6 and mirror perfectly. Only the control decreases at the edges. Exact-edge widening does not apply to either row. |

Sources: [Modern Grace Design](https://moderngracedesign.blogspot.com/2024/02/hello-friends-just-quick-pattern-post.html) and [Sandi Marshall](https://www.sandimarshall.com/crochet-triangle-shape/). Normalized traces and chosen widths above are our interpretations. The published patterns are controls, not reports of author mistakes.

Decision: proceed as a checker for a selected shaping excerpt with known starting width and independently declared intent. Display the actual rule that passed, e.g. “decreases mirror around the marker.” When the intended rule is outside the supported set, record “intent unsupported.” Do not substitute a weaker rule silently. Use full-pattern replay within the entered excerpt, and identify its boundaries in the output. The strongest value hypothesis is repeated checking after edits across turns, where a local change can invalidate a later row.

### Small human trial to settle the timing question

Recruit a crochet designer or technical editor. Give them two comparable, original three-row excerpts with the same types of operation and separately supplied author intent. Introduce one count-preserving placement error at different locations in the two excerpts. Keep expected answers with the facilitator. In one condition the editor diagnoses the row manually; in the other they translate the excerpt, declare intent and receive the precomputed checker verdict from a facilitator. Start the clock when they see the excerpt and stop when they identify the row, stitch and correct change. Record total seconds, entry-only seconds, transcription errors, unsupported instructions and answer accuracy. After each task give a small edit and separately time the recheck. Reverse excerpt and condition assignment for a second editor if available.

For this small pilot, call a speed benefit observed only if the assisted condition yields the correct diagnosis faster including setup. Report raw times and individual outcomes. If only rechecks improve, limit the claim to rechecks. If entry erases the benefit, prioritize reducing entry cost before broadening the grammar. A facilitated paper trial estimates workflow costs; repeat with the working interface before making product performance claims.
