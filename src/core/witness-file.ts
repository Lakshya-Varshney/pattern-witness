import { compareBaseline, pinBaseline, type BaselineComparison, type BaselineSnapshot } from './baseline';
import { checkPattern } from './check';
import { MAX_PATTERN_JSON_CHARS, parsePatternJson } from './io';
import type { PatternInput, Report } from './model';
import { formatToken } from './parse';

export const WITNESS_CASE_FORMAT = 'pattern-witness-case';
export const WITNESS_CASE_VERSION = 1;
export const MAX_WITNESS_FILE_BYTES = 256 * 1024;
const MAX_JSON_DEPTH = 32;
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const WITNESS_KEYS: ReadonlySet<string> = new Set(['format', 'version', 'baseline', 'draft']);

export type WitnessImportResult =
  | { baseline: BaselineSnapshot; draft: PatternInput; report: Report; comparison: BaselineComparison }
  | { error: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function inspectRawStructure(raw: string): string | null {
  const scopes: (Set<string> | null)[] = [];
  for (const [token, quoted, colon] of raw.matchAll(/("(?:[^"\\]|\\[\s\S])*")([ \t\r\n]*:)?|[{}[\]]/g)) {
    if (colon) {
      const key: string = JSON.parse(quoted);
      const keys = scopes[scopes.length - 1]!;
      if (FORBIDDEN_KEYS.has(key)) return 'Rejected witness JSON containing forbidden object keys.';
      if (keys.has(key)) return `Duplicate JSON field ${JSON.stringify(formatToken(key))}.`;
      keys.add(key);
    } else if (token === '{' || token === '[') {
      if (scopes.length > MAX_JSON_DEPTH) return `JSON nesting depth exceeds the maximum of ${MAX_JSON_DEPTH}.`;
      scopes.push(token === '{' ? new Set() : null);
    } else if (token === '}' || token === ']') {
      scopes.pop();
    }
  }
  return null;
}

export function serializeWitnessCase(baseline: PatternInput, draft: PatternInput): string {
  return JSON.stringify({
    format: WITNESS_CASE_FORMAT,
    version: WITNESS_CASE_VERSION,
    baseline,
    draft,
  }, null, 2);
}

/**
 * Parses an untrusted replayable witness file and recomputes both excerpts through checkPattern.
 */
export function parseWitnessCaseJson(raw: string): WitnessImportResult {
  if (raw.length > MAX_PATTERN_JSON_CHARS) {
    return { error: `Witness file exceeds the ${MAX_PATTERN_JSON_CHARS.toLocaleString('en-US')}-character limit.` };
  }
  if (!raw.trim()) {
    return { error: 'Choose or paste a witness case JSON file first.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { error: `Invalid witness JSON: ${err instanceof Error ? err.message : 'syntax error'}.` };
  }

  const structureError = inspectRawStructure(raw);
  if (structureError) return { error: structureError };
  if (!isPlainRecord(parsed)) {
    return { error: 'Witness JSON must be an object with format, version, baseline, and draft.' };
  }
  const extra = Object.keys(parsed).find(key => !WITNESS_KEYS.has(key));
  if (extra !== undefined) return { error: `Unrecognized witness field ${JSON.stringify(formatToken(extra))}.` };

  if (parsed.format !== WITNESS_CASE_FORMAT) {
    return { error: `Unsupported witness format; expected "${WITNESS_CASE_FORMAT}".` };
  }
  if (parsed.version !== WITNESS_CASE_VERSION) {
    return { error: `Unsupported witness version; expected ${WITNESS_CASE_VERSION}.` };
  }
  if (!isPlainRecord(parsed.baseline)) {
    return { error: 'Field "baseline" must be a pattern object.' };
  }
  if (!isPlainRecord(parsed.draft)) {
    return { error: 'Field "draft" must be a pattern object.' };
  }

  const baseParsed = parsePatternJson(JSON.stringify(parsed.baseline));
  if ('error' in baseParsed) return { error: `Baseline excerpt: ${baseParsed.error}` };
  const draftParsed = parsePatternJson(JSON.stringify(parsed.draft));
  if ('error' in draftParsed) return { error: `Edited excerpt: ${draftParsed.error}` };

  const baseReport = checkPattern(baseParsed.pattern);
  if (baseReport.stopped) {
    const loc = baseReport.stopped.row > 0 ? `row ${baseReport.stopped.row}` : 'foundation setup';
    return { error: `Baseline excerpt stopped at ${loc}: ${baseReport.stopped.message}` };
  }
  const snapshot = pinBaseline(baseParsed.pattern);
  if (!snapshot) return { error: 'Baseline excerpt could not be pinned.' };

  const draftReport = checkPattern(draftParsed.pattern);
  if (draftReport.stopped) {
    const loc = draftReport.stopped.row > 0 ? `row ${draftReport.stopped.row}` : 'foundation setup';
    return { error: `Edited excerpt stopped at ${loc}: ${draftReport.stopped.message}` };
  }

  const comparison = compareBaseline(snapshot, draftParsed.pattern, draftReport);
  if (comparison.status === 'paused') {
    return { error: 'Witness excerpts do not share the same foundation, row settings, rules, or row structure.' };
  }

  return { baseline: snapshot, draft: draftParsed.pattern, report: draftReport, comparison };
}

export function isWitnessCaseEnvelope(raw: string): boolean {
  if (raw.length > MAX_PATTERN_JSON_CHARS) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainRecord(parsed) && parsed.format === WITNESS_CASE_FORMAT;
  } catch {
    return false;
  }
}

export type FocusedWitnessResult =
  | { json: string; throughRow: number; omittedRows: number }
  | { error: string };

function findingSignature(comparison: Extract<BaselineComparison, { status: 'compared' }>): string {
  const reg = comparison.firstRegression;
  const f = comparison.firstFinding?.finding;
  const pos = f?.positions ? [...f.positions].sort((a, b) => a - b).join(',') : '';
  return [
    reg?.row ?? '',
    reg?.rule ?? '',
    reg?.kind ?? '',
    f?.operation?.instruction ?? '',
    f?.operation?.source.token ?? '',
    pos,
  ].join('|');
}

/**
 * Builds and self-verifies a minimal witness prefix ending at the first new consequence.
 */
export function buildFocusedWitnessCase(
  baseline: PatternInput,
  draft: PatternInput,
  comparison: BaselineComparison | null,
): FocusedWitnessResult {
  if (!comparison || comparison.status !== 'compared' || !comparison.firstRegression) {
    return { error: 'No first new consequence to isolate; use the full witness download.' };
  }
  const throughRow = comparison.firstRegression.row;
  const omittedRows = draft.rows.length - throughRow;
  if (throughRow < 1 || omittedRows <= 0) {
    return { error: 'All rows are already needed for the first new consequence; use the full witness download.' };
  }
  const focusedBaseline: PatternInput = { ...baseline, rows: baseline.rows.slice(0, throughRow) };
  const focusedDraft: PatternInput = { ...draft, rows: draft.rows.slice(0, throughRow) };
  const json = serializeWitnessCase(focusedBaseline, focusedDraft);
  if (json.length > MAX_PATTERN_JSON_CHARS || new TextEncoder().encode(json).length > MAX_WITNESS_FILE_BYTES) {
    return { error: 'Focused witness exceeds the 256 KiB limit. You can still print the witness.' };
  }
  const replayed = parseWitnessCaseJson(json);
  if ('error' in replayed || replayed.comparison.status !== 'compared') {
    return { error: 'Focused witness failed replay verification and was not exported.' };
  }
  if (findingSignature(replayed.comparison) !== findingSignature(comparison)) {
    return { error: 'Focused witness did not reproduce the same first consequence and was not exported.' };
  }
  return { json, throughRow, omittedRows };
}
