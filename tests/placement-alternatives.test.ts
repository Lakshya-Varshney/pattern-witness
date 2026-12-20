import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { emptyRow, type Direction, type PatternInput } from '../src/core/model';
import {
  MAX_ALTERNATIVE_PAIRS,
  MAX_ALTERNATIVE_WIDTH,
  findPassingAlternatives,
} from '../src/core/placement-alternatives';
import { renderChartStageHtml } from '../src/ui/chart';
import { getSelectedAlternative, renderAlternativesPanelHtml } from '../src/ui/placement-alternatives';
import {
  closeAlternativesState,
  createInitialState,
  evaluateState,
  findAlternativesState,
  pinBaselineState,
  selectAlternativeState,
  selectRowState,
  selectStitchState,
  setExpectedIncreasesState,
  setRowField,
} from '../src/ui/state';

// Independent brute-force test oracle using zero production imports or placement math.
function oracleAlternatives(
  width: number,
  gap: number,
  mirror: boolean,
  edge: boolean,
  origA: number,
  origB: number,
): [number, number][] {
  const [sortedA, sortedB] = origA < origB ? [origA, origB] : [origB, origA];
  const matchesRule = (a: number, b: number): boolean => {
    if (!mirror && !edge) return false;
    if (mirror && a + b !== 2 * gap + 1) return false;
    if (edge && !(a === 1 && b === width)) return false;
    return true;
  };
  if (!matchesRule(sortedA, sortedB)) return [];

  const result: [number, number][] = [];
  for (let a = 1; a < width; a++) {
    for (let b = a + 1; b <= width; b++) {
      if (a === sortedA && b === sortedB) continue;
      if (matchesRule(a, b)) result.push([a, b]);
    }
  }
  return result;
}

// Independent row formatter for test construction (does not import src/core/rule-lab).
function encodeTwoIncTestRow(width: number, a: number, b: number, direction: Direction): string {
  const ops: string[] = [];
  for (let p = 1; p <= width; p++) {
    ops.push(p === a || p === b ? 'inc' : 'sc');
  }
  if (direction === 'rtl') ops.reverse();
  const grouped: string[] = [];
  let i = 0;
  while (i < ops.length) {
    let j = i + 1;
    while (j < ops.length && ops[j] === ops[i]) j++;
    const count = j - i;
    grouped.push(count === 1 ? ops[i] : `${count}${ops[i]}`);
    i = j;
  }
  return grouped.join(' ');
}

function makePattern(
  width: number,
  marker: string,
  direction: Direction,
  text: string,
  overrides: Partial<PatternInput['rows'][0]> = {},
): PatternInput {
  return {
    width: String(width),
    marker,
    direction,
    confirmTurning: true,
    rows: [
      {
        ...emptyRow(),
        text,
        setup: 'uncounted',
        ...overrides,
      },
    ],
  };
}

