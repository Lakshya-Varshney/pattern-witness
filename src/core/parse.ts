import { MAX_ROW_TEXT, MAX_STITCHES, type Finding, type Operation, type Source, type Stitch } from './model';

export const consumption: Record<Stitch, number> = { sc: 1, inc: 1, inc3: 1, dec: 2 };
export const production: Record<Stitch, number> = { sc: 1, inc: 2, inc3: 3, dec: 1 };

const ASCII_TRIM = /^[ \t\r\n]+|[ \t\r\n]+$/g;
const INVISIBLE_OR_FORMAT = /[\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}\u034F]/u;

export function formatToken(token: string): string {
  // Make control, bidi, joiner, and non-ASCII space characters visible as U+XXXX.
  return Array.from(token).map(ch => {
    if (INVISIBLE_OR_FORMAT.test(ch)) {
      return `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
    }
    return ch;
  }).join('');
}

export function boundedInteger(text: string, max: number): number | null {
  const value = text.replace(ASCII_TRIM, '');
  if (value.length > String(max).length || !/^[1-9][0-9]*$/.test(value)) return null;
  const number = Number(value);
  return number <= max ? number : null;
}

/**
 * Parses one marker gap ("4") or comma-separated interior marker gaps ("2, 6").
 * Rejects duplicates, zero/out-of-range gaps, and empty segments.
 */
export function parseMarkers(text: string, width: number): number[] | null {
  const trimmed = text.replace(ASCII_TRIM, '');
  if (!trimmed) return [];
  const parts = trimmed.split(',');
  const seen = new Set<number>();
  const gaps: number[] = [];
  for (const part of parts) {
    const gap = boundedInteger(part, width - 1);
    if (gap === null || seen.has(gap)) return null;
    seen.add(gap);
    gaps.push(gap);
  }
  return gaps.sort((a, b) => a - b);
}

type ParsedRow = { operations: Operation[] } | { error: Finding };

export function parseRow(text: string, row: number): ParsedRow {
  const error = (code: string, message: string, source?: Source): ParsedRow => ({
    error: { row, rule: 'input', kind: 'fail', code, message, source },
  });
  if (text.length > MAX_ROW_TEXT) return error('row-length', `Use at most ${MAX_ROW_TEXT} characters per row.`);

  const runs: { stitch: Stitch; count: number; source: Source }[] = [];
  let produced = 0;
  let consumed = 0;
  // Split strictly on ASCII whitespace so BOM/NBSP cannot silently act as token separators.
  for (const match of text.matchAll(/[^ \t\r\n]+/g)) {
    const [token] = match;
    const source = { token, start: match.index, end: match.index + token.length };
    // Match inc3 before inc so "2inc3" parses as inc3 rather than rejecting "3".
    const parts = /^([0-9]*)(sc|inc3|inc|dec)$/.exec(token);
    if (!parts) {
      return error('token', `“${formatToken(token)}” is unsupported. Enter sc, inc, inc3 or dec, with an optional repeat like 2sc.`, source);
    }
    const stitch = parts[2] as Stitch;
    const count = parts[1] === '' ? 1 : boundedInteger(parts[1], MAX_STITCHES);
    if (count === null) return error('repeat', `Repeat counts must be whole numbers from 1 to ${MAX_STITCHES}, without leading zeroes.`, source);
    consumed += consumption[stitch] * count;
    produced += production[stitch] * count;
    if (consumed > MAX_STITCHES || produced > MAX_STITCHES) {
      return error('row-width', `A row can consume and produce at most ${MAX_STITCHES} stitches.`, source);
    }
    runs.push({ stitch, count, source });
  }
  if (!runs.length) return error('empty-row', 'Enter at least one stitch operation.');

  const operations: Operation[] = [];
  for (const { stitch, count, source } of runs) {
    for (let repeatIndex = 1; repeatIndex <= count; repeatIndex++) {
      operations.push({ stitch, instruction: operations.length + 1, source, repeatIndex, repeatCount: count });
    }
  }
  return { operations };
}
