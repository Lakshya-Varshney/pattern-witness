import { describe, expect, it } from 'vitest';
import {
  buildAlternativeWitness,
  replayAllPassingAlternatives,
  replayAlternativePlacement,
} from '../src/core/alternative-replay';
import { checkPattern } from '../src/core/check';
import { EXAMPLES, clonePattern } from '../src/core/examples';
import type { PatternInput } from '../src/core/model';
import { findPassingAlternatives } from '../src/core/placement-alternatives';
import { parseWitnessCaseJson } from '../src/core/witness-file';
import { renderChartStageHtml } from '../src/ui/chart';
import { renderAlternativesPanelHtml } from '../src/ui/placement-alternatives';
import {
  closeAlternativesState,
  createInitialState,
  evaluateState,
  findAlternativesState,
  pinBaselineState,
  replayAlternativesState,
  selectAlternativeState,
  setExpectedIncreasesState,
  setRowField,
  toggleAlternativeConsequenceState,
} from '../src/ui/state';

function twoRowFixture(): PatternInput {
  const ex = EXAMPLES.find(e => e.id === 'two-row-alt-marker-loss');
  if (!ex) throw new Error('Missing two-row-alt-marker-loss fixture');
  return clonePattern(ex.pattern);
}

describe('downstream replay of passing placement alternatives', () => {
  it('reproduces the reviewed two-row fixture exactly ([1,8] clean; [3,6] and [4,5] lose origin gap 6 at Row 2 dec 8–9)', () => {
    const pattern = twoRowFixture();
    const baseReport = checkPattern(pattern);
    expect(baseReport.rows.map(r => r.trace.outputWidth)).toEqual([10, 9]);
    expect(baseReport.rows[0].trace.outputGaps).toEqual([5, 7]);
    expect(baseReport.rows[1].trace.lostGaps).toEqual([]);

    const altResult = findPassingAlternatives(pattern.rows[0], baseReport.rows[0]);
    expect(altResult.status).toBe('ready');
    if (altResult.status !== 'ready') throw new Error('Expected ready');
    expect(altResult.alternatives.map(a => a.positions)).toEqual([
      [1, 8],
      [3, 6],
      [4, 5],
    ]);

    const outcomes = replayAllPassingAlternatives(pattern, baseReport, altResult);
    expect(outcomes).toHaveLength(3);

    // [1, 8]: inc 6sc inc -> secondary marker stays at gap 7, no new regression.
    const clean = outcomes[0];
    expect(clean.status).toBe('no-regression');
    if (clean.status !== 'no-regression') throw new Error('Expected no-regression');
    expect(clean.rowCountsAfter).toEqual([10, 9]);
    expect(clean.localRow.checks.mirror.verdict).toBe('pass');
    expect(clean.candidateReport.rows[0].trace.outputGaps).toEqual([5, 7]);
    expect(clean.firstConsequence).toBeNull();
    expect(clean.newRegressions).toEqual([]);

    // [3, 6] and [4, 5]: secondary marker (origin foundation gap 6) shifts 7 -> 8 and Row 2 dec (instr #2) consumes 8–9.
    for (const lossOutcome of [outcomes[1], outcomes[2]]) {
      expect(lossOutcome.status).toBe('regression');
      if (lossOutcome.status !== 'regression') throw new Error('Expected regression');
      expect(lossOutcome.rowCountsBefore).toEqual([10, 9]);
      expect(lossOutcome.rowCountsAfter).toEqual([10, 9]);
      expect(lossOutcome.localRow.checks.mirror.verdict).toBe('pass');
      expect(lossOutcome.candidateReport.rows[0].trace.outputGaps).toEqual([5, 8]);
      // Primary marker (gap 5) survives Row 2.
      expect(lossOutcome.candidateReport.rows[1].trace.outputGaps).toHaveLength(1);
      const fc = lossOutcome.firstConsequence!;
      expect(fc.regression.row).toBe(2);
      expect(fc.regression.kind).toBe('loss');
      expect(fc.finding?.markerOrigin).toEqual({ row: 0, gap: 6 });
      expect(fc.finding?.operation?.source.token).toBe('dec');
      expect(fc.finding?.operation?.instruction).toBe(2);
      expect([...(fc.finding?.positions ?? [])].sort((a, b) => a - b)).toEqual([8, 9]);
      expect(fc.previousGap).toBe(7);
      expect(fc.candidateGap).toBe(8);
      expect(lossOutcome.shiftedMarkers.map(({ row, field, before, after }) => ({ row, field, before, after }))).toEqual([
        { row: 1, field: 'outputGap', before: 7, after: 8 },
        { row: 2, field: 'inputGap', before: 7, after: 8 },
      ]);
    }

    // Export regression as v1 witness and confirm parseWitnessCaseJson reproduces Row 2 dec 8–9.
    const witness = buildAlternativeWitness(pattern, outcomes[1]);
    expect('error' in witness).toBe(false);
    if ('error' in witness) throw new Error(witness.error);
    expect(witness.focused).toBe(false);
    const replayed = parseWitnessCaseJson(witness.json);
    expect('error' in replayed).toBe(false);
    if ('error' in replayed || replayed.comparison.status !== 'compared') throw new Error('Expected compared witness');
    expect(replayed.comparison.firstRegression?.row).toBe(2);
    expect(replayed.comparison.firstRegression?.kind).toBe('loss');
    expect(replayed.comparison.firstFinding?.finding.markerOrigin).toEqual({ row: 0, gap: 6 });
    expect([...(replayed.comparison.firstFinding?.finding.positions ?? [])].sort((a, b) => a - b)).toEqual([8, 9]);
  });

  it('keeps pre-existing marker losses separate from newly introduced regressions', () => {
    // Baseline row 1 [4, 5] already shifts foundation gap 6 -> 8 so Row 2 (R->L sc dec 7sc) loses it.
    const preExisting: PatternInput = {
      width: '8',
      marker: '4, 6',
      direction: 'ltr',
      confirmTurning: true,
      rows: [
        { text: '3sc 2inc 3sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
        { text: 'sc dec 7sc', expected: '9', replacement: '', mirror: false, edge: false, setup: 'uncounted' },
      ],
    };
    const baseReport = checkPattern(preExisting);
    expect(baseReport.rows[1].trace.lostGaps.map(l => l.gap)).toEqual([8]);

    const altResult = findPassingAlternatives(preExisting.rows[0], baseReport.rows[0]);
    expect(altResult.status).toBe('ready');
    if (altResult.status !== 'ready') throw new Error('Expected ready');
    // [3, 6] produces the exact same gap 6 -> 8 loss (pre-existing, NOT a new regression).
    const alt36 = altResult.alternatives.find(a => a.positions[0] === 3 && a.positions[1] === 6)!;
    const sameLoss = replayAlternativePlacement(preExisting, baseReport, 1, alt36);
    expect(sameLoss.status).toBe('no-regression');
    if (sameLoss.status !== 'no-regression') throw new Error('Expected no-regression');
    expect(sameLoss.preExistingFindings.some(f => f.kind === 'loss')).toBe(true);
    expect(sameLoss.newRegressions).toEqual([]);
  });

  it('reports unavailable when a later row stops tracing and clears stale replay on edit', () => {
    const brokenDownstream = twoRowFixture();
    brokenDownstream.rows[1].text = 'dc';
    const baseReport = checkPattern(brokenDownstream);
    const altResult = findPassingAlternatives(brokenDownstream.rows[0], baseReport.rows[0]);
    expect(altResult.status).toBe('ready');
    if (altResult.status !== 'ready') throw new Error('Expected ready');
    const unavailable = replayAlternativePlacement(brokenDownstream, baseReport, 1, altResult.alternatives[0]);
    expect(unavailable.status).toBe('unavailable');
    if (unavailable.status === 'unavailable') {
      expect(unavailable.stoppedRow).toBe(2);
      expect(unavailable.reason).toMatch(/row 2/i);
    }

    // Read-only UI state keeps draft, Intent Tests, baseline, and undo stack untouched; edits invalidate replay.
    let state = createInitialState('two-row-alt-marker-loss');
    state = pinBaselineState(state);
    state = setExpectedIncreasesState(state, 0, '2, 7');
    const snap = structuredClone({
      pattern: state.pattern,
      baseline: state.baseline,
      expectedIncreases: state.expectedIncreases,
      past: state.past,
      future: state.future,
    });
    state = findAlternativesState(state);
    state = replayAlternativesState(state);
    state = selectAlternativeState(state, 1);
    state = toggleAlternativeConsequenceState(state);
    expect(state.alternativeConsequenceFocused).toBe(true);
    expect(state.pattern).toEqual(snap.pattern);
    expect(state.baseline).toEqual(snap.baseline);
    expect(state.expectedIncreases).toEqual(snap.expectedIncreases);
    expect(state.past).toEqual(snap.past);
    expect(state.future).toEqual(snap.future);

    const { report, repair, lineage } = evaluateState(state);
    const panelHtml = renderAlternativesPanelHtml(
      1,
      state.alternativesResult,
      state.selectedAlternativeIndex,
      state.expectedIncreases[0] ?? null,
      state.alternativeReplays,
      state.alternativeConsequenceFocused,
    );
    expect(panelHtml).toContain('▲ Marker consumed');
    expect(panelHtml).toContain('origin: foundation gap 6');
    expect(panelHtml).toContain('Gap 7 → 8');
    expect(panelHtml).toContain('Download witness case');

    const chartHtml = renderChartStageHtml(
      state.pattern,
      report,
      state.activeRowIndex,
      state.selection,
      repair,
      lineage,
      [],
      {
        row: 1,
        alternative: state.alternativesResult!.status === 'ready' ? state.alternativesResult!.alternatives[1] : undefined as never,
        replay: state.alternativeReplays![1],
        consequenceFocused: true,
      },
    );
    expect(chartHtml).toContain('data-alt-downstream-row="2"');
    expect(chartHtml).toContain('physical 8–9');

    // Editing invalidates the open replay.
    state = setRowField(state, 0, 'text', 'inc 6sc inc');
    expect(state.alternativesResult).toBeNull();
    expect(state.alternativeReplays).toBeNull();
    expect(state.alternativeConsequenceFocused).toBe(false);
    expect(closeAlternativesState(state).alternativeReplays).toBeNull();
  });

  it('builds a focused witness prefix when later rows follow a replayed regression', () => {
    const threeRow = twoRowFixture();
    threeRow.rows.push({ text: '9sc', expected: '9', replacement: '', mirror: false, edge: false, setup: 'uncounted' });
    const baseReport = checkPattern(threeRow);
    const altResult = findPassingAlternatives(threeRow.rows[0], baseReport.rows[0]);
    if (altResult.status !== 'ready') throw new Error('Expected ready');
    const outcome = replayAlternativePlacement(threeRow, baseReport, 1, altResult.alternatives[1]);
    const witness = buildAlternativeWitness(threeRow, outcome);
    expect('error' in witness).toBe(false);
    if ('error' in witness) throw new Error(witness.error);
    expect(witness.focused).toBe(true);
    expect(witness.throughRow).toBe(2);
    expect(witness.omittedRows).toBe(1);
  });
});
