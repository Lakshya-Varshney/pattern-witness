import { describe, expect, it } from 'vitest';
import { compareExpectedIncreases, parseExpectedIncreases } from '../src/core/expected-increases';
import { MAX_PATTERN_JSON_CHARS, parsePatternJson } from '../src/core/io';
import {
  INTENT_TEST_FORMAT,
  INTENT_TEST_VERSION,
  MAX_INTENT_TEST_BYTES,
  MAX_INTENT_TEST_CHARS,
  buildIntentTestEnvelope,
  evaluateIntentTestJson,
  formatIntentTestReport,
  isIntentTestEnvelope,
  parseIntentTestJson,
  replayIntentTest,
  serializeIntentTest,
  type IntentTestEnvelope,
} from '../src/core/intent-test';
import { MAX_STITCHES, emptyRow, type PatternInput } from '../src/core/model';
import { WITNESS_CASE_FORMAT, parseWitnessCaseJson, serializeWitnessCase } from '../src/core/witness-file';

function makePattern(overrides: Partial<PatternInput> = {}, rowOverrides: Partial<PatternInput['rows'][0]> = {}): PatternInput {
  return {
    width: '8',
    marker: '4',
    direction: 'ltr',
    confirmTurning: true,
    ...overrides,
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
  };
}

function makeEnvelope(
  pattern: PatternInput = makePattern(),
  target: Partial<IntentTestEnvelope['target']> = {},
): IntentTestEnvelope {
  return {
    format: INTENT_TEST_FORMAT,
    version: INTENT_TEST_VERSION,
    pattern,
    target: {
      row: 1,
      inputWidth: 8,
      increases: [2, 7],
      ...target,
    },
  };
}

