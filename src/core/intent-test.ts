import { checkPattern } from './check';
import { compareExpectedIncreases, type ExpectedIncreasesComparison } from './expected-increases';
import { MAX_PATTERN_JSON_CHARS, parsePatternJson } from './io';
import { MAX_STITCHES, type CheckedRow, type PatternInput, type Report, type Source } from './model';
import { formatToken } from './parse';

export const INTENT_TEST_FORMAT = 'pattern-witness-intent-test';
export const INTENT_TEST_VERSION = 1;
export const MAX_INTENT_TEST_BYTES = 256 * 1024;
export const MAX_INTENT_TEST_CHARS = MAX_PATTERN_JSON_CHARS;

const MAX_JSON_DEPTH = 32;
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const ENVELOPE_KEYS: ReadonlySet<string> = new Set(['format', 'version', 'pattern', 'target']);
const TARGET_KEYS: ReadonlySet<string> = new Set(['row', 'inputWidth', 'increases']);
const POSITIVE_INT_PATHS: ReadonlySet<string> = new Set([
  'root.version',
  'root.target.row',
  'root.target.inputWidth',
  'root.target.increases[*]',
]);

export interface IntentTestTarget {
  row: number;
  inputWidth: number;
  increases: number[];
}

export interface IntentTestEnvelope {
  format: typeof INTENT_TEST_FORMAT;
  version: typeof INTENT_TEST_VERSION;
  pattern: PatternInput;
  target: IntentTestTarget;
}

export interface UnexpectedIncreaseRef {
  position: number;
  instruction: number;
  token: string;
  source: Source;
}

export type IntentTestReplayOutcome =
  | {
      status: 'unavailable';
      code: 'stopped' | 'missing-row' | 'width-mismatch' | 'unsupported-op';
      row: number | null;
      reason: string;
      actualInputWidth?: number;
      unsupportedStitch?: 'inc3' | 'dec';
    }
  | {
      status: 'match' | 'mismatch';
      row: number;
      inputWidth: number;
      checkedRow: CheckedRow;
      comparison: Extract<ExpectedIncreasesComparison, { status: 'match' | 'mismatch' }>;
      unexpectedRefs: UnexpectedIncreaseRef[];
      hasOtherFindings: boolean;
    };

export interface IntentTestReplayResult {
  envelope: IntentTestEnvelope;
  report: Report;
  outcome: IntentTestReplayOutcome;
}

export type IntentTestParseResult = { intentTest: IntentTestEnvelope } | { error: string };
export type IntentTestBuildResult = { envelope: IntentTestEnvelope; json: string } | { error: string };

type ScannerFrame =
  | { type: 'obj'; path: string; keys: Set<string>; expectKey: boolean; activeKey: string | null }
  | { type: 'arr'; path: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function currentValuePath(stack: ScannerFrame[]): string {
  const top = stack[stack.length - 1];
  if (!top) return 'root';
  if (top.type === 'arr') return `${top.path}[*]`;
  return top.activeKey !== null ? `${top.path}.${top.activeKey}` : top.path;
}

/**
 * Deterministic tokenizing scanner over RFC 8259 JSON before any nested reserialization.
 */
function inspectIntentJson(raw: string): string | null {
  const stack: ScannerFrame[] = [];
  for (const match of raw.matchAll(/("(?:[^"\\]|\\.)*")|[{}[\]:,]|([^ \t\r\n{}[\]:,"]+)/g)) {
    const [token, quoted, primitive] = match;
    const top = stack[stack.length - 1];
    if (quoted !== undefined) {
      if (top?.type === 'obj' && top.expectKey) {
        const key = JSON.parse(quoted) as string;
        if (FORBIDDEN_KEYS.has(key)) return 'Rejected intent test JSON containing forbidden object keys.';
        if (top.keys.has(key)) return `Duplicate JSON field ${JSON.stringify(formatToken(key))}.`;
        top.keys.add(key);
        top.activeKey = key;
        top.expectKey = false;
        continue;
      }
      const path = currentValuePath(stack);
      if (POSITIVE_INT_PATHS.has(path)) return `Field "${path.replace(/^root\./, '')}" must be a positive integer.`;
      continue;
    }
    if (token === '{' || token === '[') {
      if (stack.length >= MAX_JSON_DEPTH) return `JSON nesting depth exceeds the maximum of ${MAX_JSON_DEPTH}.`;
      const path = currentValuePath(stack);
      if (POSITIVE_INT_PATHS.has(path)) return `Field "${path.replace(/^root\./, '')}" must be a positive integer.`;
      stack.push(token === '{' ? { type: 'obj', path, keys: new Set(), expectKey: true, activeKey: null } : { type: 'arr', path });
      continue;
    }
    if (token === '}' || token === ']') {
      stack.pop();
    } else if (token === ',' && top?.type === 'obj') {
      top.expectKey = true;
      top.activeKey = null;
    } else if (primitive !== undefined && POSITIVE_INT_PATHS.has(currentValuePath(stack)) && !/^[1-9][0-9]*$/.test(primitive)) {
      return `Field "${currentValuePath(stack).replace(/^root\./, '')}" must be a canonical positive integer without decimals, exponents, or leading zeroes.`;
    }
  }
  return null;
}

