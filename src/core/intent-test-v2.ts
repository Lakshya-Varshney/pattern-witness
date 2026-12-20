import { checkPattern } from './check';
import { compareExpectedIncreases } from './expected-increases';
import {
  INTENT_TEST_FORMAT,
  MAX_INTENT_TEST_BYTES,
  MAX_INTENT_TEST_CHARS,
  evaluateIntentTestJson,
  inspectIntentJson,
  isPlainRecord,
  validateTargetIncreases,
  type IntentTestReplayOutcome,
  type IntentTestReplayResult,
  type IntentTestTarget,
  type UnexpectedIncreaseRef,
} from './intent-test';
import { parsePatternJson } from './io';
import { MAX_ROWS, MAX_STITCHES, type PatternInput, type Report } from './model';
import { formatToken } from './parse';

export const INTENT_TEST_V2_VERSION = 2;
const ENVELOPE_KEYS_V2: ReadonlySet<string> = new Set(['format', 'version', 'pattern', 'targets']);
const TARGET_KEYS_V2: ReadonlySet<string> = new Set(['row', 'inputWidth', 'increases']);
const POSITIVE_INT_PATHS_V2: ReadonlySet<string> = new Set([
  'root.version',
  'root.targets[*].row',
  'root.targets[*].inputWidth',
  'root.targets[*].increases[*]',
]);

export interface IntentTestV2Envelope {
  format: typeof INTENT_TEST_FORMAT;
  version: typeof INTENT_TEST_V2_VERSION;
  pattern: PatternInput;
  targets: IntentTestTarget[];
}

export type AnyIntentTestEnvelope =
  | import('./intent-test').IntentTestEnvelope
  | IntentTestV2Envelope;

export interface IntentTestV2ReplayResult {
  envelope: IntentTestV2Envelope;
  report: Report;
  overallStatus: 'match' | 'mismatch' | 'unavailable';
  targetOutcomes: IntentTestReplayOutcome[];
  hasOtherFindings: boolean;
}

export type AnyIntentTestReplayResult =
  | { version: 1; result: IntentTestReplayResult }
  | { version: 2; result: IntentTestV2ReplayResult };

export type IntentTestV2ParseResult = { intentTest: IntentTestV2Envelope } | { error: string };
export type IntentTestV2BuildResult = { envelope: IntentTestV2Envelope; json: string } | { error: string };

export function serializeIntentTestV2(intentTest: IntentTestV2Envelope): string {
  return JSON.stringify(intentTest, null, 2);
}

/**
 * Strictly parses a portable `pattern-witness-intent-test` v2 multi-row envelope.
 * Rejects duplicate/escaped keys, cross-version fields, out-of-range rows, and invalid targets.
 */
export function parseIntentTestV2Json(raw: string): IntentTestV2ParseResult {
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
  const rawError = inspectIntentJson(raw, POSITIVE_INT_PATHS_V2);
  if (rawError) return { error: rawError };

  if (!isPlainRecord(parsed)) return { error: 'Intent test JSON must be an object with format, version, pattern, and targets.' };
  const extraEnvelope = Object.keys(parsed).find(key => !ENVELOPE_KEYS_V2.has(key));
  if (extraEnvelope !== undefined) return { error: `Unrecognized intent test field ${JSON.stringify(formatToken(extraEnvelope))}.` };
  if (parsed.format !== INTENT_TEST_FORMAT) return { error: `Unsupported intent test format; expected "${INTENT_TEST_FORMAT}".` };
  if (parsed.version !== INTENT_TEST_V2_VERSION) return { error: `Unsupported intent test version; expected ${INTENT_TEST_V2_VERSION}.` };
  if (!isPlainRecord(parsed.pattern)) return { error: 'Field "pattern" must be a pattern object.' };
  if (!Array.isArray(parsed.targets)) return { error: 'Field "targets" must be an array of target objects.' };

  const patParsed = parsePatternJson(JSON.stringify(parsed.pattern));
  if ('error' in patParsed) return { error: `Pattern excerpt: ${patParsed.error}` };

  const rowCount = patParsed.pattern.rows.length;
  if (parsed.targets.length < 2 || parsed.targets.length > MAX_ROWS) {
    return { error: `Field "targets" must contain between 2 and ${MAX_ROWS} row targets.` };
  }
  if (parsed.targets.length > rowCount) {
    return { error: `Field "targets" has ${parsed.targets.length} entries, exceeding the excerpt's ${rowCount} rows.` };
  }

  const seenRows = new Set<number>();
  const targets: IntentTestTarget[] = [];
  for (let i = 0; i < parsed.targets.length; i++) {
    const item = parsed.targets[i];
    if (!isPlainRecord(item)) return { error: `Field "targets[${i}]" must be an object with row, inputWidth, and increases.` };
    const extraTarget = Object.keys(item).find(key => !TARGET_KEYS_V2.has(key));
    if (extraTarget !== undefined) return { error: `Unrecognized target field ${JSON.stringify(formatToken(extraTarget))} in targets[${i}].` };

    const { row, inputWidth, increases } = item;
    if (typeof row !== 'number' || !Number.isSafeInteger(row) || row < 1 || row > rowCount) {
      return { error: `Field "targets[${i}].row" must be an integer from 1 to ${Math.max(1, rowCount)}.` };
    }
    if (seenRows.has(row)) return { error: `Duplicate target row ${row} in "targets".` };
    seenRows.add(row);

    if (typeof inputWidth !== 'number' || !Number.isSafeInteger(inputWidth) || inputWidth < 1 || inputWidth > MAX_STITCHES) {
      return { error: `Field "targets[${i}].inputWidth" must be an integer from 1 to ${MAX_STITCHES}.` };
    }
    const checkedIncreases = validateTargetIncreases(increases, inputWidth);
    if (typeof checkedIncreases === 'string') return { error: checkedIncreases.replace('"target.increases', `"targets[${i}].increases`) };
    targets.push({ row, inputWidth, increases: checkedIncreases });
  }

  targets.sort((a, b) => a.row - b.row);
  return {
    intentTest: { format: INTENT_TEST_FORMAT, version: INTENT_TEST_V2_VERSION, pattern: patParsed.pattern, targets },
  };
}

