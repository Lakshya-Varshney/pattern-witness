import { MAX_ROWS, emptyRow, type Direction, type PatternInput, type Setup, type Side, type SingleEdge } from './model';
import { formatToken } from './parse';

export const MAX_PATTERN_JSON_CHARS = 262_144;
const MAX_JSON_DEPTH = 32;

const VALID_SETUP: ReadonlySet<string> = new Set(['none', 'uncounted', 'counted', 'unknown']);
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const PATTERN_KEYS: ReadonlySet<string> = new Set(['width', 'marker', 'direction', 'confirmTurning', 'rows']);
const ROW_KEYS: ReadonlySet<string> = new Set(['text', 'expected', 'replacement', 'mirror', 'edge', 'edgeDec', 'singleEdge', 'setup']);

export type ImportResult = { pattern: PatternInput } | { error: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asStringField(obj: Record<string, unknown>, key: string, fallback?: string): string | null {
  if (!(key in obj)) return fallback ?? null;
  const val = obj[key];
  if (typeof val === 'string') return val;
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return null;
}

function inspectJsonStructure(raw: string): string | null {
  const scopes: (Set<string> | null)[] = [];
  // JSON.parse has already validated the grammar. Scan the original keys before duplicates are lost.
  for (const [token, quoted, colon] of raw.matchAll(/("(?:[^"\\]|\\[\s\S])*")([ \t\r\n]*:)?|[{}\[\]]/g)) {
    if (colon) {
      const key: string = JSON.parse(quoted);
      const keys = scopes[scopes.length - 1]!;
      if (FORBIDDEN_KEYS.has(key)) return 'Rejected JSON containing forbidden object keys.';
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

/**
 * Parses and strictly validates an imported JSON pattern without throwing or mutating prototypes.
 */
export function parsePatternJson(raw: string): ImportResult {
  if (raw.length > MAX_PATTERN_JSON_CHARS) {
    return { error: `JSON input exceeds the ${MAX_PATTERN_JSON_CHARS.toLocaleString('en-US')}-character limit.` };
  }
  if (!raw.trim()) {
    return { error: 'Paste or choose a JSON pattern first.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { error: `Invalid JSON: ${err instanceof Error ? err.message : 'syntax error'}.` };
  }

  const structureError = inspectJsonStructure(raw);
  if (structureError) return { error: structureError };
  if (!isPlainRecord(parsed)) {
    return { error: 'Pattern JSON must be an object with width, direction, confirmTurning, and rows.' };
  }
  const extra = Object.keys(parsed).find(key => !PATTERN_KEYS.has(key));
  if (extra !== undefined) return { error: `Unrecognized pattern field ${JSON.stringify(formatToken(extra))}.` };

  const width = asStringField(parsed, 'width');
  if (width === null) return { error: 'Field "width" must be a string or finite number.' };

  const marker = asStringField(parsed, 'marker', '');
  if (marker === null) return { error: 'Field "marker" must be a string or finite number.' };

  const direction = parsed.direction;
  if (direction !== 'ltr' && direction !== 'rtl') {
    return { error: 'Field "direction" must be "ltr" or "rtl".' };
  }

  if (typeof parsed.confirmTurning !== 'boolean') {
    return { error: 'Field "confirmTurning" must be a boolean.' };
  }

  if (!Array.isArray(parsed.rows)) {
    return { error: 'Field "rows" must be an array.' };
  }
  if (parsed.rows.length > MAX_ROWS) {
    return { error: `Pattern JSON has ${parsed.rows.length} rows; maximum is ${MAX_ROWS}.` };
  }

  const rows = [];
  for (let i = 0; i < parsed.rows.length; i++) {
    const item = parsed.rows[i];
    if (!isPlainRecord(item)) return { error: `Row ${i + 1} must be an object.` };
    const extra = Object.keys(item).find(key => !ROW_KEYS.has(key));
    if (extra !== undefined) return { error: `Row ${i + 1} has unrecognized field ${JSON.stringify(formatToken(extra))}.` };
    const text = item.text;
    if (typeof text !== 'string') return { error: `Row ${i + 1} field "text" must be a string.` };
    const expected = asStringField(item, 'expected', '');
    if (expected === null) return { error: `Row ${i + 1} field "expected" must be a string or finite number.` };
    const replacement = asStringField(item, 'replacement', '');
    if (replacement === null) return { error: `Row ${i + 1} field "replacement" must be a string or finite number.` };
    if (item.mirror !== undefined && typeof item.mirror !== 'boolean') {
      return { error: `Row ${i + 1} field "mirror" must be a boolean.` };
    }
    if (item.edge !== undefined && typeof item.edge !== 'boolean') {
      return { error: `Row ${i + 1} field "edge" must be a boolean.` };
    }
    if (item.edgeDec !== undefined && typeof item.edgeDec !== 'boolean') {
      return { error: `Row ${i + 1} field "edgeDec" must be a boolean.` };
    }
    const singleEdgeVal = 'singleEdge' in item ? item.singleEdge : 'none';
    if (singleEdgeVal !== 'none' && singleEdgeVal !== 'left' && singleEdgeVal !== 'right') {
      return { error: `Row ${i + 1} field "singleEdge" must be "none", "left", or "right".` };
    }
    const setupVal = 'setup' in item ? item.setup : 'none';
    if (typeof setupVal !== 'string' || !VALID_SETUP.has(setupVal)) {
      return { error: `Row ${i + 1} field "setup" must be "none", "uncounted", "counted", or "unknown".` };
    }
    rows.push({
      ...emptyRow(),
      text,
      expected,
      replacement,
      mirror: Boolean(item.mirror),
      edge: Boolean(item.edge),
      edgeDec: Boolean(item.edgeDec),
      singleEdge: singleEdgeVal as SingleEdge,
      setup: setupVal as Setup,
    });
  }

  return {
    pattern: {
      width,
      marker,
      direction: direction as Direction,
      confirmTurning: parsed.confirmTurning,
      rows,
    },
  };
}

export function serializePatternJson(pattern: PatternInput): string {
  return JSON.stringify(pattern, null, 2);
}

const MAX_HASH_LENGTH = 65_536;

/**
 * Encodes a pattern into a URL-safe base64url hash fragment (#pattern=...).
 */
export function encodePatternHash(pattern: PatternInput): { hash: string } | { error: string } {
  const json = JSON.stringify(pattern);
  const bytes = new TextEncoder().encode(json);
  const prefix = '#pattern=';
  if (prefix.length + Math.ceil(bytes.length * 4 / 3) > MAX_HASH_LENGTH) {
    return { error: 'This pattern exceeds the share-link size limit. Use JSON to share it.' };
  }
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64url = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return { hash: `${prefix}${base64url}` };
}

/**
 * Decodes and strictly validates a #pattern=... URL hash fragment without throwing.
 */
export function decodePatternHash(hash: string): ImportResult | null {
  if (!hash.startsWith('#pattern=')) return null;
  if (hash.length > MAX_HASH_LENGTH) {
    return { error: 'Shared link payload exceeds the maximum allowed URL length.' };
  }
  const encoded = hash.slice('#pattern='.length);
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    return { error: 'Shared link contains invalid base64url characters.' };
  }
  try {
    const padded = encoded.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(encoded.length / 4) * 4, '=');
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return parsePatternJson(json);
  } catch {
    return { error: 'Shared link could not be decoded.' };
  }
}

export function formatPlainReport(
  pattern: PatternInput,
  report: import('./model').Report,
  repair: import('./repair').RepairResult | null,
): string {
  // Keep regular ASCII spaces readable while neutralizing newlines, controls, and bidi chars.
  const clean = (value: string) => value.split(' ').map(formatToken).join(' ');
  const markerTrimmed = pattern.marker.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  const lines: string[] = [
    'Pattern Witness Report',
    `Foundation: ${clean(pattern.width)} stitches | Marker: ${markerTrimmed ? clean(markerTrimmed) : 'none'} | First direction: ${pattern.direction === 'ltr' ? 'L -> R' : 'R -> L'} | Turning chains confirmed uncounted: ${pattern.confirmTurning ? 'yes' : 'no'}`,
  ];
  if (report.stopped) {
    lines.push(`STOPPED at row ${report.stopped.row}: ${clean(report.stopped.message)}`);
  }
  for (const row of report.rows) {
    const dir = row.trace.direction === 'ltr' ? 'L -> R' : 'R -> L';
    const gapText = row.trace.outputGaps.length
      ? `${row.trace.outputGaps.join(',')}${row.trace.lostGaps.length ? ` (lost: ${row.trace.lostGaps.map(l => l.gap).join(',')})` : ''}`
      : row.trace.lostGaps.length ? 'LOST' : 'none';
    const extraChecks = [
      row.checks.edgeDec.verdict !== 'unchecked' ? `edgeDec=${row.checks.edgeDec.verdict}` : '',
      row.checks.singleEdge.verdict !== 'unchecked' ? `singleEdge=${row.checks.singleEdge.verdict}` : '',
    ].filter(Boolean).join(' | ');
    lines.push(
      `Row ${row.number} (${dir}): "${clean(pattern.rows[row.number - 1]?.text ?? '')}" | out=${row.trace.outputWidth} | gap=${gapText} | count=${row.checks.count.verdict} | mirror=${row.checks.mirror.verdict} | edge=${row.checks.edge.verdict}${extraChecks ? ` | ${extraChecks}` : ''}`,
    );
    for (const f of row.findings) {
      lines.push(`  - [${f.rule}/${f.kind}] ${f.message}`);
    }
  }
  if (repair) {
    lines.push(`Repair (row ${repair.row}, preserve ${repair.preserve}): [${repair.status}] ${repair.reason}`);
  }
  lines.push('Scope: Verdicts apply strictly to the declared rule(s) on this entered excerpt with uncounted turning chains.');
  return lines.join('\n');
}

export function isValidSide(value: string): value is Side {
  return value === 'left' || value === 'right';
}