function validateTargetIncreases(rawIncreases: unknown, inputWidth: number): number[] | string {
  if (!Array.isArray(rawIncreases) || rawIncreases.length === 0) {
    return 'Field "target.increases" must be a non-empty array of integer stitch positions.';
  }
  const increases: number[] = [];
  let prev = 0;
  for (let i = 0; i < rawIncreases.length; i++) {
    const pos = rawIncreases[i];
    if (typeof pos !== 'number' || !Number.isSafeInteger(pos)) return `Field "target.increases[${i}]" must be a safe integer.`;
    if (pos < 1 || pos > inputWidth) return `Field "target.increases[${i}]" (${pos}) must be between 1 and target.inputWidth (${inputWidth}).`;
    if (pos <= prev) return 'Field "target.increases" must contain strictly increasing unique positions.';
    prev = pos;
    increases.push(pos);
  }
  return increases;
}

export function serializeIntentTest(intentTest: IntentTestEnvelope): string {
  return JSON.stringify(intentTest, null, 2);
}

/**
 * Strictly parses and validates a portable `pattern-witness-intent-test` v1 JSON envelope.
 */
export function parseIntentTestJson(raw: string): IntentTestParseResult {
  if (raw.length > MAX_INTENT_TEST_CHARS) {
    return { error: `Intent test JSON exceeds the ${MAX_INTENT_TEST_CHARS.toLocaleString('en-US')}-character limit.` };
  }
  if (raw.startsWith('\uFEFF')) return { error: 'Intent test JSON must not start with a UTF-8 BOM.' };
  if (!raw.trim()) return { error: 'Choose or paste an intent test JSON file first.' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { error: `Invalid intent test JSON: ${err instanceof Error ? err.message : 'syntax error'}.` };
  }
  const rawError = inspectIntentJson(raw);
  if (rawError) return { error: rawError };

  if (!isPlainRecord(parsed)) return { error: 'Intent test JSON must be an object with format, version, pattern, and target.' };
  const extraEnvelope = Object.keys(parsed).find(key => !ENVELOPE_KEYS.has(key));
  if (extraEnvelope !== undefined) return { error: `Unrecognized intent test field ${JSON.stringify(formatToken(extraEnvelope))}.` };
  if (parsed.format !== INTENT_TEST_FORMAT) return { error: `Unsupported intent test format; expected "${INTENT_TEST_FORMAT}".` };
  if (parsed.version !== INTENT_TEST_VERSION) return { error: `Unsupported intent test version; expected ${INTENT_TEST_VERSION}.` };
  if (!isPlainRecord(parsed.pattern)) return { error: 'Field "pattern" must be a pattern object.' };
  if (!isPlainRecord(parsed.target)) return { error: 'Field "target" must be an object with row, inputWidth, and increases.' };
  const extraTarget = Object.keys(parsed.target).find(key => !TARGET_KEYS.has(key));
  if (extraTarget !== undefined) return { error: `Unrecognized target field ${JSON.stringify(formatToken(extraTarget))}.` };

  const patParsed = parsePatternJson(JSON.stringify(parsed.pattern));
  if ('error' in patParsed) return { error: `Pattern excerpt: ${patParsed.error}` };

  const { row, inputWidth, increases } = parsed.target;
  if (typeof row !== 'number' || !Number.isSafeInteger(row) || row < 1 || row > patParsed.pattern.rows.length) {
    return { error: `Field "target.row" must be an integer from 1 to ${Math.max(1, patParsed.pattern.rows.length)}.` };
  }
  if (typeof inputWidth !== 'number' || !Number.isSafeInteger(inputWidth) || inputWidth < 1 || inputWidth > MAX_STITCHES) {
    return { error: `Field "target.inputWidth" must be an integer from 1 to ${MAX_STITCHES}.` };
  }
  const checkedIncreases = validateTargetIncreases(increases, inputWidth);
  if (typeof checkedIncreases === 'string') return { error: checkedIncreases };

  return {
    intentTest: {
      format: INTENT_TEST_FORMAT,
      version: INTENT_TEST_VERSION,
      pattern: patParsed.pattern,
      target: { row, inputWidth, increases: checkedIncreases },
    },
  };
}

