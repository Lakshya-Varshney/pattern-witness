import { MAX_ROW_TEXT, MAX_STITCHES, type Finding, type Operation, type Source, type Stitch } from './model';

export const consumption: Record<Stitch, number> = { sc: 1, inc: 1, dec: 2 };
export const production: Record<Stitch, number> = { sc: 1, inc: 2, dec: 1 };

export function boundedInteger(text: string, max: number): number | null {
  const value = text.trim();
  if (value.length > String(max).length || !/^[1-9][0-9]*$/.test(value)) return null;
  const number = Number(value);
  return number <= max ? number : null;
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
  for (const match of text.matchAll(/\S+/g)) {
    const [token] = match;
    const source = { token, start: match.index, end: match.index + token.length };
    const parts = /^([0-9]*)(sc|inc|dec)$/.exec(token);
    if (!parts) return error('token', `“${token}” is unsupported. Enter sc, inc or dec, with an optional repeat like 2sc.`, source);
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