describe('pattern-witness-intent-test v1', () => {
  it('verifies the hand-derived LTR [2, 7] match and [3, 6] mismatch with source refs and physical-only missing', () => {
    const matchEnv = makeEnvelope(makePattern(), { row: 1, inputWidth: 8, increases: [2, 7] });
    const matchRaw = serializeIntentTest(matchEnv);
    const matchEval = evaluateIntentTestJson(matchRaw);
    expect('result' in matchEval).toBe(true);
    if (!('result' in matchEval)) return;

    expect(matchEval.result.outcome).toMatchObject({
      status: 'match',
      row: 1,
      inputWidth: 8,
      hasOtherFindings: false,
      comparison: {
        status: 'match',
        expected: [2, 7],
        matched: [2, 7],
        missing: [],
        unexpected: [],
      },
      unexpectedRefs: [],
    });

    const mismatchEnv = makeEnvelope(
      makePattern({}, { text: '2sc inc 2sc inc 2sc' }),
      { row: 1, inputWidth: 8, increases: [2, 7] },
    );
    const mismatchEval = evaluateIntentTestJson(serializeIntentTest(mismatchEnv));
    expect('result' in mismatchEval).toBe(true);
    if (!('result' in mismatchEval)) return;
    const { outcome } = mismatchEval.result;
    expect(outcome.status).toBe('mismatch');
    if (outcome.status !== 'mismatch') return;

    expect(outcome.checkedRow.checks.count.verdict).toBe('pass');
    expect(outcome.checkedRow.checks.mirror.verdict).toBe('pass');
    expect(outcome.hasOtherFindings).toBe(false);
    expect(outcome.comparison.missing).toEqual([2, 7]);
    expect(outcome.comparison.unexpected.map(u => u.position)).toEqual([3, 6]);
    expect(outcome.unexpectedRefs).toEqual([
      { position: 3, instruction: 3, token: 'inc', source: { token: 'inc', start: 4, end: 7 } },
      { position: 6, instruction: 6, token: 'inc', source: { token: 'inc', start: 12, end: 15 } },
    ]);
    // Missing positions remain purely physical stitch numbers (no invented token or instruction).
    for (const pos of outcome.comparison.missing) {
      expect(typeof pos).toBe('number');
    }

    const reportText = formatIntentTestReport(mismatchEval.result);
    expect(reportText).toContain('Intent status: MISMATCH');
    expect(reportText).toContain('Missing physical positions: 2, 7');
    expect(reportText).toContain('#3 (inc, instr #3), #6 (inc, instr #6)');
  });

  it('tracks physical coordinates on asymmetric RTL rows and flags other checker findings on target match', () => {
    const rtlPattern = makePattern(
      { direction: 'rtl' },
      { text: '2sc inc 3sc inc sc', mirror: false, expected: '10' },
    );
    const rtlMatch = replayIntentTest(makeEnvelope(rtlPattern, { row: 1, inputWidth: 8, increases: [2, 6] }));
    expect(rtlMatch.outcome).toMatchObject({
      status: 'match',
      row: 1,
      inputWidth: 8,
      hasOtherFindings: false,
    });

    const rtlReversed = replayIntentTest(makeEnvelope(rtlPattern, { row: 1, inputWidth: 8, increases: [3, 7] }));
    expect(rtlReversed.outcome.status).toBe('mismatch');
    if (rtlReversed.outcome.status !== 'mismatch') return;
    expect(rtlReversed.outcome.comparison.missing).toEqual([3, 7]);
    expect(rtlReversed.outcome.unexpectedRefs.map(r => r.position)).toEqual([2, 6]);

    // Target positions match [2, 7], while edge rule fails -> match + hasOtherFindings: true.
    const withEdgeFinding = makePattern({}, { text: 'sc inc 4sc inc sc', edge: true });
    const findingResult = replayIntentTest(makeEnvelope(withEdgeFinding, { row: 1, inputWidth: 8, increases: [2, 7] }));
    expect(findingResult.outcome).toMatchObject({
      status: 'match',
      hasOtherFindings: true,
    });
    expect(findingResult.outcome.status === 'match' && findingResult.outcome.checkedRow.checks.edge.verdict).toBe('fail');
  });

  it('marks replay unavailable with explicit code, row, and reason for width mismatch, inc3/dec, stops, and missing row', () => {
    const widthMismatch = replayIntentTest(makeEnvelope(makePattern(), { row: 1, inputWidth: 6, increases: [2, 5] }));
    expect(widthMismatch.outcome).toMatchObject({
      status: 'unavailable',
      code: 'width-mismatch',
      row: 1,
      actualInputWidth: 8,
    });
    expect(widthMismatch.outcome.status === 'unavailable' && widthMismatch.outcome.reason).toContain('inputWidth 6');

    const inc3Pat = makePattern({ width: '4', marker: '' }, { text: 'inc3 3sc', expected: '6', mirror: false });
    const inc3Res = replayIntentTest(makeEnvelope(inc3Pat, { row: 1, inputWidth: 4, increases: [1] }));
    expect(inc3Res.outcome).toMatchObject({
      status: 'unavailable',
      code: 'unsupported-op',
      row: 1,
      unsupportedStitch: 'inc3',
    });

    const decPat = makePattern({ width: '4', marker: '' }, { text: 'dec inc sc', expected: '4', mirror: false });
    const decRes = replayIntentTest(makeEnvelope(decPat, { row: 1, inputWidth: 4, increases: [3] }));
    expect(decRes.outcome).toMatchObject({
      status: 'unavailable',
      code: 'unsupported-op',
      row: 1,
      unsupportedStitch: 'dec',
    });

    const stoppedRowPat = makePattern({}, { text: 'dc 7sc' });
    const stoppedRowRes = replayIntentTest(makeEnvelope(stoppedRowPat, { row: 1, inputWidth: 8, increases: [2] }));
    expect(stoppedRowRes.outcome).toMatchObject({
      status: 'unavailable',
      code: 'stopped',
      row: 1,
    });
    expect(stoppedRowRes.outcome.status === 'unavailable' && stoppedRowRes.outcome.reason).toContain('row 1');

    const stoppedFoundationPat = makePattern({ confirmTurning: false });
    const stoppedFoundationRes = replayIntentTest(makeEnvelope(stoppedFoundationPat, { row: 1, inputWidth: 8, increases: [2, 7] }));
    expect(stoppedFoundationRes.outcome).toMatchObject({
      status: 'unavailable',
      code: 'stopped',
      row: null,
    });
    expect(stoppedFoundationRes.outcome.status === 'unavailable' && stoppedFoundationRes.outcome.reason).toContain('foundation setup');

    // Direct replay call when target.row exceeds traced rows without a stop.
    const missingRowRes = replayIntentTest(makeEnvelope(makePattern(), { row: 2, inputWidth: 8, increases: [2, 7] }));
    expect(missingRowRes.outcome).toMatchObject({
      status: 'unavailable',
      code: 'missing-row',
      row: 2,
    });
  });

  it('rejects duplicate/escaped keys, invalid integer tokens, wrong types, unknown keys, forbidden keys, overdepth, oversize, and BOM', () => {
    const validObj = makeEnvelope() as unknown as Record<string, unknown>;
    const validRaw = JSON.stringify(validObj);
    const mustReplace = (pattern: string | RegExp, replacement: string): string => {
      const next = validRaw.replace(pattern, replacement);
      expect(next, `Pattern ${String(pattern)} did not match`).not.toBe(validRaw);
      return next;
    };

    const invalidCases: Array<{ name: string; raw: string; expectedSubstring?: string }> = [
      { name: 'empty', raw: '   ' },
      { name: 'malformed JSON', raw: '{bad' },
      { name: 'BOM prefix', raw: `\uFEFF${validRaw}`, expectedSubstring: 'BOM' },
      { name: 'top-level array', raw: '[]' },
      { name: 'duplicate top-level key', raw: mustReplace('"version":1,', '"version":1,"version":1,'), expectedSubstring: 'Duplicate JSON field' },
      { name: 'escaped duplicate key row', raw: mustReplace('"row":1,', '"row":1,"\\u0072ow":1,'), expectedSubstring: 'Duplicate JSON field' },
      { name: 'escaped duplicate key version', raw: mustReplace('"version":1,', '"version":1,"\\u0076ersion":1,'), expectedSubstring: 'Duplicate JSON field' },
      { name: 'escaped key with fraction version', raw: mustReplace('"version":1,', '"\\u0076ersion":1.0,'), expectedSubstring: 'canonical positive integer' },
      { name: 'leading zero token', raw: mustReplace('"row":1,', '"row":01,') },
      { name: 'fraction in target.row', raw: mustReplace('"row":1,', '"row":1.0,'), expectedSubstring: 'canonical positive integer' },
      { name: 'fraction in target.increases', raw: mustReplace('[2,7]', '[2.0,7]'), expectedSubstring: 'canonical positive integer' },
      { name: 'exponent in version', raw: mustReplace('"version":1,', '"version":1e0,'), expectedSubstring: 'canonical positive integer' },
      { name: 'negative zero in target.row', raw: mustReplace('"row":1,', '"row":-0,'), expectedSubstring: 'canonical positive integer' },
      { name: 'zero in target.increases', raw: mustReplace('[2,7]', '[0,7]'), expectedSubstring: 'canonical positive integer' },
      { name: 'boolean for numeric field', raw: mustReplace('"inputWidth":8,', '"inputWidth":true,') },
      { name: 'comma string for increases', raw: mustReplace('[2,7]', '"2, 7"') },
      { name: 'empty increases', raw: mustReplace('[2,7]', '[]') },
      { name: 'duplicate increases', raw: mustReplace('[2,7]', '[2,2]') },
      { name: 'unsorted increases', raw: mustReplace('[2,7]', '[7,2]') },
      { name: 'out-of-range increase > inputWidth', raw: mustReplace('[2,7]', '[2,9]') },
      { name: 'out-of-range row > rows.length', raw: mustReplace('"row":1,', '"row":2,') },
      { name: 'out-of-range inputWidth > MAX_STITCHES', raw: mustReplace('"inputWidth":8,', `"inputWidth":${MAX_STITCHES + 1},`) },
      { name: 'unsafe integer', raw: mustReplace('"inputWidth":8,', '"inputWidth":9007199254740993,') },
      { name: 'unsupported format', raw: JSON.stringify({ ...validObj, format: 'pattern-witness-other' }) },
      { name: 'unsupported version 2', raw: JSON.stringify({ ...validObj, version: 2 }) },
      { name: 'forbidden key __proto__', raw: mustReplace('"target":{', '"__proto__":{},"target":{'), expectedSubstring: 'forbidden' },
      { name: 'forbidden key constructor', raw: mustReplace('"row":1,', '"constructor":1,"row":1,'), expectedSubstring: 'forbidden' },
      { name: 'forbidden key prototype', raw: mustReplace('"row":1,', '"prototype":1,"row":1,'), expectedSubstring: 'forbidden' },
      { name: 'depth > 32', raw: `${'{"a":'.repeat(33)}1${'}'.repeat(33)}`, expectedSubstring: 'depth' },
      { name: 'oversize > MAX_INTENT_TEST_CHARS', raw: ' '.repeat(MAX_INTENT_TEST_CHARS + 1), expectedSubstring: 'limit' },
    ];

    for (const unknownKey of ['verdict', 'report', 'findings', 'outcome']) {
      invalidCases.push({
        name: `unknown top-level key ${unknownKey}`,
        raw: JSON.stringify({ ...validObj, [unknownKey]: {} }),
        expectedSubstring: `Unrecognized intent test field "${unknownKey}"`,
      });
      invalidCases.push({
        name: `unknown target key ${unknownKey}`,
        raw: JSON.stringify({ ...validObj, target: { ...(validObj.target as object), [unknownKey]: {} } }),
        expectedSubstring: `Unrecognized target field "${unknownKey}"`,
      });
    }

    for (const c of invalidCases) {
      const parsed = parseIntentTestJson(c.raw);
      expect('error' in parsed, `Expected error for case: ${c.name}`).toBe(true);
      if ('error' in parsed && c.expectedSubstring) {
        expect(parsed.error, `Unexpected message for ${c.name}`).toContain(c.expectedSubstring);
      }
    }

    // Non-key string values in pattern.rows[*].text containing JSON-like quotes/braces must not false-trigger scanner.
    const trickyTextPattern = makePattern({}, { text: '"version":1.0,"row":1,"\\u0072ow":1,"__proto__":{}{[8sc' });
    const trickyRaw = serializeIntentTest(makeEnvelope(trickyTextPattern, { row: 1, inputWidth: 8, increases: [2, 7] }));
    const trickyParsed = parseIntentTestJson(trickyRaw);
    expect('intentTest' in trickyParsed).toBe(true);
  });

  it('maintains round-trip serialization stability and enforces buildIntentTestEnvelope export gating', () => {
    // Allows exporting a verified mismatch as well as a match.
    const mismatchPattern = makePattern({}, { text: '2sc inc 2sc inc 2sc' });
    const built = buildIntentTestEnvelope(mismatchPattern, 1, [2, 7]);
    expect('json' in built).toBe(true);
    if (!('json' in built)) return;

    const reparsed = parseIntentTestJson(built.json);
    expect('intentTest' in reparsed).toBe(true);
    if (!('intentTest' in reparsed)) return;
    expect(serializeIntentTest(reparsed.intentTest)).toBe(built.json);
    expect(isIntentTestEnvelope(built.json)).toBe(true);
    expect(isIntentTestEnvelope(`\uFEFF${built.json}`)).toBe(false);
    expect(replayIntentTest(reparsed.intentTest).outcome.status).toBe('mismatch');

    // Rejects stopped, inc3, dec, invalid increases, out-of-range row, and oversize exports.
    expect('error' in buildIntentTestEnvelope(makePattern({ confirmTurning: false }), 1, [2, 7])).toBe(true);
    expect('error' in buildIntentTestEnvelope(makePattern({}, { text: 'dc 7sc' }), 1, [2, 7])).toBe(true);
    expect('error' in buildIntentTestEnvelope(makePattern({ width: '4', marker: '' }, { text: 'inc3 3sc', mirror: false }), 1, [1])).toBe(true);
    expect('error' in buildIntentTestEnvelope(makePattern({ width: '4', marker: '' }, { text: 'dec inc sc', mirror: false }), 1, [3])).toBe(true);
    expect('error' in buildIntentTestEnvelope(makePattern(), 2, [2, 7])).toBe(true);
    expect('error' in buildIntentTestEnvelope(makePattern(), 1, [])).toBe(true);
    expect('error' in buildIntentTestEnvelope(makePattern(), 1, [7, 2])).toBe(true);
    expect('error' in buildIntentTestEnvelope(makePattern(), 1, [2, 9])).toBe(true);

    const oversizedPattern: PatternInput = {
      width: '8',
      marker: '',
      direction: 'ltr',
      confirmTurning: true,
      rows: [
        { ...emptyRow(), text: `sc inc 4sc inc sc${' '.repeat(2700)}`, setup: 'uncounted' as const },
        ...Array.from({ length: 99 }, () => ({
          ...emptyRow(),
          text: `10sc${' '.repeat(2700)}`,
          setup: 'uncounted' as const,
        })),
      ],
    };
    const oversizedBuild = buildIntentTestEnvelope(oversizedPattern, 1, [2, 7]);
    expect(oversizedBuild).toEqual({ error: 'Intent test exceeds the 256 KiB limit.' });
    expect(MAX_INTENT_TEST_BYTES).toBe(256 * 1024);
    expect(MAX_INTENT_TEST_CHARS).toBe(MAX_PATTERN_JSON_CHARS);
  });

  it('preserves existing parsePatternJson, parseWitnessCaseJson, and parseExpectedIncreases characterization', () => {
    // Existing permissive session separator input accepts both "7 2" and "2, 7" and normalizes sorted positions.
    expect(parseExpectedIncreases('7 2', 8)).toEqual({ positions: [2, 7] });
    expect(parseExpectedIncreases('2, 7', 8)).toEqual({ positions: [2, 7] });
    expect(compareExpectedIncreases(undefined, null)).toEqual({ status: 'unset' });

    const pat = makePattern();
    const patRaw = JSON.stringify(pat);
    expect('pattern' in parsePatternJson(patRaw)).toBe(true);
    expect('error' in parsePatternJson(serializeIntentTest(makeEnvelope(pat)))).toBe(true);

    const witnessRaw = serializeWitnessCase(pat, pat);
    expect('comparison' in parseWitnessCaseJson(witnessRaw)).toBe(true);
    expect(parseWitnessCaseJson(JSON.stringify({ format: WITNESS_CASE_FORMAT, version: 2, baseline: pat, draft: pat })))
      .toEqual({ error: 'Unsupported witness version; expected 1.' });
    expect(parseWitnessCaseJson(serializeIntentTest(makeEnvelope(pat))))
      .toEqual({ error: 'Unrecognized witness field "pattern".' });
  });
});
