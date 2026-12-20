import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { compareExpectedIncreases } from '../src/core/expected-increases';
import {
  INTENT_TEST_FORMAT,
  INTENT_TEST_VERSION,
  buildIntentTestEnvelope,
  serializeIntentTest,
  type IntentTestEnvelope,
} from '../src/core/intent-test';
import { emptyRow, type PatternInput } from '../src/core/model';
import { renderFabricRowHtml } from '../src/ui/diagram';
import { renderExpectedIncreasesHtml } from '../src/ui/expected-increases';
import {
  buildIntentDownloadFilename,
  canSaveIntentTest,
  createMismatchDemoEnvelope,
  evaluateCandidateIntentFile,
  renderIntentPreviewHtml,
} from '../src/ui/intent-test';
import {
  createInitialState,
  evaluateState,
  loadIntentTestState,
  loadMismatchDemoState,
  pinBaselineState,
  redoState,
  setExpectedIncreasesState,
  setFoundationField,
  setRowField,
  undoState,
} from '../src/ui/state';

function makeEnvelope(
  patternOverrides: Partial<PatternInput> = {},
  rowOverrides: Partial<PatternInput['rows'][0]> = {},
  targetOverrides: Partial<IntentTestEnvelope['target']> = {},
): IntentTestEnvelope {
  return {
    format: INTENT_TEST_FORMAT,
    version: INTENT_TEST_VERSION,
    pattern: {
      width: '8',
      marker: '4',
      direction: 'ltr',
      confirmTurning: true,
      ...patternOverrides,
      rows: [
        {
          ...emptyRow(),
          text: 'sc inc 4sc inc sc',
          expected: '10',
          mirror: true,
          setup: 'uncounted',
          ...rowOverrides,
        },
      ],
    },
    target: {
      row: 1,
      inputWidth: 8,
      increases: [2, 7],
      ...targetOverrides,
    },
  };
}

