import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildIntentTestV2Envelope,
  evaluateAnyIntentTestJson,
  formatIntentTestV2Report,
  parseIntentTestV2Json,
  replayIntentTestV2,
  type IntentTestV2Envelope,
} from '../src/core/intent-test-v2';
import { parseIntentTestJson } from '../src/core/intent-test';
import { checkSaveAllTargets, evaluateCandidateIntentFile, renderIntentPreviewHtml } from '../src/ui/intent-test';
import {
  createInitialState,
  evaluateState,
  loadIntentTestState,
  pinBaselineState,
  redoState,
  setExpectedIncreasesState,
  setFoundationField,
  setRowField,
  undoState,
} from '../src/ui/state';

const multiMatchRaw = fs.readFileSync('examples/intent-test-v2-multi-row.json', 'utf8');
const multiMismatchRaw = fs.readFileSync('examples/intent-test-v2-mismatch.json', 'utf8');

describe('pattern-witness-intent-test v2 (multi-row)', () => {
  it('matches the reviewed two-row fixture (R1 LTR [2,7] width 8, R2 RTL [3,8] width 10)', () => {
    const parsed = parseIntentTestV2Json(multiMatchRaw);
    expect('error' in parsed).toBe(false);
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.intentTest.version).toBe(2);
    expect(parsed.intentTest.targets.map(t => t.row)).toEqual([1, 2]);

    const res = replayIntentTestV2(parsed.intentTest);
    expect(res.overallStatus).toBe('match');
    expect(res.hasOtherFindings).toBe(false);
    expect(res.targetOutcomes[0].status).toBe('match');
    expect(res.targetOutcomes[1].status).toBe('match');
    expect(res.report.rows.map(r => r.trace.outputWidth)).toEqual([10, 12]);
    expect(res.report.rows[0].trace.outputGaps).toEqual([5]);
    const text = formatIntentTestV2Report(res);
    expect(text).toContain('Row 1');
    expect(text).toContain('Row 2');
    expect(text).toContain('MATCH');
  });

  it('reports R1 match and R2 mismatch [3,8] -> [4,7] while count 12 and mirror pass', () => {
    const res = evaluateAnyIntentTestJson(multiMismatchRaw);
    expect('error' in res).toBe(false);
    if ('error' in res || res.evaluated.version !== 2) throw new Error('Expected v2');
    const r = res.evaluated.result;
    expect(r.overallStatus).toBe('mismatch');
    expect(r.hasOtherFindings).toBe(false);
    expect(r.targetOutcomes[0].status).toBe('match');
    const r2 = r.targetOutcomes[1];
    expect(r2.status).toBe('mismatch');
    if (r2.status !== 'mismatch') throw new Error('Expected mismatch');
    expect(r2.checkedRow.trace.outputWidth).toBe(12);
    expect(r2.checkedRow.checks.mirror.verdict).toBe('pass');
    expect(r2.comparison.missing).toEqual([3, 8]);
    expect(r2.unexpectedRefs.map(u => u.position)).toEqual([4, 7]);
    expect(r2.unexpectedRefs.every(u => u.token === 'inc')).toBe(true);
  });

  it('keeps R1 matched when R2 bound inputWidth mismatches (11 vs 10) or contains inc3/dec', () => {
    const parsed = parseIntentTestV2Json(multiMatchRaw);
    if ('error' in parsed) throw new Error(parsed.error);
    const badWidth = structuredClone(parsed.intentTest);
    badWidth.targets[1].inputWidth = 11;
    const widthRes = replayIntentTestV2(badWidth);
    expect(widthRes.overallStatus).toBe('unavailable');
    expect(widthRes.targetOutcomes[0].status).toBe('match');
    expect(widthRes.targetOutcomes[1]).toMatchObject({ status: 'unavailable', code: 'width-mismatch', actualInputWidth: 10 });

    const withDec = structuredClone(parsed.intentTest);
    withDec.pattern.rows[1].text = 'dec 8sc';
    withDec.pattern.rows[1].expected = '9';
    withDec.pattern.rows[1].mirror = false;
    const decRes = replayIntentTestV2(withDec);
    expect(decRes.overallStatus).toBe('unavailable');
    expect(decRes.targetOutcomes[0].status).toBe('match');
    expect(decRes.targetOutcomes[1]).toMatchObject({ status: 'unavailable', code: 'unsupported-op', unsupportedStitch: 'dec' });
  });

  it('detects other checker findings even when both targets match', () => {
    const parsed = parseIntentTestV2Json(multiMatchRaw);
    if ('error' in parsed) throw new Error(parsed.error);
    const badCount = structuredClone(parsed.intentTest);
    badCount.pattern.rows[1].expected = '11';
    const res = replayIntentTestV2(badCount);
    expect(res.overallStatus).toBe('match');
    expect(res.hasOtherFindings).toBe(true);
  });

  it('sorts unordered target rows canonically and rejects cross-version, duplicate, escaped, and invalid shapes', () => {
    const parsed = parseIntentTestV2Json(multiMatchRaw);
    if ('error' in parsed) throw new Error(parsed.error);
    const reversed = structuredClone(parsed.intentTest);
    reversed.targets.reverse();
    const reparsed = parseIntentTestV2Json(JSON.stringify(reversed));
    expect('error' in reparsed).toBe(false);
    if ('error' in reparsed) throw new Error(reparsed.error);
    expect(reparsed.intentTest.targets.map(t => t.row)).toEqual([1, 2]);

    // Cross-version: v2 with target, v1 with targets.
    const v2WithSingular = multiMatchRaw.replace('"targets":', '"target": {"row": 1, "inputWidth": 8, "increases": [2,7]}, "targets":');
    expect('error' in parseIntentTestV2Json(v2WithSingular)).toBe(true);
    expect('error' in evaluateAnyIntentTestJson(v2WithSingular)).toBe(true);
    const v1WithPlural = JSON.stringify({ format: 'pattern-witness-intent-test', version: 1, pattern: parsed.intentTest.pattern, targets: parsed.intentTest.targets });
    expect('error' in parseIntentTestJson(v1WithPlural)).toBe(true);

    // Single-entry or empty v2 array.
    expect('error' in parseIntentTestV2Json(JSON.stringify({ ...parsed.intentTest, targets: [parsed.intentTest.targets[0]] }))).toBe(true);
    expect('error' in parseIntentTestV2Json(JSON.stringify({ ...parsed.intentTest, targets: [] }))).toBe(true);

    // Duplicate target row & out-of-range row.
    expect('error' in parseIntentTestV2Json(JSON.stringify({ ...parsed.intentTest, targets: [parsed.intentTest.targets[0], parsed.intentTest.targets[0]] }))).toBe(true);
    expect('error' in parseIntentTestV2Json(JSON.stringify({ ...parsed.intentTest, targets: [parsed.intentTest.targets[0], { row: 3, inputWidth: 10, increases: [3, 8] }] }))).toBe(true);

    // Escaped duplicate key inside targets[1].
    const escapedDup = multiMatchRaw.replace('"row": 2,', '"row": 2, "r\\u006fw": 2,');
    expect('error' in parseIntentTestV2Json(escapedDup)).toBe(true);

    // BOM rejection & leading-zero rejection.
    expect('error' in parseIntentTestV2Json('\uFEFF' + multiMatchRaw)).toBe(true);
    expect('error' in parseIntentTestV2Json(multiMatchRaw.replace('"row": 2', '"row": 02'))).toBe(true);

    // Build validates confirmed targets cleanly.
    const built = buildIntentTestV2Envelope(parsed.intentTest.pattern, reversed.targets);
    expect('error' in built).toBe(false);
    if ('error' in built) throw new Error(built.error);
    expect(built.envelope.targets.map(t => t.row)).toEqual([1, 2]);
  });

  it('keeps mixed available and unavailable v2 targets in a read-only preview', () => {
    const envelope = JSON.parse(multiMatchRaw) as IntentTestV2Envelope;
    envelope.targets[1].inputWidth = 11;
    const html = renderIntentPreviewHtml(evaluateCandidateIntentFile('mixed.json', JSON.stringify(envelope)));
    expect(html).toContain('data-preview-target-row="1" data-preview-target-status="match"');
    expect(html).toContain('data-preview-target-row="2" data-preview-target-status="unavailable"');
    expect(html).not.toContain('data-action="confirm-load-intent"');
  });

  it('blocks exporting a pending or invalid new target while allowing an empty unused row', () => {
    const envelope = JSON.parse(multiMatchRaw) as IntentTestV2Envelope;
    envelope.pattern.rows.push({ ...envelope.pattern.rows[1], text: '12sc', mirror: false });
    const state = loadIntentTestState(createInitialState(), envelope);
    const { report } = evaluateState(state);
    expect(report.stopped).toBeUndefined();
    const check = (raw: string, errors: Record<number, string> = {}) =>
      checkSaveAllTargets(report.rows, state.expectedIncreases, { 2: raw }, errors, false);
    expect(check('').canSave).toBe(true);
    expect(check('5')).toMatchObject({ canSave: false, reason: expect.stringContaining('Row 3') });
    expect(check('99', { 2: 'Out of range' })).toMatchObject({ canSave: false, reason: expect.stringContaining('Row 3') });
  });

  it('loads v2 in one undoable step, clears pinned baseline, and blocks Save all targets on unconfirmed width change', () => {
    const preview = evaluateCandidateIntentFile('multi.json', multiMismatchRaw);
    expect(preview.status).toBe('ready-v2');
    const html = renderIntentPreviewHtml(preview);
    expect(html).toContain('data-intent-version="2"');
    expect(html).toContain('Row 1');
    expect(html).toContain('Row 2');

    let state = createInitialState('judge-switch-2-7');
    state = setExpectedIncreasesState(state, 0, '2, 7');
    state = pinBaselineState(state);
    if (preview.status !== 'ready-v2') throw new Error('Expected ready-v2');

    state = loadIntentTestState(state, preview.v2Result.envelope);
    expect(state.baseline).toBeNull();
    expect(state.pattern.rows).toHaveLength(2);
    expect(state.expectedIncreases[0]?.positions).toEqual([2, 7]);
    expect(state.expectedIncreases[1]?.positions).toEqual([3, 8]);

    // Undo restores prior single-row pattern + target; Redo restores multi-row v2 targets.
    state = undoState(state);
    expect(state.pattern.rows).toHaveLength(1);
    expect(state.expectedIncreases[0]?.positions).toEqual([2, 7]);
    expect(state.expectedIncreases[1]).toBeUndefined();
    state = redoState(state);
    expect(state.pattern.rows).toHaveLength(2);
    expect(state.expectedIncreases[1]?.positions).toEqual([3, 8]);

    // Changing foundation width and tracing Row 1 at width 9 marks targets needing reconfirmation and blocks Save all targets.
    let changedWidth = setFoundationField(state, 'width', '9');
    changedWidth = setRowField(changedWidth, 0, 'text', 'sc inc 5sc inc sc');
    changedWidth = setRowField(changedWidth, 0, 'expected', '11');
    changedWidth = setRowField(changedWidth, 1, 'text', '2sc inc 5sc inc 2sc');
    changedWidth = setRowField(changedWidth, 1, 'expected', '13');
    const ev = evaluateState(changedWidth);
    expect(ev.report.stopped).toBeUndefined();
    const saveCheck = checkSaveAllTargets(
      ev.report.rows,
      changedWidth.expectedIncreases,
      changedWidth.expectedIncreaseDraftRaw,
      changedWidth.expectedIncreaseErrors,
      Boolean(ev.report.stopped),
    );
    expect(saveCheck.visible).toBe(true);
    expect(saveCheck.canSave).toBe(false);
    expect(saveCheck.reason).toMatch(/reconfirmation/i);
  });
});