describe('findPassingAlternatives', () => {
  it('matches an independent brute-force oracle across widths 2..10, all interior gaps, directions, and rule modes', () => {
    const ruleModes: Array<{ mirror: boolean; edge: boolean }> = [
      { mirror: true, edge: false },
      { mirror: false, edge: true },
      { mirror: true, edge: true },
    ];
    const directions: Direction[] = ['ltr', 'rtl'];

    for (let width = 2; width <= 10; width++) {
      for (let gap = 1; gap < width; gap++) {
        for (const { mirror, edge } of ruleModes) {
          // Find all valid original pairs according to the standalone oracle.
          const allPassingPairs: [number, number][] = [];
          for (let a = 1; a < width; a++) {
            for (let b = a + 1; b <= width; b++) {
              if (mirror && a + b !== 2 * gap + 1) continue;
              if (edge && !(a === 1 && b === width)) continue;
              allPassingPairs.push([a, b]);
            }
          }

          if (allPassingPairs.length === 0) {
            // Confirm a conflicting setup (e.g. [1, width] when mirror+edge conflict) is unsupported.
            const text = encodeTwoIncTestRow(width, 1, width, 'ltr');
            const pat = makePattern(width, String(gap), 'ltr', text, { mirror, edge, expected: String(width + 2) });
            const rep = checkPattern(pat);
            expect(findPassingAlternatives(pat.rows[0], rep.rows[0]).status).toBe('unsupported');
            continue;
          }

          // Exhaustively test every passing original pair for small widths (2..6) and the first passing pair for 7..10.
          const originalsToCheck = width <= 6 ? allPassingPairs : [allPassingPairs[0]];
          for (const [origA, origB] of originalsToCheck) {
            const expectedOracle = oracleAlternatives(width, gap, mirror, edge, origA, origB);
            for (const direction of directions) {
              for (const withExpected of [true, false]) {
                const text = encodeTwoIncTestRow(width, origA, origB, direction);
                const pat = makePattern(width, String(gap), direction, text, {
                  mirror,
                  edge,
                  expected: withExpected ? String(width + 2) : '',
                });
                const rep = checkPattern(pat);
                const res = findPassingAlternatives(pat.rows[0], rep.rows[0]);
                expect(res.status).toBe('ready');
                if (res.status !== 'ready') throw new Error('Expected ready');
                expect(res.originalPositions).toEqual([origA, origB]);
                expect(res.outputWidth).toBe(width + 2);
                expect(res.totalPairs).toBe((width * (width - 1)) / 2);
                expect(res.evaluatedPairs).toBe(res.totalPairs - 1);
                expect(res.alternatives.map(alt => alt.positions)).toEqual(expectedOracle);
                for (const alt of res.alternatives) {
                  expect(alt.outputWidth).toBe(width + 2);
                }
              }
            }
          }
        }
      }
    }
  });

  it('finds exactly 3 deterministic alternatives for width 8, gap 4, mirror [2, 7]', () => {
    const pat = makePattern(8, '4', 'ltr', 'sc inc 4sc inc sc', { mirror: true, expected: '10' });
    const rep = checkPattern(pat);
    const res = findPassingAlternatives(pat.rows[0], rep.rows[0]);

    expect(res.status).toBe('ready');
    if (res.status !== 'ready') throw new Error('Expected ready');
    expect(res.originalPositions).toEqual([2, 7]);
    expect(res.outputWidth).toBe(10);
    expect(res.totalPairs).toBe(28);
    expect(res.evaluatedPairs).toBe(27);
    expect(res.alternatives.map(a => a.positions)).toEqual([
      [1, 8],
      [3, 6],
      [4, 5],
    ]);
    expect(res.alternatives.map(a => a.text)).toEqual([
      'inc 6sc inc',
      '2sc inc 2sc inc 2sc',
      '3sc 2inc 3sc',
    ]);
    expect(res.alternatives.every(a => a.outputWidth === 10)).toBe(true);
    expect(res.alternatives[1].changedPositions).toEqual({ removed: [2, 7], added: [3, 6] });
  });

  it('returns status ready with 0 alternatives for width 8, gap 4, mirror + exact-edge [1, 8]', () => {
    const pat = makePattern(8, '4', 'ltr', 'inc 6sc inc', { mirror: true, edge: true, expected: '10' });
    const rep = checkPattern(pat);
    const res = findPassingAlternatives(pat.rows[0], rep.rows[0]);

    expect(res.status).toBe('ready');
    if (res.status !== 'ready') throw new Error('Expected ready');
    expect(res.originalPositions).toEqual([1, 8]);
    expect(res.evaluatedPairs).toBe(27);
    expect(res.alternatives).toEqual([]);
  });

  it('sorts originalPositions ascending in physical coordinates for asymmetric RTL rows', () => {
    // Width 8, gap 5, RTL: "inc 4sc inc 2sc" puts inc at physical 8 and physical 3 (3 + 8 = 11 = 2*5 + 1).
    const pat = makePattern(8, '5', 'rtl', 'inc 4sc inc 2sc', { mirror: true, expected: '10' });
    const rep = checkPattern(pat);
    // In working order, op 1 is at physical 8 and op 6 is at physical 3.
    const rawIncPositions = rep.rows[0].trace.operations
      .filter(op => op.stitch === 'inc')
      .map(op => op.inputs[0]);
    expect(rawIncPositions).toEqual([8, 3]);

    const res = findPassingAlternatives(pat.rows[0], rep.rows[0]);
    expect(res.status).toBe('ready');
    if (res.status !== 'ready') throw new Error('Expected ready');
    expect(res.direction).toBe('rtl');
    expect(res.originalPositions).toEqual([3, 8]);
    expect(res.evaluatedPairs).toBe(27);
    expect(res.alternatives.map(a => a.positions)).toEqual([
      [4, 7],
      [5, 6],
    ]);
    expect(res.alternatives.map(a => a.positions)).toEqual(
      oracleAlternatives(8, 5, true, false, 3, 8),
    );
  });

  it('supports unchecked optional expected count', () => {
    const pat = makePattern(8, '4', 'ltr', 'sc inc 4sc inc sc', { mirror: true, expected: '' });
    const rep = checkPattern(pat);
    const res = findPassingAlternatives(pat.rows[0], rep.rows[0]);
    expect(res.status).toBe('ready');
    if (res.status !== 'ready') throw new Error('Expected ready');
    expect(res.alternatives.map(a => a.positions)).toEqual([
      [1, 8],
      [3, 6],
      [4, 5],
    ]);
  });

  it('returns unsupported for out-of-scope, stopped, mixed-stitch, and failing rows', () => {
    const expectUnsupported = (pat: PatternInput, matchReason?: RegExp) => {
      const rep = checkPattern(pat);
      const res = findPassingAlternatives(pat.rows[0], rep.rows[0]);
      expect(res.status).toBe('unsupported');
      if (res.status === 'unsupported' && matchReason) {
        expect(res.reason).toMatch(matchReason);
      }
    };

    // Stopped / undefined checkedRow
    const stoppedPat = makePattern(8, '4', 'ltr', 'dc', { mirror: true });
    expect(findPassingAlternatives(stoppedPat.rows[0], checkPattern(stoppedPat).rows[0]).status).toBe('unsupported');
    expect(findPassingAlternatives(undefined, undefined).status).toBe('unsupported');

    // inc3 and dec
    expectUnsupported(makePattern(8, '4', 'ltr', 'inc3 2sc inc 4sc', { mirror: true }), /inc3/);
    expectUnsupported(makePattern(8, '4', 'ltr', 'dec inc 5sc', { mirror: true }), /dec/);

    // Wrong count of inc (3 inc, 1 inc)
    expectUnsupported(makePattern(8, '4', 'ltr', 'inc sc inc 2sc inc 2sc', { mirror: true }), /exactly two/i);
    expectUnsupported(makePattern(8, '4', 'ltr', 'sc inc 6sc', { mirror: true }), /exactly two/i);

    // Failing local rule (mirror fail, edge fail, count fail)
    expectUnsupported(makePattern(8, '4', 'ltr', '2sc inc 3sc inc sc', { mirror: true, expected: '10' }), /pass/i);
    expectUnsupported(makePattern(8, '4', 'ltr', 'sc inc 4sc inc sc', { edge: true, expected: '10' }), /pass/i);
    expectUnsupported(makePattern(8, '4', 'ltr', 'sc inc 4sc inc sc', { mirror: true, expected: '9' }), /count/i);

    // Absent primary marker when mirror enabled
    expectUnsupported(makePattern(8, '', 'ltr', 'sc inc 4sc inc sc', { mirror: true }), /marker gap/i);

    // No placement rule enabled
    expectUnsupported(makePattern(8, '4', 'ltr', 'sc inc 4sc inc sc', { mirror: false, edge: false }), /Enable mirror/i);

    // Narrowing or single-edge rules enabled
    expectUnsupported(makePattern(8, '4', 'ltr', 'sc inc 4sc inc sc', { mirror: true, edgeDec: true }), /narrowing/i);
    expectUnsupported(makePattern(8, '4', 'ltr', 'sc inc 4sc inc sc', { mirror: true, singleEdge: 'left' }), /single-edge/i);

    // Width 1 and width 25 out of scope
    expectUnsupported(makePattern(1, '', 'ltr', 'sc', { edge: true }), /at least 2/i);
    expectUnsupported(makePattern(25, '12', 'ltr', 'inc 23sc inc', { edge: true }), /2–24/);
  });

  it('enforces width 24 cap (276 pairs total, 275 evaluated) with deterministic ordering', () => {
    const pat = makePattern(MAX_ALTERNATIVE_WIDTH, '12', 'ltr', 'inc 22sc inc', {
      mirror: true,
      expected: '26',
    });
    const rep = checkPattern(pat);
    const first = findPassingAlternatives(pat.rows[0], rep.rows[0]);
    const second = findPassingAlternatives(pat.rows[0], rep.rows[0]);

    expect(first.status).toBe('ready');
    if (first.status !== 'ready' || second.status !== 'ready') throw new Error('Expected ready');
    expect(first.totalPairs).toBe(MAX_ALTERNATIVE_PAIRS);
    expect(first.totalPairs).toBe(276);
    expect(first.evaluatedPairs).toBe(275);
    expect(first.alternatives).toHaveLength(11);
    expect(first.alternatives.map(a => a.positions)).toEqual([
      [2, 23],
      [3, 22],
      [4, 21],
      [5, 20],
      [6, 19],
      [7, 18],
      [8, 17],
      [9, 16],
      [10, 15],
      [11, 14],
      [12, 13],
    ]);
    expect(second.alternatives.map(a => a.positions)).toEqual(first.alternatives.map(a => a.positions));
    expect(second.alternatives.map(a => a.text)).toEqual(first.alternatives.map(a => a.text));
  });
});