describe('intent test UI helpers and state transitions', () => {
  it('gates canSaveIntentTest strictly on confirmed, matching, traced sc/inc rows (including verified mismatch)', () => {
    const state = setExpectedIncreasesState(createInitialState('judge-switch-2-7'), 0, '2, 7');
    const target = state.expectedIncreases[0]!;
    const matchRow = checkPattern(state.pattern).rows[0];
    expect(canSaveIntentTest(matchRow, target, undefined, '', false)).toBe(true);
    expect(canSaveIntentTest(matchRow, target, ' 2, 7 ', '', false)).toBe(true);

    // Verified mismatch on the row is still saveable.
    const mismatchRow = checkPattern({
      ...state.pattern,
      rows: [{ ...state.pattern.rows[0], text: '2sc inc 2sc inc 2sc' }],
    }).rows[0];
    expect(canSaveIntentTest(mismatchRow, target, undefined, '', false)).toBe(true);

    // Unconfirmed, edited draft, errored, stopped, width mismatch, or inc3/dec rows cannot save.
    expect(canSaveIntentTest(matchRow, null, undefined, '', false)).toBe(false);
    expect(canSaveIntentTest(matchRow, { ...target, needsReconfirm: true }, undefined, '', false)).toBe(false);
    expect(canSaveIntentTest(matchRow, target, '2, 6', '', false)).toBe(false);
    expect(canSaveIntentTest(matchRow, target, undefined, 'Invalid position', false)).toBe(false);
    expect(canSaveIntentTest(matchRow, target, undefined, '', true)).toBe(false);
    expect(canSaveIntentTest(undefined, target, undefined, '', false)).toBe(false);

    const widerRow = checkPattern({
      ...state.pattern,
      width: '9',
      rows: [{ ...state.pattern.rows[0], text: 'sc inc 5sc inc sc' }],
    }).rows[0];
    expect(canSaveIntentTest(widerRow, target, undefined, '', false)).toBe(false);

    for (const badText of ['inc3 6sc', 'dec 6sc']) {
      const unsupportedRow = checkPattern({
        ...state.pattern,
        rows: [{ ...state.pattern.rows[0], text: badText, mirror: false }],
      }).rows[0];
      expect(canSaveIntentTest(unsupportedRow, target, undefined, '', false)).toBe(false);
    }

    expect(buildIntentDownloadFilename('judge-switch-2-7', 1)).toBe('judge-switch-2-7-r1-intent-test.json');
    expect(buildIntentDownloadFilename('', 3)).toBe('pattern-witness-r3-intent-test.json');
  });

  it('evaluates candidate intent files and offers Load button only for match and mismatch previews', () => {
    const matchPreview = evaluateCandidateIntentFile('match.json', serializeIntentTest(makeEnvelope()));
    expect(matchPreview.status).toBe('ready');
    if (matchPreview.status === 'ready') expect(matchPreview.result.outcome.status).toBe('match');
    const matchHtml = renderIntentPreviewHtml(matchPreview);
    expect(matchHtml).toContain('data-intent-preview="match"');
    expect(matchHtml).toContain('data-action="confirm-load-intent"');

    const mismatchPreview = evaluateCandidateIntentFile(
      'mismatch.json',
      serializeIntentTest(makeEnvelope({}, { text: '2sc inc 2sc inc 2sc' })),
    );
    expect(mismatchPreview.status).toBe('ready');
    if (mismatchPreview.status === 'ready') expect(mismatchPreview.result.outcome.status).toBe('mismatch');
    const mismatchHtml = renderIntentPreviewHtml(mismatchPreview);
    expect(mismatchHtml).toContain('data-intent-preview="mismatch"');
    expect(mismatchHtml).toContain('data-action="confirm-load-intent"');
    expect(mismatchHtml).toContain('#3 (inc)');

    const unavailablePreview = evaluateCandidateIntentFile(
      'inc3.json',
      serializeIntentTest(makeEnvelope({ width: '4', marker: '' }, { text: 'inc3 3sc', expected: '6', mirror: false }, { inputWidth: 4, increases: [1] })),
    );
    expect(unavailablePreview.status).toBe('ready');
    if (unavailablePreview.status === 'ready') expect(unavailablePreview.result.outcome.status).toBe('unavailable');
    const unavailableHtml = renderIntentPreviewHtml(unavailablePreview);
    expect(unavailableHtml).toContain('data-intent-preview="unavailable"');
    expect(unavailableHtml).not.toContain('data-action="confirm-load-intent"');
    expect(unavailableHtml).toContain('data-action="cancel-load-intent"');

    const errorPreview = evaluateCandidateIntentFile('bad.json', '{not json');
    expect(errorPreview.status).toBe('error');
    const errorHtml = renderIntentPreviewHtml(errorPreview);
    expect(errorHtml).toContain('data-intent-preview="error"');
    expect(errorHtml).not.toContain('data-action="confirm-load-intent"');
    expect(errorHtml).toContain('data-action="cancel-load-intent"');

    const panelHtml = renderExpectedIncreasesHtml(1, undefined, null, undefined, '', null, false, unavailablePreview);
    expect(panelHtml).toContain('data-intent-preview="unavailable"');
    expect(panelHtml).not.toContain('data-action="confirm-load-intent"');
  });

  it('restores the correct intent target when undoing and redoing an import', () => {
    let before = createInitialState('downstream-marker-loss');
    before = pinBaselineState(before);
    before = setExpectedIncreasesState(before, 0, '1, 5');
    const preview = evaluateCandidateIntentFile('rtl.json', serializeIntentTest(makeEnvelope(
      { direction: 'rtl' },
      { text: '2sc inc 3sc inc sc', mirror: false },
      { row: 1, inputWidth: 8, increases: [2, 6] },
    )));
    if (preview.status !== 'ready') throw new Error('expected ready preview');
    before = {
      ...before,
      pendingIntentPreview: preview,
      expectedIncreaseDraftRaw: { 0: '99' },
      expectedIncreaseErrors: { 0: 'stale error' },
    };
    const priorPattern = structuredClone(before.pattern);
    const priorRowIds = [...before.rowIds];
    const priorEpoch = before.draftEpoch;

    const loaded = loadIntentTestState(before, preview.result.envelope);
    expect(loaded.baseline).toBeNull();
    expect(loaded.baselineStructureChanged).toBe(false);
    expect(loaded.pendingIntentPreview).toBeNull();
    expect(loaded.expectedIncreaseDraftRaw).toEqual({});
    expect(loaded.expectedIncreaseErrors).toEqual({});
    expect(loaded.draftEpoch).toBeGreaterThan(priorEpoch);
    expect(loaded.activeRowIndex).toBe(0);
    expect(loaded.expectedIncreases[0]).toMatchObject({
      rowIndex: 0,
      positions: [2, 6],
      inputWidth: 8,
      needsReconfirm: false,
    });
    expect(loaded.pattern.direction).toBe('rtl');
    // Build check succeeds on loaded pattern.
    expect(buildIntentTestEnvelope(loaded.pattern, 1, [2, 6])).not.toHaveProperty('error');

    // The target and its editor fields belong to the same import transaction.
    const undone = undoState(loaded);
    expect(undone.pattern).toEqual(priorPattern);
    expect(undone.rowIds).toEqual(priorRowIds);
    expect(undone.expectedIncreases).toEqual(before.expectedIncreases);
    expect(undone.expectedIncreaseDraftRaw).toEqual(before.expectedIncreaseDraftRaw);
    expect(undone.expectedIncreaseErrors).toEqual(before.expectedIncreaseErrors);
    expect(undone.past).toEqual(before.past);

    const redone = redoState(undone);
    expect(redone.pattern).toEqual(loaded.pattern);
    expect(redone.rowIds).toEqual(loaded.rowIds);
    expect(redone.expectedIncreases).toEqual(loaded.expectedIncreases);
    expect(redone.expectedIncreaseDraftRaw).toEqual({});
    expect(redone.expectedIncreaseErrors).toEqual({});

    // Defense-in-depth: if an envelope had mismatched bound width vs traced row width, target flags needsReconfirm.
    const mismatchedWidthEnv = makeEnvelope({ width: '6', marker: '' }, { text: '6sc', expected: '6', mirror: false }, { inputWidth: 8, increases: [2] });
    const reconfirmLoaded = loadIntentTestState(before, mismatchedWidthEnv);
    expect(reconfirmLoaded.expectedIncreases[0]?.needsReconfirm).toBe(true);
    expect(reconfirmLoaded.expectedIncreases[0]?.reconfirmReason).toBe('width');

    // Preserves baseline & draft when not loaded (sanity check against accidental mutation).
    expect(before.baseline).not.toBeNull();
    expect(setFoundationField(before, 'width', '8').baseline).not.toBeNull();
    expect(setRowField(before, 0, 'text', 'inc 3sc inc 3sc').baseline).not.toBeNull();
  });

  it('loads the guided [2, 7] -> [3, 6] mismatch demo with count/mirror pass and physical-only missing vs written inc unexpected', () => {
    const demoEnv = createMismatchDemoEnvelope();
    expect(demoEnv.target).toEqual({ row: 1, inputWidth: 8, increases: [2, 7] });

    const state = loadMismatchDemoState(pinBaselineState(createInitialState('downstream-marker-loss')));
    expect(state.baseline).toBeNull();
    expect(state.pattern.rows[0].text).toBe('2sc inc 2sc inc 2sc');
    expect(state.expectedIncreases[0]).toMatchObject({
      positions: [2, 7],
      inputWidth: 8,
      needsReconfirm: false,
    });

    const { report } = evaluateState(state);
    const row = report.rows[0];
    expect(row.checks.count.verdict).toBe('pass');
    expect(row.checks.mirror.verdict).toBe('pass');

    const diff = compareExpectedIncreases(row, state.expectedIncreases[0]!.positions);
    expect(diff.status).toBe('mismatch');
    if (diff.status !== 'mismatch') return;
    expect(diff.missing).toEqual([2, 7]);
    expect(diff.unexpected).toEqual([
      { position: 3, instruction: 3, token: 'inc' },
      { position: 6, instruction: 6, token: 'inc' },
    ]);

    const panelHtml = renderExpectedIncreasesHtml(
      1,
      row,
      state.expectedIncreases[0]!,
      state.expectedIncreaseDraftRaw[0],
      '',
      null,
      false,
      null,
    );
    expect(panelHtml).toContain('data-action="select-missing-inc"');
    expect(panelHtml).toContain('? #2');
    expect(panelHtml).toContain('! #3 (inc)');

    const missingChartHtml = renderFabricRowHtml(
      state.pattern,
      row,
      { row: 1, positions: [2], source: 'expected-missing' },
      null,
      new Set(),
    );
    expect(missingChartHtml).toContain('missing-highlight');
    expect(missingChartHtml).not.toContain('token-chip highlighted');
  });
});