/**
 * Recomputes the excerpt through `checkPattern` and checks the declared increase-position contract.
 */
export function replayIntentTest(intentTest: IntentTestEnvelope): IntentTestReplayResult {
  const report = checkPattern(intentTest.pattern);
  const { target } = intentTest;

  if (report.stopped) {
    const loc = report.stopped.row > 0 ? `row ${report.stopped.row}` : 'foundation setup';
    return {
      envelope: intentTest,
      report,
      outcome: {
        status: 'unavailable',
        code: 'stopped',
        row: report.stopped.row > 0 ? report.stopped.row : null,
        reason: `Replay unavailable: excerpt stopped at ${loc}: ${report.stopped.message}`,
      },
    };
  }
  const checkedRow = report.rows[target.row - 1];
  if (!checkedRow) {
    return {
      envelope: intentTest,
      report,
      outcome: { status: 'unavailable', code: 'missing-row', row: target.row, reason: `Replay unavailable: target row ${target.row} could not be traced.` },
    };
  }
  if (checkedRow.trace.inputWidth !== target.inputWidth) {
    return {
      envelope: intentTest,
      report,
      outcome: {
        status: 'unavailable',
        code: 'width-mismatch',
        row: target.row,
        actualInputWidth: checkedRow.trace.inputWidth,
        reason: `Replay unavailable: row ${target.row} traced input width ${checkedRow.trace.inputWidth}, expected bound inputWidth ${target.inputWidth}.`,
      },
    };
  }

  const comparison = compareExpectedIncreases(checkedRow, target.increases);
  if (comparison.status === 'unavailable' || comparison.status === 'unset') {
    const unsupported = checkedRow.trace.operations.find(op => op.stitch === 'inc3' || op.stitch === 'dec');
    return {
      envelope: intentTest,
      report,
      outcome: {
        status: 'unavailable',
        code: 'unsupported-op',
        row: target.row,
        unsupportedStitch: unsupported?.stitch === 'inc3' || unsupported?.stitch === 'dec' ? unsupported.stitch : undefined,
        reason: comparison.status === 'unavailable' ? comparison.reason : 'Replay unavailable.',
      },
    };
  }

  const unexpectedRefs: UnexpectedIncreaseRef[] = comparison.unexpected.map(item => {
    const op = checkedRow.trace.operations.find(o => o.instruction === item.instruction && o.stitch === 'inc');
    return { position: item.position, instruction: item.instruction, token: item.token, source: op ? op.source : { token: item.token, start: 0, end: 0 } };
  });
  return {
    envelope: intentTest,
    report,
    outcome: {
      status: comparison.status,
      row: target.row,
      inputWidth: checkedRow.trace.inputWidth,
      checkedRow,
      comparison,
      unexpectedRefs,
      hasOtherFindings: report.rows.some(r => r.findings.length > 0),
    },
  };
}

export function evaluateIntentTestJson(raw: string): { result: IntentTestReplayResult } | { error: string } {
  const parsed = parseIntentTestJson(raw);
  return 'error' in parsed ? parsed : { result: replayIntentTest(parsed.intentTest) };
}

/**
 * Builds and validates an intent test envelope from a confirmed row target on a fully traced excerpt.
 */