describe('alternatives UI state and read-only preview', () => {
  it('preserves pattern, baseline, past, and future while opening, selecting, and closing alternatives', () => {
    let state = createInitialState('judge-switch-2-7');
    state = pinBaselineState(state);
    state = setExpectedIncreasesState(state, 0, '2, 7');
    const beforePattern = structuredClone(state.pattern);
    const beforeBaseline = structuredClone(state.baseline);
    const beforePast = structuredClone(state.past);
    const beforeFuture = structuredClone(state.future);

    state = findAlternativesState(state);
    expect(state.alternativesResult?.status).toBe('ready');
    expect(state.selectedAlternativeIndex).toBeNull();
    expect(state.pattern).toEqual(beforePattern);
    expect(state.baseline).toEqual(beforeBaseline);
    expect(state.past).toEqual(beforePast);
    expect(state.future).toEqual(beforeFuture);

    state = selectAlternativeState(state, 1); // [3, 6]
    expect(state.selectedAlternativeIndex).toBe(1);
    expect(state.pattern).toEqual(beforePattern);
    expect(state.baseline).toEqual(beforeBaseline);
    expect(state.past).toEqual(beforePast);
    expect(state.future).toEqual(beforeFuture);

    const { report, repair, lineage } = evaluateState(state);
    const selectedAlt = getSelectedAlternative(state.alternativesResult, state.selectedAlternativeIndex)!;
    expect(selectedAlt.positions).toEqual([3, 6]);

    const panelHtml = renderAlternativesPanelHtml(
      1,
      state.alternativesResult,
      state.selectedAlternativeIndex,
      state.expectedIncreases[0] ?? null,
    );
    expect(panelHtml).toContain('<strong>3</strong> other passing placements');
    expect(panelHtml).toContain('[3, 6]');
    expect(panelHtml).toContain('Count: pass');
    expect(panelHtml).toContain('Mirror: pass');
    expect(panelHtml).toContain('Changed');
    expect(panelHtml).toContain('#2, #7 → #3, #6');
    expect(panelHtml).toContain('Expected inc: mismatch');
    expect(panelHtml).toContain('Read-only local preview');
    expect(panelHtml).toContain('not a safe repair or downstream check');
    expect(panelHtml).not.toMatch(/safe repair(?! or downstream)/i);

    const chartHtml = renderChartStageHtml(
      state.pattern,
      report,
      state.activeRowIndex,
      state.selection,
      repair,
      lineage,
      [],
      { row: 1, alternative: selectedAlt },
    );
    expect(chartHtml).toContain('data-alt-chart-preview="3,6"');
    expect(chartHtml).toContain('Preview Row 1 [3, 6]');
    expect(chartHtml).toContain('Read-only preview — draft, baseline, and undo stack unchanged; not a safe repair or downstream check');
    expect(chartHtml).toContain('✓ Count: pass');
    expect(chartHtml).toContain('✓ Mirror: pass');

    state = closeAlternativesState(state);
    expect(state.alternativesResult).toBeNull();
    expect(state.selectedAlternativeIndex).toBeNull();
    expect(state.pattern).toEqual(beforePattern);
    expect(state.baseline).toEqual(beforeBaseline);
    expect(state.past).toEqual(beforePast);
    expect(state.future).toEqual(beforeFuture);
  });

  it('clears alternative preview on draft edits and row switches', () => {
    let state = createInitialState('downstream-marker-loss');
    state = findAlternativesState(state);
    expect(state.alternativesResult).not.toBeNull();

    // Selecting row 1 (index 0) keeps current alternatives; switching to row 2 (index 1) clears them.
    state = selectStitchState(state, { row: 1, positions: [1], instruction: 1, source: 'diagram' });
    expect(state.alternativesResult).not.toBeNull();
    state = selectRowState(state, 1);
    expect(state.alternativesResult).toBeNull();
    expect(state.selectedAlternativeIndex).toBeNull();

    state = findAlternativesState(state);
    expect(state.alternativesResult).not.toBeNull();
    state = setRowField(state, 1, 'text', '2sc dec 6sc');
    expect(state.alternativesResult).toBeNull();
  });
});
