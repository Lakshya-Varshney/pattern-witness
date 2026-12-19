# Blind Hand-Trace Review Worksheet

**Review status:** Pending (no human trial completed).

Complete **Parts 1 and 2 before opening Pattern Witness** or reading `docs/review/answer-key.md`. This worksheet checks whether the tracer matches a crocheter's manual trace and flags where the app still needs explanation.

## Given setup (applies to both versions)

- **Foundation row:** 8 established single crochet stitches, numbered **1 through 8 from the left edge to the right edge** of the fabric.
- **Starting marker:** placed in the gap **after physical stitch 6** (between stitch 6 and stitch 7).
- **Row 1 working direction:** **left to right** (`L → R`). Subsequent rows alternate (`Row 2: R → L`, `Row 3: L → R`).
- **Physical coordinates:** always count from **1 at the left edge** of the fabric. Written instructions always read in **working order** for that row.
- **Turning-chain convention:** turning chains are **uncounted** (they consume no stitch and produce no counted stitch).
- **US stitch notation:**
  - `sc` = 1 single crochet (consumes 1 input stitch, produces 1 output stitch)
  - `inc` = 2 single crochets in 1 stitch (consumes 1 input stitch, produces 2 output stitches)
  - `dec` = sc2tog (consumes 2 adjacent input stitches, produces 1 output stitch)
  - A leading positive integer repeats the stitch, e.g., `3sc` = three `sc` operations, `2dec` = two `dec` operations.
- **Declared checks:**
  - Row 1: expected output count **10** (no placement rule declared)
  - Row 2: expected output count **8**, **mirror shaping** around the carried marker gap
  - Row 3: expected output count **10**, **mirror shaping** around the carried marker gap

Mirror shaping requires each `inc` or `dec` to have the same operation at the mirrored physical distance on the opposite side of the marker gap. Plain `sc` stitches do not need a partner. If a decrease consumes the marker gap itself, the mirror check becomes unavailable until a replacement marker is placed.

---

## Part 1 — Trace Version A (baseline)

Instructions:
- **Row 1 (`L → R`):** `inc 3sc inc 3sc`
- **Row 2 (`R → L`):** `2dec 6sc`
- **Row 3 (`L → R`):** `6sc 2inc`

| Row | Dir | Output stitch count | Output marker gap (after stitch #, or "lost" / "none") | Operation consuming marker (if any, written token & repeat #) | Physical input stitches involved (if consumed) | Declared checks (pass / fail / unavailable + brief reason) |
|---|---|---|---|---|---|---|
| 1 | L → R | | | | | |
| 2 | R → L | | | | | |
| 3 | L → R | | | | | |

---

## Part 2 — Trace Version B (edited)

Only **Row 1** changes. Rows 2 and 3 are identical to Version A.

Instructions:
- **Row 1 (`L → R`):** `sc inc 5sc inc`
- **Row 2 (`R → L`):** `2dec 6sc`
- **Row 3 (`L → R`):** `6sc 2inc`

| Row | Dir | Output stitch count | Output marker gap (after stitch #, or "lost" / "none") | Operation consuming marker (if any, written token & repeat #) | Physical input stitches involved (if consumed) | Declared checks (pass / fail / unavailable + brief reason) |
|---|---|---|---|---|---|---|
| 1 | L → R | | | | | |
| 2 | R → L | | | | | |
| 3 | L → R | | | | | |

---

## Part 3 — Follow-up reproduction in Pattern Witness

Complete this part **only after finishing Parts 1 and 2**.

1. Open Pattern Witness and select the **Compare a manual edit** preset (step 5 in the judge tour).
2. Click **Pin baseline**.
3. Replace Row 1 with `sc inc 5sc inc` without changing Rows 2, 3, or any declared rule.
4. Click the first new consequence finding inside **Compare with baseline** and verify which written token and physical stitch cells highlight.
5. Click **Print witness** and review the grayscale print preview.
6. Compare your worksheet tables against the app and then against the separate `docs/review/answer-key.md`.
7. Note any step where you hesitated, needed to reread a label, or needed help understanding what a coordinate or verdict meant.

---

## Blank results template

Copy this section into your review notes (do not commit personal details).

- **Reviewer background / crochet experience:** _blank_
- **Date completed:** _blank_
- **Time spent (Parts 1–2 / Part 3):** _blank_
- **App version / commit reviewed:** _blank_

| Area | Agreement with app & key? (Yes / No) | Discrepancy details (exact row, stitch, gap, or wording) |
|---|---|---|
| Version A output counts (rows 1–3) | | |
| Version A marker positions (rows 1–3) | | |
| Version A declared check verdicts | | |
| Version B output counts (rows 1–3) | | |
| Version B marker positions (rows 1–3) | | |
| Consuming written operation & repeat # | | |
| Physical stitch positions involved | | |
| Version B declared check verdicts | | |
| Printable witness clarity (grayscale) | | |

### Usability observations and help needed

- **Where did you pause or need help?** _blank_
- **Was any coordinate convention (`L → R` / `R → L` vs. left-edge numbering) confusing?** _blank_
- **Did the printable witness make the chain of events clear without color?** _blank_
- **Suggested wording or layout changes:** _blank_