/**
 * Traces the excerpt once and evaluates every declared row target independently.
 */
export function replayIntentTestV2(intentTest: IntentTestV2Envelope): IntentTestV2ReplayResult {
  const report = checkPattern(intentTest.pattern);
  const hasOtherFindings = report.rows.some(r => r.findings.length > 0);
  const targetOutcomes: IntentTestReplayOutcome[] = [];

  for (const target of intentTest.targets) {
    if (report.stopped) {
      const loc = report.stopped.row > 0 ? `row ${report.stopped.row}` : 'foundation setup';
      targetOutcomes.push({
        status: 'unavailable',
        code: 'stopped',
        row: report.stopped.row > 0 ? report.stopped.row : null,
        reason: `Replay unavailable: excerpt stopped at ${loc}: ${report.stopped.message}`,
      });
      continue;
    }
    const checkedRow = report.rows[target.row - 1];
    if (!checkedRow) {
      targetOutcomes.push({
        status: 'unavailable',
        code: 'missing-row',
        row: target.row,
        reason: `Replay unavailable: target row ${target.row} could not be traced.`,
      });
      continue;
    }
    if (checkedRow.trace.inputWidth !== target.inputWidth) {
      targetOutcomes.push({
        status: 'unavailable',
        code: 'width-mismatch',
        row: target.row,
        actualInputWidth: checkedRow.trace.inputWidth,
        reason: `Replay unavailable: row ${target.row} traced input width ${checkedRow.trace.inputWidth}, expected bound inputWidth ${target.inputWidth}.`,
      });
      continue;
    }
    const comparison = compareExpectedIncreases(checkedRow, target.increases);
    if (comparison.status === 'unavailable' || comparison.status === 'unset') {
      const unsupported = checkedRow.trace.operations.find(op => op.stitch === 'inc3' || op.stitch === 'dec');
      targetOutcomes.push({
        status: 'unavailable',
        code: 'unsupported-op',
        row: target.row,
        unsupportedStitch: unsupported?.stitch === 'inc3' || unsupported?.stitch === 'dec' ? unsupported.stitch : undefined,
        reason: comparison.status === 'unavailable' ? comparison.reason : 'Replay unavailable.',
      });
      continue;
    }
    const unexpectedRefs: UnexpectedIncreaseRef[] = comparison.unexpected.map(item => {
      const op = checkedRow.trace.operations.find(o => o.instruction === item.instruction && o.stitch === 'inc');
      return { position: item.position, instruction: item.instruction, token: item.token, source: op ? op.source : { token: item.token, start: 0, end: 0 } };
    });
    targetOutcomes.push({
      status: comparison.status,
      row: target.row,
      inputWidth: checkedRow.trace.inputWidth,
      checkedRow,
      comparison,
      unexpectedRefs,
      hasOtherFindings,
    });
  }

  const overallStatus: IntentTestV2ReplayResult['overallStatus'] = targetOutcomes.some(t => t.status === 'unavailable')
    ? 'unavailable'
    : targetOutcomes.some(t => t.status === 'mismatch')
      ? 'mismatch'
      : 'match';

  return { envelope: intentTest, report, overallStatus, targetOutcomes, hasOtherFindings };
}

/**
 * Evaluates either a v1 (`target`) or v2 (`targets`) `pattern-witness-intent-test` JSON string.
 */
export function evaluateAnyIntentTestJson(raw: string): { evaluated: AnyIntentTestReplayResult } | { error: string } {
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
  if (!isPlainRecord(parsed)) {
    return { error: 'Intent test JSON must be an object with format, version, pattern, and target/targets.' };
  }
  if (parsed.version === INTENT_TEST_V2_VERSION) {
    const v2 = parseIntentTestV2Json(raw);
    return 'error' in v2 ? v2 : { evaluated: { version: 2, result: replayIntentTestV2(v2.intentTest) } };
  }
  const v1 = evaluateIntentTestJson(raw);
  return 'error' in v1 ? v1 : { evaluated: { version: 1, result: v1.result } };
}

