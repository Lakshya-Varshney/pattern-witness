# Blind Hand-Trace Review — Answer Key

> **Keep separate from the reviewer until Parts 1 and 2 of [blind-worksheet.md](blind-worksheet.md) are finished.**

**Human review status:** Pending (no human trial completed). This key records the hand-traced mathematical result and matches Pattern Witness's deterministic checker output; it is **not** a human trial.

## Setup

- Foundation: 8 stitches (`1, 2, 3, 4, 5, 6, 7, 8` left to right).
- Starting marker: after physical stitch **6** (between 6 and 7).
- Turning chains: uncounted.
- Working order alternates: Row 1 `L → R`, Row 2 `R → L`, Row 3 `L → R`.
- Physical positions always count from **1 at the left edge** of the fabric.

---

## Version A (baseline)

### Row 1 (`L → R`): `inc 3sc inc 3sc`
- `inc` on input `1` → outputs `1–2`
- `3sc` on inputs `2, 3, 4` → outputs `3, 4, 5`
- `inc` on input `5` → outputs `6–7`
- `3sc` on inputs `6, 7, 8` → outputs `8, 9, 10`
- **Output count:** `10` (expected `10` → **pass**)
- **Output marker:** after stitch **8** (gap 8; the boundary after input 6 sits after output 8)
- **Consuming operation:** none
- **Placement rules:** none declared

### Row 2 (`R → L`): `2dec 6sc`
Working right to left from input 10 down to input 1 (output numbering remains left to right, 1–8):
- `dec` #1 (`2dec`, repeat 1 of 2, instruction #1) on inputs `10, 9` → output `8`
- `dec` #2 (`2dec`, repeat 2 of 2, instruction #2) on inputs `8, 7` → output `7`
- `6sc` on inputs `6, 5, 4, 3, 2, 1` → outputs `6, 5, 4, 3, 2, 1`
- **Output count:** `8` (expected `8` → **pass**)
- **Output marker:** after stitch **7** (gap 7; input gap 8 lies between `dec` #1 and `dec` #2, which maps between outputs 7 and 8)
- **Consuming operation:** none
- **Mirror shaping (input gap 8):** **pass** — `dec` on `[9, 10]` (1–2 stitches right of gap 8) mirrors `dec` on `[7, 8]` (1–2 stitches left of gap 8)

### Row 3 (`L → R`): `6sc 2inc`
- `6sc` on inputs `1–6` → outputs `1–6`
- `inc` #1 (`2inc`, repeat 1 of 2, instruction #7) on input `7` → outputs `7–8`
- `inc` #2 (`2inc`, repeat 2 of 2, instruction #8) on input `8` → outputs `9–10`
- **Output count:** `10` (expected `10` → **pass**)
- **Output marker:** after stitch **8** (gap 8; input gap 7 lies between input 7 and input 8, which maps between outputs 8 and 9)
- **Consuming operation:** none
- **Mirror shaping (input gap 7):** **pass** — `inc` on `7` (1 stitch left of gap 7) mirrors `inc` on `8` (1 stitch right of gap 7)

---

## Version B (edited)

### Row 1 (`L → R`): `sc inc 5sc inc`
- `sc` on input `1` → output `1`
- `inc` on input `2` → outputs `2–3`
- `5sc` on inputs `3, 4, 5, 6, 7` → outputs `4, 5, 6, 7, 8`
- `inc` on input `8` → outputs `9–10`
- **Output count:** `10` (expected `10` → **pass**) — **matches Version A**
- **Output marker:** after stitch **7** (gap 7; the boundary after input 6 sits after output 7) — **shifted from gap 8 to gap 7**
- **Consuming operation:** none
- **Placement rules:** none declared

### Row 2 (`R → L`): `2dec 6sc`
Working right to left from input 10 down to input 1:
- `dec` #1 (`2dec`, repeat 1 of 2, instruction #1) on inputs `10, 9` → output `8`
- `dec` #2 (`2dec`, repeat 2 of 2, instruction #2) on inputs `8, 7` → output `7`
- `6sc` on inputs `6, 5, 4, 3, 2, 1` → outputs `6, 5, 4, 3, 2, 1`
- **Output count:** `8` (expected `8` → **pass**) — **matches Version A**
- **Output marker:** **lost** (none carried to Row 3)
- **Consuming operation:** second decrease in `2dec` — written instruction **#2** (`2dec`, #2 of 2)
- **Physical input stitches involved:** **7 and 8** (`7–8`, worked right to left as `8, 7`)
- **Mirror shaping (input gap 7):** **unavailable** (changed from **pass** in Version A because the marker between stitches 7 and 8 was consumed by `dec` #2)

### Row 3 (`L → R`): `6sc 2inc`
- **Output count:** `10` (expected `10` → **pass**) — **matches Version A**
- **Output marker:** **none** (no marker carried in, no replacement marker specified)
- **Consuming operation:** none
- **Mirror shaping:** **unavailable** (changed from **pass** in Version A because no marker is present)

---

## Side-by-side summary

| Row | Version A count | Version B count | Output marker change | Consuming op | Physical sts | Mirror shaping change |
|---|---|---|---|---|---|---|
| 1 (`L → R`) | 10 | 10 | gap 8 → gap 7 | — | — | unchecked |
| 2 (`R → L`) | 8 | 8 | gap 7 → none (lost) | `2dec`, instr #2 (#2 of 2) | **7–8** | pass → **unavailable** |
| 3 (`L → R`) | 10 | 10 | gap 8 → none | — | — | pass → **unavailable** |

## Scope note

This trace proves only the behavior of this three-row excerpt under its declared checks and uncounted turning-chain convention. It does not certify an entire crochet pattern or measure real-world designer workflow time.