export function buildIntentTestEnvelope(pattern: PatternInput, rowNumber: number, increases: number[]): IntentTestBuildResult {
  if (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || rowNumber > pattern.rows.length) {
    return { error: `Row ${rowNumber} is out of range for this excerpt.` };
  }
  const report = checkPattern(pattern);
  if (report.stopped) {
    const loc = report.stopped.row > 0 ? `row ${report.stopped.row}` : 'foundation setup';
    return { error: `Excerpt stopped at ${loc}; resolve trace errors before exporting an intent test.` };
  }
  const checkedRow = report.rows[rowNumber - 1];
  if (!checkedRow) return { error: `Row ${rowNumber} could not be traced.` };
  const unsupported = checkedRow.trace.operations.find(op => op.stitch === 'inc3' || op.stitch === 'dec');
  if (unsupported) return { error: `Row ${rowNumber} contains ${unsupported.stitch}; intent tests support sc and ordinary inc only.` };

  const checkedIncreases = validateTargetIncreases(increases, checkedRow.trace.inputWidth);
  if (typeof checkedIncreases === 'string') return { error: checkedIncreases };

  const envelope: IntentTestEnvelope = {
    format: INTENT_TEST_FORMAT,
    version: INTENT_TEST_VERSION,
    pattern: { ...pattern, rows: pattern.rows.map(r => ({ ...r })) },
    target: { row: rowNumber, inputWidth: checkedRow.trace.inputWidth, increases: checkedIncreases },
  };
  const json = serializeIntentTest(envelope);
  if (json.length > MAX_INTENT_TEST_CHARS || new TextEncoder().encode(json).length > MAX_INTENT_TEST_BYTES) {
    return { error: 'Intent test exceeds the 256 KiB limit.' };
  }
  return { envelope, json };
}

export function isIntentTestEnvelope(raw: string): boolean {
  if (raw.length > MAX_INTENT_TEST_CHARS || raw.startsWith('\uFEFF')) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainRecord(parsed) && parsed.format === INTENT_TEST_FORMAT;
  } catch {
    return false;
  }
}

export function formatIntentTestReport(result: IntentTestReplayResult): string {
  const clean = (value: string) => value.split(' ').map(formatToken).join(' ');
  const { pattern, target } = result.envelope;
  const markerTrimmed = pattern.marker.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  const lines: string[] = [
    'Pattern Witness Intent Test',
    `Foundation: ${clean(pattern.width)} stitches | Marker: ${markerTrimmed ? clean(markerTrimmed) : 'none'} | First direction: ${pattern.direction === 'ltr' ? 'L -> R' : 'R -> L'} | Turning chains confirmed uncounted: ${pattern.confirmTurning ? 'yes' : 'no'}`,
    `Target: Row ${target.row} | bound input width ${target.inputWidth} | expected increases [${target.increases.join(', ')}]`,
  ];
  const { outcome } = result;
  if (outcome.status === 'unavailable') {
    const at = outcome.row !== null ? ` (row ${outcome.row})` : '';
    lines.push(`Intent status: UNAVAILABLE [${outcome.code}]${at} — ${clean(outcome.reason)}`);
  } else {
    const { checkedRow, comparison, unexpectedRefs, hasOtherFindings } = outcome;
    const dir = checkedRow.trace.direction === 'ltr' ? 'L -> R' : 'R -> L';
    lines.push(`Target row (${dir}): "${clean(pattern.rows[target.row - 1]?.text ?? '')}" | out=${checkedRow.trace.outputWidth} | count=${checkedRow.checks.count.verdict} | mirror=${checkedRow.checks.mirror.verdict} | edge=${checkedRow.checks.edge.verdict}`);
    lines.push(`Intent status: ${outcome.status === 'match' ? 'MATCH' : 'MISMATCH'}`);
    if (comparison.missing.length) lines.push(`  - Missing physical positions: ${comparison.missing.join(', ')}`);
    if (unexpectedRefs.length) {
      lines.push(`  - Unexpected increases: ${unexpectedRefs.map(r => `#${r.position} (${clean(r.token)}, instr #${r.instruction})`).join(', ')}`);
    }
    if (hasOtherFindings) {
      for (const row of result.report.rows) {
        for (const f of row.findings) lines.push(`  - Row ${row.number} [${f.rule}/${f.kind}]: ${clean(f.message)}`);
      }
    }
  }
  lines.push('Scope: Applies strictly to the entered excerpt, declared rules, and uncounted turning chains.');
  return lines.join('\n');
}
