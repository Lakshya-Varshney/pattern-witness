import { describe, expect, it } from 'vitest';
import { compareBaseline, pinBaseline } from '../src/core/baseline';
import { checkPattern } from '../src/core/check';
import { EXAMPLES, clonePattern } from '../src/core/examples';
import { emptyRow, type PatternInput } from '../src/core/model';
import { renderBaselineHtml } from '../src/ui/baseline';
import { renderBaselineWitnessHtml } from '../src/ui/print';
import { clearBaselineState, createInitialState, evaluateState, moveRowState, pinBaselineState, setRowField, undoState } from '../src/ui/state';

function pattern(): PatternInput {
  return {
    width: '8', marker: '6', direction: 'ltr', confirmTurning: true,
    rows: [
      { ...emptyRow(), text: 'inc 3sc inc 3sc', expected: '10' },
      { ...emptyRow(), text: '2dec 6sc', expected: '8', mirror: true },
      { ...emptyRow(), text: '6sc 2inc', expected: '10', mirror: true },
    ],
  };
}

describe('manual draft comparison', () => {
  it('links a newly consumed marker to the unchanged decrease even when all counts agree', () => {
    const draft = pattern();
    const baseline = pinBaseline(draft)!;
    draft.rows[0].text = 'sc inc 5sc inc';
    const comparison = compareBaseline(baseline, draft, checkPattern(draft));
    expect(comparison.status).toBe('compared');
    if (comparison.status !== 'compared') return;

    expect(baseline.pattern.rows[0].text).toBe('inc 3sc inc 3sc');
    expect(comparison.rows.map(row => [row.number, row.edited, row.beforeCount, row.afterCount])).toEqual([
      [1, true, 10, 10], [2, false, 8, 8], [3, false, 10, 10],
    ]);
    expect(comparison.rows[0].markerChanges).toEqual([{ row: 1, field: 'outputGap', before: 8, after: 7 }]);
    expect(comparison.rows[2].checkChanges).toMatchObject([{ rule: 'mirror', before: 'pass', after: 'unavailable' }]);
    expect(comparison.firstRegression).toMatchObject({ row: 2, kind: 'loss' });
    expect(comparison.firstFinding).toMatchObject({ row: 2, index: 0, finding: { positions: [8, 7], operation: { instruction: 2 } } });
  });

  it('keeps existing findings out of the regression list even when the written token changes', () => {
    const draft = pattern();
    draft.rows[0].edge = true;
    const baseline = pinBaseline(draft)!;
    draft.rows[0].text = 'inc sc sc sc inc 3sc';
    const comparison = compareBaseline(baseline, draft, checkPattern(draft));
    expect(comparison).toMatchObject({ status: 'compared', firstRegression: undefined });
    expect(comparison.status === 'compared' && comparison.rows.map(row => row.number)).toEqual([1]);
  });

  it('reports count changes and newly failed checks in the edited row', () => {
    const draft = pattern();
    draft.rows = [draft.rows[0]];
    const baseline = pinBaseline(draft)!;
    draft.rows[0].text = '8sc';
    expect(compareBaseline(baseline, draft, checkPattern(draft))).toMatchObject({
      status: 'compared',
      rows: [{ number: 1, beforeCount: 10, afterCount: 8 }],
      firstRegression: { row: 1, rule: 'count', beforeVerdict: 'pass', afterVerdict: 'fail' },
    });
  });

  it('pauses for changed intent or row structure and never claims a stopped draft passes', () => {
    const draft = pattern();
    const baseline = pinBaseline(draft)!;
    draft.rows[2].mirror = false;
    expect(compareBaseline(baseline, draft, checkPattern(draft))).toMatchObject({ status: 'paused' });
    draft.rows[2].mirror = true;
    draft.rows[1].text = 'dc';
    expect(compareBaseline(baseline, draft, checkPattern(draft))).toMatchObject({ status: 'stopped', finding: { row: 2 } });
    expect(pinBaseline(draft)).toBeNull();
    draft.rows.pop();
    expect(compareBaseline(baseline, draft, checkPattern(draft))).toMatchObject({ status: 'paused' });
  });

  it('keeps the pinned baseline through undo and pauses an explicit reorder', () => {
    const pinned = pinBaselineState(createInitialState('baseline-manual-edit'));
    const revised = setRowField(pinned, 0, 'text', 'sc inc 5sc inc');
    expect(evaluateState(revised).comparison).toMatchObject({ firstRegression: { row: 2, kind: 'loss' } });
    const undone = undoState(revised);
    expect(undone.baseline).toBe(pinned.baseline);
    expect(evaluateState(undone).comparison).toMatchObject({ status: 'compared', rows: [] });
    expect(evaluateState(moveRowState(undone, 1, 1)).comparison).toEqual({ status: 'paused', reason: 'structure' });
  });

  it('renders a grayscale printable witness for the manual edit acceptance case', () => {
    const pinned = pinBaselineState(createInitialState('baseline-manual-edit'));
    const revised = setRowField(pinned, 0, 'text', 'sc inc 5sc inc');
    const ev = evaluateState(revised);
    expect(ev.comparison?.status).toBe('compared');

    const panelHtml = renderBaselineHtml(ev.comparison, !ev.report.stopped, revised.selection);
    expect(panelHtml).toContain('data-action="open-witness"');
    expect(panelHtml).toContain('Print witness');

    const witnessHtml = renderBaselineWitnessHtml(revised.baseline, revised.pattern, ev.report, ev.comparison);
    expect(witnessHtml).toContain('Baseline comparison witness');
    expect(witnessHtml).toContain('inc 3sc inc 3sc');
    expect(witnessHtml).toContain('sc inc 5sc inc');
    expect(witnessHtml).toContain('2dec 6sc');
    expect(witnessHtml).toContain('6sc 2inc');
    expect(witnessHtml).toContain('count 10');
    expect(witnessHtml).toContain('count 8');
    expect(witnessHtml).toContain('mirror shaping');
    expect(witnessHtml).toContain('All output counts match the baseline (10, 8, 10).');
    expect(witnessHtml).toContain('gap 8 → gap 7');
    expect(witnessHtml).toContain('Marker consumed');
    expect(witnessHtml).toContain('Written instruction #2 (2dec, #2 of 2)');
    expect(witnessHtml).toContain('Physical stitches 7–8');
    expect(witnessHtml).toContain('mirror shaping: pass → <strong>unavailable</strong>');
    expect(witnessHtml).toContain('LOST 7');
    expect(witnessHtml).toContain('Turning chains are uncounted');
    expect(witnessHtml).toContain('Claim scope:');
    expect(witnessHtml).toContain('does not certify the whole crochet pattern');

    const cleared = clearBaselineState({ ...revised, showWitnessModal: true });
    expect(cleared.showWitnessModal).toBe(false);
    expect(cleared.baseline).toBeNull();
  });

  it('never renders a completed verdict or witness button when unpinned, paused, or stopped', () => {
    const pinned = pinBaselineState(createInitialState('baseline-manual-edit'));

    const unpinnedHtml = renderBaselineHtml(null, true, null);
    expect(unpinnedHtml).not.toContain('data-action="open-witness"');
    expect(renderBaselineWitnessHtml(null, pinned.pattern, evaluateState(pinned).report, null))
      .toContain('Comparison witness unavailable');

    const pausedState = setRowField(pinned, 1, 'mirror', false);
    const pausedEval = evaluateState(pausedState);
    expect(pausedEval.comparison?.status).toBe('paused');
    expect(renderBaselineHtml(pausedEval.comparison, true, null)).not.toContain('data-action="open-witness"');
    const pausedWitness = renderBaselineWitnessHtml(pausedState.baseline, pausedState.pattern, pausedEval.report, pausedEval.comparison);
    expect(pausedWitness).toContain('Comparison paused.');
    expect(pausedWitness).toContain('No completed comparison verdict can be printed.');
    expect(pausedWitness).not.toContain('All output counts match');

    const stoppedState = setRowField(pinned, 0, 'text', '\u202Edc');
    const stoppedEval = evaluateState(stoppedState);
    expect(stoppedEval.comparison?.status).toBe('stopped');
    expect(renderBaselineHtml(stoppedEval.comparison, false, null)).not.toContain('data-action="open-witness"');
    const stoppedWitness = renderBaselineWitnessHtml(stoppedState.baseline, stoppedState.pattern, stoppedEval.report, stoppedEval.comparison);
    expect(stoppedWitness).toContain('Draft trace stopped at Row 1.');
    expect(stoppedWitness).toContain('U+202E');
    expect(stoppedWitness).not.toContain('\u202E');
    expect(stoppedWitness).toContain('No completed comparison verdict can be printed.');
    expect(stoppedWitness).not.toContain('All output counts match');
  });

  it('reports shaping placement changes even when count, mirror verdict, and marker gap still agree', () => {
    const base: PatternInput = {
      width: '8',
      marker: '4',
      direction: 'ltr',
      confirmTurning: true,
      rows: [{ ...emptyRow(), text: 'sc inc 4sc inc sc', expected: '10', mirror: true, setup: 'uncounted' }],
    };
    const draft: PatternInput = {
      ...base,
      rows: [{ ...base.rows[0], text: '2sc inc 2sc inc 2sc' }],
    };
    const comparison = compareBaseline(pinBaseline(base)!, draft, checkPattern(draft));
    expect(comparison.status).toBe('compared');
    if (comparison.status !== 'compared') return;
    expect(comparison.allCountsMatch).toBe(true);
    expect(comparison.firstRegression).toBeUndefined();
    expect(comparison.rows[0].markerChanges).toEqual([]);
    expect(comparison.rows[0].checkChanges).toEqual([]);
    expect(comparison.rows[0].placementDiff).toMatchObject({
      row: 1,
      removed: [
        { stitch: 'inc', positions: [2], instruction: 2, token: 'inc' },
        { stitch: 'inc', positions: [7], instruction: 7, token: 'inc' },
      ],
      added: [
        { stitch: 'inc', positions: [3], instruction: 3, token: 'inc' },
        { stitch: 'inc', positions: [6], instruction: 6, token: 'inc' },
      ],
    });
    const html = renderBaselineHtml(comparison, true, null);
    expect(html).toContain('difference for author review');
    expect(html).toContain('data-placement-side="baseline"');
    expect(html).toContain('data-placement-side="draft"');
    expect(html).toContain('data-positions="3"');
    expect(html).toContain('data-positions="6"');
    expect(html).toContain('data-action="select-cell"');

    // Printed witness card must also show the silent shaping relocation.
    const printed = renderBaselineWitnessHtml(pinBaseline(base), draft, checkPattern(draft), comparison);
    expect(printed).toContain('Placement review:');
    expect(printed).toContain('inc@2, inc@7');
    expect(printed).toContain('inc@3, inc@6');
  });

  it('treats equivalent notation as identical placement and detects R->L and dec span shifts', () => {
    const base: PatternInput = {
      width: '8',
      marker: '4',
      direction: 'ltr',
      confirmTurning: true,
      rows: [{ ...emptyRow(), text: 'sc inc 4sc inc sc', expected: '10', mirror: true, setup: 'uncounted' }],
    };
    const equiv: PatternInput = {
      ...base,
      rows: [{ ...base.rows[0], text: 'sc inc sc sc sc sc inc sc' }],
    };
    const eqComp = compareBaseline(pinBaseline(base)!, equiv, checkPattern(equiv));
    expect(eqComp.status === 'compared' && eqComp.rows[0].placementDiff).toBeUndefined();
    expect(renderBaselineHtml(eqComp, true, null)).toContain('Equivalent shaping placement');

    const rtlBase: PatternInput = {
      width: '8',
      marker: '',
      direction: 'rtl',
      confirmTurning: true,
      rows: [{ ...emptyRow(), text: '2sc inc 3sc inc sc', setup: 'uncounted' }],
    };
    const rtlDraft: PatternInput = {
      ...rtlBase,
      rows: [{ ...rtlBase.rows[0], text: 'sc inc 3sc inc 2sc' }],
    };
    const rtlComp = compareBaseline(pinBaseline(rtlBase)!, rtlDraft, checkPattern(rtlDraft));
    expect(rtlComp.status === 'compared' && rtlComp.rows[0].placementDiff).toMatchObject({
      removed: [
        { stitch: 'inc', positions: [2], instruction: 7 },
        { stitch: 'inc', positions: [6], instruction: 3 },
      ],
      added: [
        { stitch: 'inc', positions: [3], instruction: 6 },
        { stitch: 'inc', positions: [7], instruction: 2 },
      ],
    });

    const decBase: PatternInput = {
      width: '8',
      marker: '',
      direction: 'ltr',
      confirmTurning: true,
      rows: [{ ...emptyRow(), text: 'dec 6sc', setup: 'uncounted' }],
    };
    const decDraft: PatternInput = {
      ...decBase,
      rows: [{ ...decBase.rows[0], text: 'sc dec 5sc' }],
    };
    const decComp = compareBaseline(pinBaseline(decBase)!, decDraft, checkPattern(decDraft));
    expect(decComp.status === 'compared' && decComp.rows[0].placementDiff).toMatchObject({
      removed: [{ stitch: 'dec', positions: [1, 2], instruction: 1, token: 'dec' }],
      added: [{ stitch: 'dec', positions: [2, 3], instruction: 2, token: 'dec' }],
    });
    expect(renderBaselineHtml(decComp, true, null)).toContain('dec @ 2–3');
  });

  it('renders aligned physical ruler distinguishing marker shift, consumption, and placement review', () => {
    const manual = EXAMPLES.find(ex => ex.id === 'baseline-manual-edit')!;
    const baseSnap = pinBaseline(manual.pattern)!;
    const draft = clonePattern(manual.pattern);
    draft.rows[0].text = 'sc inc 5sc inc';
    const draftReport = checkPattern(draft);
    const comp = compareBaseline(baseSnap, draft, draftReport);
    const html = renderBaselineHtml(comp, true, null, '', draft.rows.length, baseSnap, draftReport);
    expect(html).toContain('data-aligned-ruler');
    expect(html).toContain('Output marker: gap 8 → gap 7');
    expect(html).toContain('Marker consumed');
    expect(html).toContain('data-row="2" data-instruction="2" data-positions="7,8"');

    // Silent shaping move stays labeled Placement review rather than a check failure or marker loss.
    const silentBase: PatternInput = {
      width: '8',
      marker: '4',
      direction: 'ltr',
      confirmTurning: true,
      rows: [{ ...emptyRow(), text: 'sc inc 4sc inc sc', expected: '10', mirror: true, setup: 'uncounted' }],
    };
    const silentDraft: PatternInput = {
      ...silentBase,
      rows: [{ ...silentBase.rows[0], text: '2sc inc 2sc inc 2sc' }],
    };
    const silentSnap = pinBaseline(silentBase)!;
    const silentReport = checkPattern(silentDraft);
    const silentComp = compareBaseline(silentSnap, silentDraft, silentReport);
    const silentHtml = renderBaselineHtml(silentComp, true, null, '', 1, silentSnap, silentReport);
    expect(silentHtml).toContain('Placement review');
    expect(silentHtml).not.toContain('Marker consumed');
    expect(silentHtml).not.toContain('Check regressed');
  });

  it('labels a new finding as a regression even when the mirror verdict was already failing', () => {
    const base = clonePattern(EXAMPLES[0].pattern);
    base.rows[0].text = 'sc inc 5sc inc';
    const draft = clonePattern(base);
    draft.rows[0].text = 'sc inc 3sc inc 2sc';
    const snapshot = pinBaseline(base)!;
    const report = checkPattern(draft);
    expect(snapshot.report.rows[0].checks.mirror.verdict).toBe('fail');
    expect(report.rows[0].checks.mirror.verdict).toBe('fail');
    const comparison = compareBaseline(snapshot, draft, report);
    expect(comparison).toMatchObject({ firstFinding: { finding: { positions: [6] } } });
    const html = renderBaselineHtml(comparison, true, null, '', 1, snapshot, report);
    expect(html).toContain('Check regressed');
    expect(html).not.toContain('↔ Placement review');
  });
});
