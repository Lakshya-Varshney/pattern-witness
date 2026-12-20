import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { compareExpectedIncreases, parseExpectedIncreases } from '../src/core/expected-increases';
import { serializePatternJson } from '../src/core/io';
import type { PatternInput } from '../src/core/model';
import { serializeWitnessCase } from '../src/core/witness-file';
import { renderFabricRowHtml } from '../src/ui/diagram';
import { renderExpectedIncreasesHtml } from '../src/ui/expected-increases';
import {
  clearExpectedIncreasesState,
  createInitialState,
  importPatternState,
  loadExampleState,
  moveRowState,
  redoState,
  setExpectedIncreasesState,
  setFoundationField,
  setRowField,
  undoState,
} from '../src/ui/state';

describe('expected increase positions', () => {
  it('matches the judge fixture at 2 & 7 and reports missing 2, 7 / unexpected 3, 6 when shifted', () => {
    const base: PatternInput = {
      width: '8',
      marker: '4',
      direction: 'ltr',
      confirmTurning: true,
      rows: [{ text: 'sc inc 4sc inc sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' }],
    };
    const parsed = parseExpectedIncreases('2, 7', 8);
    expect(parsed).toEqual({ positions: [2, 7] });
    if ('error' in parsed) throw new Error(parsed.error);

    const matchReport = checkPattern(base);
    expect(matchReport.rows[0].checks.count.verdict).toBe('pass');
    expect(matchReport.rows[0].checks.mirror.verdict).toBe('pass');
    expect(compareExpectedIncreases(matchReport.rows[0], parsed.positions)).toMatchObject({
      status: 'match',
      expected: [2, 7],
      matched: [2, 7],
      missing: [],
      unexpected: [],
    });

    const moved: PatternInput = {
      ...base,
      rows: [{ ...base.rows[0], text: '2sc inc 2sc inc 2sc' }],
    };
    const movedReport = checkPattern(moved);
    expect(movedReport.rows[0].checks.count.verdict).toBe('pass');
    expect(movedReport.rows[0].checks.mirror.verdict).toBe('pass');
    const diff = compareExpectedIncreases(movedReport.rows[0], parsed.positions);
    expect(diff.status).toBe('mismatch');
    if (diff.status !== 'mismatch') throw new Error('expected mismatch');
    expect(diff.expected).toEqual([2, 7]);
    expect(diff.observed.map(o => o.position)).toEqual([3, 6]);
    expect(diff.missing).toEqual([2, 7]);
    expect(diff.unexpected.map(u => u.position)).toEqual([3, 6]);
    expect(diff.unexpected[0]).toMatchObject({ position: 3, instruction: 3, token: 'inc' });

    // Missing highlight must NOT highlight any written token as an inc or mark the cell selected.
    const diagram = renderFabricRowHtml(
      moved,
      movedReport.rows[0],
      { row: 1, positions: [2], source: 'expected-missing' },
      null,
      new Set(),
    );
    expect(diagram).toContain('missing-highlight');
    expect(diagram).toContain('cell-flag-miss');
    expect(diagram).not.toContain('token-chip highlighted');
    expect(diagram).not.toContain('fabric-cell stitch-sc highlighted');
  });

  it('tracks asymmetric right-to-left physical positions (2 and 6 on width 8)', () => {
    const rtl: PatternInput = {
      width: '8',
      marker: '4',
      direction: 'rtl',
      confirmTurning: true,
      rows: [{ text: '2sc inc 3sc inc sc', expected: '10', replacement: '', mirror: false, edge: false, setup: 'uncounted' }],
    };
    const report = checkPattern(rtl);
    const result = compareExpectedIncreases(report.rows[0], [2, 6]);
    expect(result.status).toBe('match');
    if (result.status !== 'match') throw new Error('expected match');
    expect(result.observed.map(o => o.position)).toEqual([2, 6]);
    // Reversed positions (3, 7) must NOT match.
    const reversed = compareExpectedIncreases(report.rows[0], [3, 7]);
    expect(reversed.status).toBe('mismatch');
    if (reversed.status !== 'mismatch') throw new Error('expected mismatch');
    expect(reversed.missing).toEqual([3, 7]);
    expect(reversed.unexpected.map(u => u.position)).toEqual([2, 6]);
  });

  it('reports unavailable for stopped rows, inc3 rows, and dec rows', () => {
    expect(compareExpectedIncreases(undefined, [2, 7]).status).toBe('unavailable');

    const inc3: PatternInput = {
      width: '4',
      marker: '',
      direction: 'ltr',
      confirmTurning: true,
      rows: [{ text: 'inc3 3sc', expected: '', replacement: '', mirror: false, edge: false, setup: 'uncounted' }],
    };
    const inc3Res = compareExpectedIncreases(checkPattern(inc3).rows[0], [1]);
    expect(inc3Res.status).toBe('unavailable');
    if (inc3Res.status === 'unavailable') expect(inc3Res.reason).toContain('inc3');

    const dec: PatternInput = {
      width: '4',
      marker: '',
      direction: 'ltr',
      confirmTurning: true,
      rows: [{ text: 'dec inc sc', expected: '', replacement: '', mirror: false, edge: false, setup: 'uncounted' }],
    };
    const decRes = compareExpectedIncreases(checkPattern(dec).rows[0], [3]);
    expect(decRes.status).toBe('unavailable');
    if (decRes.status === 'unavailable') expect(decRes.reason).toContain('dec');
  });

  it('rejects empty, duplicate, out-of-range, zero-padded, and malformed positions', () => {
    expect('error' in parseExpectedIncreases('', 8)).toBe(true);
    expect('error' in parseExpectedIncreases('   ', 8)).toBe(true);
    expect('error' in parseExpectedIncreases('2, 2', 8)).toBe(true);
    expect('error' in parseExpectedIncreases('0, 7', 8)).toBe(true);
    expect('error' in parseExpectedIncreases('2, 9', 8)).toBe(true);
    expect('error' in parseExpectedIncreases('02, 7', 8)).toBe(true);
    expect('error' in parseExpectedIncreases('2, abc', 8)).toBe(true);
    expect('error' in parseExpectedIncreases('2\u00a07', 8)).toBe(true);
    expect(parseExpectedIncreases('7 2', 8)).toEqual({ positions: [2, 7] });
  });

  it('keeps target on same-row edits, requires reconfirm on width or row identity change, and stays session-only', () => {
    let s = createInitialState('judge-switch-2-7');
    s = setExpectedIncreasesState(s, 0, '2, 7');
    expect(s.expectedIncreases[0]?.needsReconfirm).toBe(false);

    // Same-row text edit keeps target active.
    s = setRowField(s, 0, 'text', '2sc inc 2sc inc 2sc');
    expect(s.expectedIncreases[0]?.needsReconfirm).toBe(false);
    expect(s.expectedIncreases[0]?.positions).toEqual([2, 7]);

    // Serialized pattern & witness files remain 100% compatible with no extra fields.
    expect(serializePatternJson(s.pattern)).not.toContain('expectedIncreases');
    expect(serializeWitnessCase(s.pattern, s.pattern)).not.toContain('expectedIncreases');

    // Width change triggers reconfirmation.
    let w = setFoundationField(s, 'width', '9');
    w = setRowField(w, 0, 'text', '2sc inc 3sc inc 2sc');
    expect(w.expectedIncreases[0]?.needsReconfirm).toBe(true);
    expect(w.expectedIncreases[0]?.reconfirmReason).toBe('width');
    const reconfirmHtml = renderExpectedIncreasesHtml(1, checkPattern(w.pattern).rows[0], w.expectedIncreases[0], '', '', null);
    expect(reconfirmHtml).toContain('Reconfirmation required');
    w = setExpectedIncreasesState(w, 0, '3, 7');
    expect(w.expectedIncreases[0]?.needsReconfirm).toBe(false);
    expect(w.expectedIncreases[0]?.inputWidth).toBe(9);
    expect(w.expectedIncreases[0]?.positions).toEqual([3, 7]);

    // Loading a new example changes row identity and requires reconfirmation.
    const loaded = loadExampleState(s, 'eight-stitch-rtl');
    expect(loaded.expectedIncreases[0]?.needsReconfirm).toBe(true);
    expect(loaded.expectedIncreases[0]?.reconfirmReason).toBe('row');

    // Reordering rows changes row identity at index 0.
    let multi = createInitialState('downstream-marker-loss');
    multi = setExpectedIncreasesState(multi, 0, '1, 5');
    multi = moveRowState(multi, 0, 1);
    expect(multi.expectedIncreases[0]?.needsReconfirm).toBe(true);
    expect(multi.expectedIncreases[0]?.reconfirmReason).toBe('row');

    const cleared = clearExpectedIncreasesState(multi, 0);
    expect(cleared.expectedIncreases[0]).toBeUndefined();
  });

  it('restores row identities on Undo and Redo so same-width rows cannot inherit a target', () => {
    const initial = createInitialState();
    const row = { ...initial.pattern.rows[0], expected: '8' };
    const before = importPatternState(initial, {
      ...initial.pattern,
      rows: [{ ...row, text: '8sc' }, { ...row, text: '4sc 4sc' }],
    });
    const moved = moveRowState(before, 0, 1);
    const confirmed = setExpectedIncreasesState(moved, 0, '2');
    const undone = undoState(confirmed);
    expect(undone.pattern.rows[0].text).toBe('8sc');
    expect(undone.rowIds).toEqual(before.rowIds);
    expect(undone.expectedIncreases[0]).toMatchObject({ needsReconfirm: true, reconfirmReason: 'row' });

    const redone = redoState(setExpectedIncreasesState(undone, 0, '7'));
    expect(redone.pattern.rows[0].text).toBe('4sc 4sc');
    expect(redone.rowIds).toEqual(moved.rowIds);
    expect(redone.expectedIncreases[0]).toMatchObject({ needsReconfirm: true, reconfirmReason: 'row' });
  });
});