/**
 * Builds and validates a canonical v2 multi-row intent test envelope from 2..100 confirmed targets.
 */
export function buildIntentTestV2Envelope(pattern: PatternInput, targets: IntentTestTarget[]): IntentTestV2BuildResult {
  if (targets.length < 2 || targets.length > MAX_ROWS) {
    return { error: `Multi-row intent tests require between 2 and ${MAX_ROWS} confirmed row targets.` };
  }
  const report = checkPattern(pattern);
  if (report.stopped) {
    const loc = report.stopped.row > 0 ? `row ${report.stopped.row}` : 'foundation setup';
    return { error: `Excerpt stopped at ${loc}; resolve trace errors before exporting an intent test.` };
  }
  const sorted = [...targets].sort((a, b) => a.row - b.row);
  const seen = new Set<number>();
  const normalized: IntentTestTarget[] = [];
  for (const target of sorted) {
    if (seen.has(target.row)) return { error: `Duplicate target row ${target.row}.` };
    seen.add(target.row);
    const checkedRow = report.rows[target.row - 1];
    if (!checkedRow) return { error: `Row ${target.row} could not be traced.` };
    if (checkedRow.trace.inputWidth !== target.inputWidth) {
      return { error: `Row ${target.row} input width changed (${target.inputWidth} → ${checkedRow.trace.inputWidth}); reconfirm before exporting.` };
    }
    const unsupported = checkedRow.trace.operations.find(op => op.stitch === 'inc3' || op.stitch === 'dec');
    if (unsupported) return { error: `Row ${target.row} contains ${unsupported.stitch}; intent tests support sc and ordinary inc only.` };
    const checkedIncreases = validateTargetIncreases(target.increases, checkedRow.trace.inputWidth);
    if (typeof checkedIncreases === 'string') return { error: checkedIncreases };
    normalized.push({ row: target.row, inputWidth: checkedRow.trace.inputWidth, increases: checkedIncreases });
  }

  const envelope: IntentTestV2Envelope = {
    format: INTENT_TEST_FORMAT,
    version: INTENT_TEST_V2_VERSION,
    pattern: { ...pattern, rows: pattern.rows.map(r => ({ ...r })) },
    targets: normalized,
  };
  const json = serializeIntentTestV2(envelope);
  if (json.length > MAX_INTENT_TEST_CHARS || new TextEncoder().encode(json).length > MAX_INTENT_TEST_BYTES) {
    return { error: 'Intent test exceeds the 256 KiB limit.' };
  }
  return { envelope, json };
}

export function formatIntentTestV2Report(result: IntentTestV2ReplayResult): string {
  const clean = (value: string) => value.split(' ').map(formatToken).join(' ');
  const { pattern, targets } = result.envelope;
  const markerTrimmed = pattern.marker.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  const lines: string[] = [
    'Pattern Witness Multi-Row Intent Test (v2)',
    `Foundation: ${clean(pattern.width)} stitches | Marker: ${markerTrimmed ? clean(markerTrimmed) : 'none'} | First direction: ${pattern.direction === 'ltr' ? 'L -> R' : 'R -> L'} | Turning chains confirmed uncounted: ${pattern.confirmTurning ? 'yes' : 'no'}`,
    `Targets: ${targets.length} rows (${targets.map(t => `row ${t.row}`).join(', ')}) | Overall status: ${result.overallStatus.toUpperCase()}`,
  ];
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const outcome = result.targetOutcomes[i];
    if (outcome.status === 'unavailable') {
      lines.push(`Row ${target.row} (bound width ${target.inputWidth}, expected [${target.increases.join(', ')}]): UNAVAILABLE [${outcome.code}] — ${clean(outcome.reason)}`);
      continue;
    }
    const { checkedRow, comparison, unexpectedRefs } = outcome;
    const dir = checkedRow.trace.direction === 'ltr' ? 'L -> R' : 'R -> L';
    lines.push(`Row ${target.row} (${dir}, width ${outcome.inputWidth}, out=${checkedRow.trace.outputWidth}, count=${checkedRow.checks.count.verdict}, mirror=${checkedRow.checks.mirror.verdict}, edge=${checkedRow.checks.edge.verdict}): ${outcome.status.toUpperCase()}`);
    if (comparison.missing.length) lines.push(`  - Missing physical positions: ${comparison.missing.join(', ')}`);
    if (unexpectedRefs.length) {
      lines.push(`  - Unexpected increases: ${unexpectedRefs.map(r => `#${r.position} (${clean(r.token)}, instr #${r.instruction})`).join(', ')}`);
    }
  }
  if (result.hasOtherFindings) {
    lines.push('Other checker findings:');
    for (const row of result.report.rows) {
      for (const f of row.findings) lines.push(`  - Row ${row.number} [${f.rule}/${f.kind}]: ${clean(f.message)}`);
    }
  }
  lines.push('Scope: Applies strictly to the entered excerpt, declared rules, and uncounted turning chains.');
  return lines.join('\n');
}
