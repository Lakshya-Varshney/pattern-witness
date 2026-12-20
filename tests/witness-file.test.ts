import { describe, expect, it } from 'vitest';
import { EXAMPLES, clonePattern } from '../src/core/examples';
import { MAX_PATTERN_JSON_CHARS, parsePatternJson } from '../src/core/io';
import { WITNESS_CASE_FORMAT, buildFocusedWitnessCase, formatWitnessMarkdown, formatWitnessReport, isWitnessCaseEnvelope, parseWitnessCaseJson, serializeWitnessCase } from '../src/core/witness-file';
import { renderBaselineHtml } from '../src/ui/baseline';
import { createInitialState, evaluateState, openWitnessCaseState, pinBaselineState, setRowField } from '../src/ui/state';

function manualEditCase() {
  const baseline = clonePattern(EXAMPLES.find(ex => ex.id === 'baseline-manual-edit')!.pattern);
  const draft = clonePattern(baseline);
  draft.rows[0].text = 'sc inc 5sc inc';
  return { baseline, draft };
}

describe('replayable witness case file', () => {
  it('round-trips the count-preserving marker-loss case and recomputes findings fresh', () => {
    const { baseline, draft } = manualEditCase();
    const raw = serializeWitnessCase(baseline, draft);
    expect(isWitnessCaseEnvelope(raw)).toBe(true);
    // Single-pattern import rejects witness envelopes so the existing path stays strict.
    expect('error' in parsePatternJson(raw)).toBe(true);

    const parsed = parseWitnessCaseJson(raw);
    expect('comparison' in parsed).toBe(true);
    if (!('comparison' in parsed)) return;
    expect(parsed.comparison.status).toBe('compared');
    if (parsed.comparison.status !== 'compared') return;
    expect(parsed.comparison.allCountsMatch).toBe(true);
    expect(parsed.comparison.rows.map(r => [r.number, r.beforeCount, r.afterCount])).toEqual([
      [1, 10, 10],
      [2, 8, 8],
      [3, 10, 10],
    ]);
    expect(parsed.comparison.firstFinding).toMatchObject({
      row: 2,
      finding: { positions: [8, 7], operation: { instruction: 2, source: { token: '2dec' }, repeatIndex: 2 } },
    });

    const reopened = openWitnessCaseState(createInitialState(), parsed.baseline, parsed.draft);
    const html = renderBaselineHtml(evaluateState(reopened).comparison, true, null);
    expect(html).toContain('Download witness case');
    expect(html).toContain('Open witness case');
    expect(html).toContain('Print witness');
  });

  it('rejects unknown versions, malformed JSON, oversized files, fake verdict fields, and invalid excerpts', () => {
    const { baseline, draft } = manualEditCase();
    const baseObj = { format: WITNESS_CASE_FORMAT, version: 1, baseline, draft };

    expect(parseWitnessCaseJson(JSON.stringify({ ...baseObj, version: 2 })))
      .toEqual({ error: 'Unsupported witness version; expected 1.' });
    expect('error' in parseWitnessCaseJson('{not valid json')).toBe(true);
    expect('error' in parseWitnessCaseJson(' '.repeat(MAX_PATTERN_JSON_CHARS + 1))).toBe(true);
    expect(parseWitnessCaseJson(JSON.stringify({ ...baseObj, verdict: 'pass' })))
      .toEqual({ error: 'Unrecognized witness field "verdict".' });

    // Duplicate keys in raw input are caught before JSON.parse collapses them.
    const dupRaw = `{"format":"${WITNESS_CASE_FORMAT}","version":1,"version":1,"baseline":${JSON.stringify(baseline)},"draft":${JSON.stringify(draft)}}`;
    expect('error' in parseWitnessCaseJson(dupRaw)).toBe(true);

    // Invalid row in baseline excerpt.
    const badBase = clonePattern(baseline);
    badBase.rows[0].text = 'dc';
    const badBaseRes = parseWitnessCaseJson(serializeWitnessCase(badBase, draft));
    expect('error' in badBaseRes && badBaseRes.error.startsWith('Baseline excerpt stopped at row 1')).toBe(true);

    // Invalid row in edited excerpt.
    const badDraft = clonePattern(draft);
    badDraft.rows[1].text = '201sc';
    const badDraftRes = parseWitnessCaseJson(serializeWitnessCase(baseline, badDraft));
    expect('error' in badDraftRes && badDraftRes.error.startsWith('Edited excerpt stopped at row 2')).toBe(true);

    // Mismatched declared rules cannot compare as the same witness.
    const ruleMismatch = clonePattern(draft);
    ruleMismatch.rows[1].mirror = false;
    expect(parseWitnessCaseJson(serializeWitnessCase(baseline, ruleMismatch)))
      .toEqual({ error: 'Witness excerpts do not share the same foundation, row settings, rules, or row structure.' });
  });

  it('recomputes a changed verdict when a valid instruction field is tampered with', () => {
    const { baseline, draft } = manualEditCase();
    const tampered = clonePattern(draft);
    tampered.rows[0].text = 'inc 3sc inc 3sc';
    const parsed = parseWitnessCaseJson(serializeWitnessCase(baseline, tampered));
    expect('comparison' in parsed && parsed.comparison.status === 'compared' && parsed.comparison.firstRegression === undefined).toBe(true);

    // Confirm rejecting a bad witness leaves existing state intact.
    const current = setRowField(pinBaselineState(createInitialState('baseline-manual-edit')), 0, 'text', 'sc inc 5sc inc');
    expect('error' in parseWitnessCaseJson('bad')).toBe(true);
    expect(current.pattern.rows[0].text).toBe('sc inc 5sc inc');
    expect(current.baseline).not.toBeNull();
  });

  it('builds and self-verifies a focused witness prefix through the first consequence, and skips when none exists', () => {
    const { baseline, draft } = manualEditCase();
    // Longer 4-row variant: rows 3 and 4 are beyond the row 2 marker loss.
    baseline.rows.push({ ...baseline.rows[0], text: '10sc', expected: '10', mirror: false });
    draft.rows.push({ ...draft.rows[0], text: '10sc', expected: '10', mirror: false });

    const state = setRowField(pinBaselineState({ ...createInitialState(), pattern: baseline }), 0, 'text', 'sc inc 5sc inc');
    const ev = evaluateState(state);
    expect(ev.comparison?.status).toBe('compared');

    const focused = buildFocusedWitnessCase(baseline, draft, ev.comparison);
    expect('json' in focused).toBe(true);
    if (!('json' in focused)) return;
    expect(focused.throughRow).toBe(2);
    expect(focused.omittedRows).toBe(2);

    const replayed = parseWitnessCaseJson(focused.json);
    expect('comparison' in replayed).toBe(true);
    if (!('comparison' in replayed) || replayed.comparison.status !== 'compared') return;
    expect(replayed.draft.rows).toHaveLength(2);
    expect(replayed.comparison.firstFinding).toMatchObject({
      row: 2,
      finding: { positions: [8, 7], operation: { instruction: 2, source: { token: '2dec' }, repeatIndex: 2 } },
    });

    const html = renderBaselineHtml(ev.comparison, true, null, '', draft.rows.length);
    expect(html).toContain('Download focused witness (rows 1–2)');
    expect(html).toContain('2 later rows omitted');

    // No first consequence -> focused action is skipped and helper returns an error.
    const matching = evaluateState(pinBaselineState({ ...createInitialState(), pattern: baseline }));
    expect('error' in buildFocusedWitnessCase(baseline, baseline, matching.comparison)).toBe(true);
    expect(renderBaselineHtml(matching.comparison, true, null, '', baseline.rows.length))
      .not.toContain('download-focused-witness');
  });

  it('formats plain-text errata reports with silent placement diffs and neutralizes bidi/newlines', () => {
    const base = {
      width: '8',
      marker: '4',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [{ ...clonePattern(EXAMPLES[0].pattern).rows[0], text: 'sc inc 4sc inc sc', expected: '10', mirror: true, edge: false }],
    };
    const draft = { ...base, rows: [{ ...base.rows[0], text: '2sc inc 2sc inc 2sc' }] };
    const state = setRowField(pinBaselineState({ ...createInitialState(), pattern: base }), 0, 'text', '2sc inc 2sc inc 2sc');
    const ev = evaluateState(state);
    const reportText = formatWitnessReport(base, draft, ev.report, ev.comparison!);
    expect(reportText).toContain('Pattern Witness Comparison Report');
    expect(reportText).toContain('Counts: all match baseline (10).');
    expect(reportText).toContain('Shaping placement review:');
    expect(reportText).toContain('inc@2 (inc #2), inc@7 (inc #7)');
    expect(reportText).toContain('inc@3 (inc #3), inc@6 (inc #6)');
    expect(reportText).toContain('Scope: Applies strictly to the entered excerpt');

    const spoofed = { ...base, width: '8\nFAKE: PASS', marker: '4\u202E' };
    const spoofText = formatWitnessReport(spoofed, spoofed, ev.report, ev.comparison!);
    expect(spoofText).not.toContain('\nFAKE: PASS');
    expect(spoofText).toContain('U+000A');
    expect(spoofText).toContain('U+202E');

    const md = formatWitnessMarkdown(base, draft, ev.report, ev.comparison!);
    expect(md).toContain('| Row | Dir | Status | Pinned | Draft | Out | Marker | Verdict / Review |');
    expect(md).toContain('placement review: [inc@2, inc@7] → [inc@3, inc@6]');
    expect(md).toContain('_Scope: entered excerpt');
    expect(formatWitnessMarkdown(spoofed, spoofed, ev.report, ev.comparison!)).toContain('U+202E');
  });

  it('reports a placement diff and the accompanying verdict change in the same errata', () => {
    const pinned = pinBaselineState(createInitialState());
    const draft = setRowField(pinned, 0, 'text', 'sc inc 5sc inc');
    const { comparison, report } = evaluateState(draft);
    const text = formatWitnessReport(pinned.pattern, draft.pattern, report, comparison!);

    expect(text).toContain('mirror shaping: pass -> fail');
    expect(text).toContain('Shaping placement review:');
    expect(text).not.toContain('verdicts unchanged');
  });
});
