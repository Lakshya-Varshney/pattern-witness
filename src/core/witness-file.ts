import { compareBaseline, pinBaseline, type BaselineComparison, type BaselineSnapshot } from './baseline';
import { checkPattern } from './check';
import { MAX_PATTERN_JSON_CHARS, parsePatternJson } from './io';
import type { PatternInput, Report } from './model';
import { formatToken } from './parse';
import { CHECK_LABELS } from './repair-diff';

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

/**
 * Formats a concise plain-text errata / comparison summary safe to paste into review notes.
 */
export function formatWitnessReport(
  baseline: PatternInput,
  draft: PatternInput,
  draftReport: Report,
  comparison: BaselineComparison,
): string {
  const clean = (value: string) => value.split(' ').map(formatToken).join(' ');
  const markerTrimmed = draft.marker.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  const lines: string[] = [
    'Pattern Witness Comparison Report',
    `Foundation: ${clean(draft.width)} stitches | Marker: ${markerTrimmed ? clean(markerTrimmed) : 'none'} | First direction: ${draft.direction === 'ltr' ? 'L -> R' : 'R -> L'} | Turning chains confirmed uncounted: ${draft.confirmTurning ? 'yes' : 'no'}`,
  ];
  if (comparison.status === 'paused') {
    lines.push(`Status: PAUSED (${comparison.reason}). Restore matching setup/rules or re-pin.`);
    return lines.join('\n');
  }
  if (comparison.status === 'stopped') {
    const loc = comparison.finding.row > 0 ? `row ${comparison.finding.row}` : 'foundation setup';
    lines.push(`Status: STOPPED at ${loc}: ${clean(comparison.finding.message)}`);
    return lines.join('\n');
  }

  const countList = draftReport.rows.map(row => row.trace.outputWidth).join(', ');
  lines.push(comparison.allCountsMatch
    ? `Counts: all match baseline (${countList}).`
    : `Counts: changed from baseline (draft: ${countList}).`);
  const first = comparison.firstRegression;
  if (first) {
    const f = comparison.firstFinding?.finding;
    const pos = f?.positions?.length ? ` | physical ${[...f.positions].sort((a, b) => a - b).join('-')}` : '';
    const op = f?.operation
      ? ` | instr #${f.operation.instruction} (${clean(f.operation.source.token)}${f.operation.repeatCount > 1 ? `, #${f.operation.repeatIndex} of ${f.operation.repeatCount}` : ''})`
      : '';
    lines.push(`First new consequence: Row ${first.row} [${first.rule}/${first.kind}]${op}${pos} — ${clean(f?.message ?? first.message)}`);
  } else {
    lines.push('First new consequence: none under declared rules.');
  }

  for (const row of comparison.rows) {
    const bText = clean(baseline.rows[row.number - 1]?.text ?? '');
    const dText = clean(draft.rows[row.number - 1]?.text ?? '');
    const label = row.edited ? 'edited' : 'unchanged';
    lines.push(`Row ${row.number} (${label}) | out ${row.beforeCount} -> ${row.afterCount} | pinned: "${bText}" | draft: "${dText}"`);
    for (const mc of row.markerChanges) {
      const val = mc.label ? clean(mc.label) : `${mc.before ?? 'none'} -> ${mc.after ?? 'none'}`;
      lines.push(`  - ${mc.field === 'inputGap' ? 'Input gap' : 'Output gap'}: ${val}`);
    }
    for (const cc of row.checkChanges) {
      lines.push(`  - ${CHECK_LABELS[cc.rule]}: ${cc.before} -> ${cc.after}`);
    }
    if (row.placementDiff) {
      const fmt = (items: typeof row.placementDiff.removed) => items.map(it => (
        `${it.stitch}@${it.positions.join('-')} (${clean(it.token)} #${it.instruction})`
      )).join(', ') || 'none';
      lines.push(`  - Shaping placement review (verdicts unchanged): baseline [${fmt(row.placementDiff.removed)}] | draft [${fmt(row.placementDiff.added)}]`);
    }
  }
  lines.push('Scope: Applies strictly to the entered excerpt, declared rules, and uncounted turning chains.');
  return lines.join('\n');
}

/**
 * Formats a GitHub/Notion-ready Markdown errata table for a baseline comparison.
 */
export function formatWitnessMarkdown(
  baseline: PatternInput,
  draft: PatternInput,
  draftReport: Report,
  comparison: BaselineComparison,
): string {
  const cell = (value: string) => value.split(' ').map(formatToken).join(' ').replaceAll('|', '\\|');
  if (comparison.status !== 'compared') {
    return `**Pattern Witness Comparison (${comparison.status.toUpperCase()})** — no completed verdict table available.`;
  }
  const counts = draftReport.rows.map(r => r.trace.outputWidth).join(', ');
  const header = [
    '### Pattern Witness Errata Summary',
    '',
    `- Setup: ${cell(draft.width)} sts · marker: ${draft.marker.trim() ? cell(draft.marker.trim()) : 'none'} · first dir: ${draft.direction === 'ltr' ? 'L → R' : 'R → L'} · uncounted turning chains`,
    `- Counts: ${comparison.allCountsMatch ? `all match (${counts})` : `changed (draft: ${counts})`}`,
    `- First new consequence: ${comparison.firstRegression ? `Row ${comparison.firstRegression.row} (${comparison.firstRegression.rule}/${comparison.firstRegression.kind})` : 'none under declared rules'}`,
    '',
    '| Row | Dir | Status | Pinned | Draft | Out | Marker | Verdict / Review |',
    '|---|---|---|---|---|---|---|---|',
  ];
  const rows = comparison.rows.map(row => {
    const afterRow = draftReport.rows[row.number - 1];
    const dir = afterRow?.trace.direction === 'rtl' ? 'R → L' : 'L → R';
    const bText = cell(baseline.rows[row.number - 1]?.text ?? '');
    const dText = cell(draft.rows[row.number - 1]?.text ?? '');
    const marker = row.markerChanges.map(mc => (
      `${mc.field === 'inputGap' ? 'in' : 'out'} ${mc.label ? cell(mc.label) : `${mc.before ?? 'none'} → ${mc.after ?? 'none'}`}`
    )).join('; ') || 'unchanged';
    const verdicts = row.checkChanges.map(cc => `${CHECK_LABELS[cc.rule]}: ${cc.before} → ${cc.after}`);
    if (row.placementDiff) {
      const rem = row.placementDiff.removed.map(it => `${it.stitch}@${it.positions.join('–')}`).join(', ') || 'none';
      const add = row.placementDiff.added.map(it => `${it.stitch}@${it.positions.join('–')}`).join(', ') || 'none';
      verdicts.push(`placement review: [${rem}] → [${add}]`);
    }
    return `| ${row.number} | ${dir} | ${row.edited ? 'edited' : 'unchanged'} | \`${bText}\` | \`${dText}\` | ${row.beforeCount} → ${row.afterCount} | ${marker} | ${verdicts.join('; ') || 'no change'} |`;
  });
  return [...header, ...rows, '', '_Scope: entered excerpt, declared rules, and uncounted turning chains only._'].join('\n');
}
