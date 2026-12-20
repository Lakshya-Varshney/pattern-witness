import type { PatternInput } from './model';

export interface PatternExample {
  id: string;
  label: string;
  category: 'demo' | 'repair' | 'multi-row' | 'edge-cases' | 'invalid';
  provenance: 'Constructed example' | 'Published control (adapted)';
  summary: string;
  pattern: PatternInput;
}

const base = (overrides: Partial<PatternInput> & Pick<PatternInput, 'width' | 'rows'>): PatternInput => ({
  marker: '',
  direction: 'ltr',
  confirmTurning: true,
  ...overrides,
});

export const EXAMPLES: PatternExample[] = [
  {
    id: 'judge-switch-2-7',
    label: 'Rule switch: increases at 2 & 7 (count 10)',
    category: 'demo',
    provenance: 'Constructed example',
    summary: 'Starts on 8 stitches with increases at 2 and 7 (output 10). Passes mirror shaping around gap 4; fails exact-edge widening. No single swap fixes exact edges because both increases sit one stitch inward.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [{ text: 'sc inc 4sc inc sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' }],
    }),
  },
  {
    id: 'eight-stitch-safe-repair',
    label: 'Safe repair: increases at 3 & 7 (count 10)',
    category: 'repair',
    provenance: 'Constructed example',
    summary: 'Left-to-right row on 8 stitches, gap 4. Count 10 matches, but physical 7 is third from the marker while 3 is second. Preserving left proposes moving 7 to 6.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [{ text: '2sc inc 3sc inc sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' }],
    }),
  },
  {
    id: 'eight-stitch-rtl',
    label: 'Turned row (R→L): physical 7 & 3',
    category: 'demo',
    provenance: 'Constructed example',
    summary: 'Same physical mistake as 3 & 7 worked right to left (sc inc 3sc inc 2sc). Catches tools that confuse written instruction number with physical fabric position.',
    pattern: base({
      width: '8',
      marker: '4',
      direction: 'rtl',
      rows: [{ text: 'sc inc 3sc inc 2sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' }],
    }),
  },
  {
    id: 'eight-stitch-symmetric-control',
    label: 'Symmetric control: increases at 3 & 6',
    category: 'demo',
    provenance: 'Constructed example',
    summary: 'Both increases sit second from gap 4 and produce 10 stitches. Mirror shaping passes; exact-edge widening fails.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [{ text: '2sc inc 2sc inc 2sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' }],
    }),
  },
  {
    id: 'eight-stitch-1-7',
    label: 'Single move satisfies both: 1 & 7',
    category: 'repair',
    provenance: 'Constructed example',
    summary: 'Width 8, gap 4. Fails mirror and exact-edge rules. Moving physical 7 to 8 satisfies both rules at once.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [{ text: 'inc 5sc inc sc', expected: '10', replacement: '', mirror: true, edge: true, setup: 'uncounted' }],
    }),
  },
  {
    id: 'downstream-marker-loss',
    label: 'Blocked repair: downstream marker loss (3 rows)',
    category: 'multi-row',
    provenance: 'Constructed example',
    summary: 'Width 8, gap 6. Row 1 passes exact-edge if increase 5 moves to 8, but output gap shifts 8 → 7 so row 2’s decrease over 8–7 consumes the marker. Row 2 changes fail → unavailable; row 3 changes pass → unavailable.',
    pattern: base({
      width: '8',
      marker: '6',
      rows: [
        { text: 'inc 3sc inc 3sc', expected: '10', replacement: '', mirror: false, edge: true, setup: 'uncounted' },
        { text: '2sc dec 6sc', expected: '9', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
        { text: '5sc inc 2sc inc', expected: '11', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
      ],
    }),
  },
  {
    id: 'baseline-manual-edit',
    label: 'Compare a manual edit: same counts, lost marker',
    category: 'demo',
    provenance: 'Constructed example',
    summary: 'Pin the baseline, then replace row 1 with sc inc 5sc inc. All three counts stay the same. Look for the first new finding.',
    pattern: base({
      width: '8',
      marker: '6',
      rows: [
        { text: 'inc 3sc inc 3sc', expected: '10', replacement: '', mirror: false, edge: false, setup: 'uncounted' },
        { text: '2dec 6sc', expected: '8', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
        { text: '6sc 2inc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
      ],
    }),
  },
  {
    id: 'downstream-mirror-break',
    label: 'Blocked repair: breaks next row mirror (2 rows)',
    category: 'multi-row',
    provenance: 'Constructed example',
    summary: 'Width 8, gap 7. Moving row 1’s increase 6 to 8 satisfies exact edges, but output gap shifts 9 → 8 so row 2’s increases at 9 and 10 both land on the right side.',
    pattern: base({
      width: '8',
      marker: '7',
      rows: [
        { text: 'inc 4sc inc 2sc', expected: '10', replacement: '', mirror: false, edge: true, setup: 'uncounted' },
        { text: 'inc inc 8sc', expected: '12', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
      ],
    }),
  },
  {
    id: 'conflicting-local-rules',
    label: 'No single fix: conflicting mirror & edge rules',
    category: 'repair',
    provenance: 'Constructed example',
    summary: 'Width 8, gap 3. Both rules enabled on inc 5sc inc sc. Moving 7 to 6 fixes mirror; moving 7 to 8 fixes exact edges. Generates no candidate.',
    pattern: base({
      width: '8',
      marker: '3',
      rows: [{ text: 'inc 5sc inc sc', expected: '10', replacement: '', mirror: true, edge: true, setup: 'uncounted' }],
    }),
  },
  {
    id: 'off-center-turn',
    label: 'Off-center marker & turn (2 rows)',
    category: 'multi-row',
    provenance: 'Constructed example',
    summary: 'Width 7, gap 4. Row 1 (L→R) outputs 8 with gap shifted to 5. Row 2 (R→L) increases at physical 7 and 4, both 2 from gap 5, and passes mirror shaping.',
    pattern: base({
      width: '7',
      marker: '4',
      rows: [
        { text: '2sc inc sc 3sc', expected: '8', replacement: '', mirror: false, edge: false, setup: 'uncounted' },
        { text: 'sc inc 2sc inc 3sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
      ],
    }),
  },
  {
    id: 'unmatched-decrease',
    label: 'Unmatched decrease (mirror fails)',
    category: 'edge-cases',
    provenance: 'Constructed example',
    summary: 'Width 10, gap 5. Increases at 4 and 7 mirror, but the decrease at 1–2 lacks a counterpart at 9–10. Fails mirror shaping even without an expected count.',
    pattern: base({
      width: '10',
      marker: '5',
      rows: [{ text: 'dec sc inc 2sc inc 3sc', expected: '', replacement: '', mirror: true, edge: false, setup: 'uncounted' }],
    }),
  },
  {
    id: 'modern-grace-odd-edge',
    label: 'Odd-width exact-edge control (3 → 5)',
    category: 'edge-cases',
    provenance: 'Published control (adapted)',
    summary: 'Adapted from Modern Grace Design’s Easy Crochet Triangle row 4. Three input stitches with increases at 1 and 3 require no marker.',
    pattern: base({
      width: '3',
      marker: '',
      rows: [{ text: 'inc sc inc', expected: '5', replacement: '', mirror: false, edge: true, setup: 'uncounted' }],
    }),
  },
  {
    id: 'sandi-marshall-dec-control',
    label: 'Mirrored decreases control (8 → 6)',
    category: 'edge-cases',
    provenance: 'Published control (adapted)',
    summary: 'Adapted from Sandi Marshall’s triangle row 2 at chosen width 8, gap 4. Both decreases mirror around gap 4 and pass exact-edge narrowing.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [{ text: 'dec 4sc dec', expected: '6', replacement: '', mirror: true, edge: false, edgeDec: true, setup: 'uncounted' }],
    }),
  },
  {
    id: 'edge-dec-interior-fail',
    label: 'Exact-edge narrowing fails: interior decs (8 → 6)',
    category: 'edge-cases',
    provenance: 'Constructed example',
    summary: 'Width 8, gap 4. Decreases at 2–3 and 6–7 mirror perfectly and output 6, yet fail exact-edge narrowing because they sit one stitch inward.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [{ text: 'sc dec 2sc dec sc', expected: '6', replacement: '', mirror: true, edge: false, edgeDec: true, setup: 'uncounted' }],
    }),
  },
  {
    id: 'dec-shift-repair',
    label: 'Decrease shift repair: dec 3sc dec sc (8 → 6)',
    category: 'repair',
    provenance: 'Constructed example',
    summary: 'Width 8. Left decrease sits at 1–2 while right decrease sits inward at 6–7. Preserving left shifts the decrease to 7–8 to produce dec 4sc dec.',
    pattern: base({
      width: '8',
      marker: '',
      rows: [{ text: 'dec 3sc dec sc', expected: '6', replacement: '', mirror: false, edge: false, edgeDec: true, setup: 'uncounted' }],
    }),
  },
  {
    id: 'modern-grace-inc3',
    label: '3-in-1 increase control: inc3 (1 → 3)',
    category: 'edge-cases',
    provenance: 'Published control (adapted)',
    summary: 'Adapted from Modern Grace Design row 2: one input stitch produces three outputs via inc3 without corrupting the stitch trace.',
    pattern: base({
      width: '1',
      marker: '',
      rows: [{ text: 'inc3', expected: '3', replacement: '', mirror: false, edge: false, setup: 'uncounted' }],
    }),
  },
  {
    id: 'one-edge-asymmetric',
    label: 'Asymmetric single-edge shaping across turns (3 rows)',
    category: 'multi-row',
    provenance: 'Constructed example',
    summary: 'Tracks physical left-edge widening across alternating turns (L→R, R→L, L→R) even as the written inc flips between start and end of the row.',
    pattern: base({
      width: '4',
      marker: '',
      rows: [
        { text: 'inc 3sc', expected: '5', replacement: '', mirror: false, edge: false, singleEdge: 'left', setup: 'uncounted' },
        { text: '4sc inc', expected: '6', replacement: '', mirror: false, edge: false, singleEdge: 'left', setup: 'uncounted' },
        { text: 'inc 5sc', expected: '7', replacement: '', mirror: false, edge: false, singleEdge: 'left', setup: 'uncounted' },
      ],
    }),
  },
  {
    id: 'multi-marker-raglan',
    label: 'Multiple markers: lose 2, keep 6 → 5',
    category: 'multi-row',
    provenance: 'Constructed example',
    summary: 'Tracks two simultaneous interior markers (2, 6). A decrease at 2–3 consumes marker 2 while marker 6 survives and shifts to 5.',
    pattern: base({
      width: '8',
      marker: '2, 6',
      rows: [{ text: 'sc dec 5sc', expected: '7', replacement: '', mirror: false, edge: false, setup: 'uncounted' }],
    }),
  },
  {
    id: 'two-row-alt-marker-loss',
    label: 'Same mirror verdict, different marker loss (2 rows)',
    category: 'multi-row',
    provenance: 'Constructed example',
    summary: 'Width 8, markers 4 & 6. Row 1 sc inc 4sc inc sc ([2, 7]) keeps both markers in row 2 (R→L sc dec 7sc). Passing alternatives [3, 6] and [4, 5] keep counts 10, 9 and mirror pass, yet shift marker 6 to gap 8 where row 2 dec consumes it at physical 8–9.',
    pattern: base({
      width: '8',
      marker: '4, 6',
      rows: [
        { text: 'sc inc 4sc inc sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
        { text: 'sc dec 7sc', expected: '9', replacement: '', mirror: false, edge: false, setup: 'uncounted' },
      ],
    }),
  },
  {
    id: 'marker-loss-and-replace',
    label: 'Marker loss with replacement (3 rows)',
    category: 'multi-row',
    provenance: 'Constructed example',
    summary: 'Row 1 decreases across gap 4, erasing the marker. Row 2 has no marker so mirror is unavailable. Row 3 supplies a replacement marker after stitch 4 to resume.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [
        { text: '3sc dec 3sc', expected: '7', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
        { text: 'inc 5sc inc', expected: '9', replacement: '', mirror: true, edge: true, setup: 'uncounted' },
        { text: '2sc inc 2sc inc 3sc', expected: '11', replacement: '4', mirror: true, edge: false, setup: 'uncounted' },
      ],
    }),
  },
  {
    id: 'unsupported-stitch',
    label: 'Bad input: unsupported stitch token (dc)',
    category: 'invalid',
    provenance: 'Constructed example',
    summary: 'Demonstrates predictable rejection of an unsupported stitch token with its exact row and text location.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [{ text: '2sc dc 5sc', expected: '8', replacement: '', mirror: true, edge: false, setup: 'uncounted' }],
    }),
  },
  {
    id: 'oversized-repeat',
    label: 'Bad input: oversized repeat (201sc)',
    category: 'invalid',
    provenance: 'Constructed example',
    summary: 'Demonstrates rejection before repeat expansion when a token exceeds the 200-stitch row limit.',
    pattern: base({
      width: '8',
      marker: '4',
      rows: [{ text: '201sc', expected: '', replacement: '', mirror: false, edge: false, setup: 'uncounted' }],
    }),
  },
];

export function clonePattern(pattern: PatternInput): PatternInput {
  return {
    ...pattern,
    rows: pattern.rows.map(row => ({ ...row })),
  };
}
