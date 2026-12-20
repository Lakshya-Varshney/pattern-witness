import type { CheckedRow } from './model';

export interface ObservedIncrease {
  position: number;
  instruction: number;
  token: string;
}

export type ExpectedIncreasesParseResult =
  | { positions: number[] }
  | { error: string };

export type ExpectedIncreasesComparison =
  | { status: 'unset' }
  | { status: 'unavailable'; reason: string; expected: number[] }
  | {
      status: 'match' | 'mismatch';
      expected: number[];
      observed: ObservedIncrease[];
      matched: number[];
      missing: number[];
      unexpected: ObservedIncrease[];
    };

/**
 * Parses comma- or whitespace-separated 1-based physical positions for ordinary `inc` operations.
 * Rejects empty input, non-ASCII separators, leading zeroes, duplicates, and out-of-range values.
 */
export function parseExpectedIncreases(raw: string, inputWidth: number): ExpectedIncreasesParseResult {
  if (!Number.isInteger(inputWidth) || inputWidth < 1) {
    return { error: 'Trace a valid input width before setting expected increase positions.' };
  }
  const trimmed = raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  if (!trimmed) {
    return { error: `Enter one or more positions from 1 to ${inputWidth} (e.g. 2, 7).` };
  }
  if (/[^0-9, \t\r\n]/.test(trimmed)) {
    return { error: `Use whole numbers separated by commas or spaces (1 to ${inputWidth}).` };
  }
  const tokens = trimmed.split(/[ \t\r\n,]+/).filter(Boolean);
  if (!tokens.length) {
    return { error: `Enter one or more positions from 1 to ${inputWidth} (e.g. 2, 7).` };
  }

  const seen = new Set<number>();
  const positions: number[] = [];
  for (const token of tokens) {
    if (!/^[1-9][0-9]*$/.test(token)) {
      return { error: `Invalid position "${token}". Use positive integers from 1 to ${inputWidth} with no leading zeroes.` };
    }
    const pos = Number(token);
    if (!Number.isSafeInteger(pos) || pos < 1 || pos > inputWidth) {
      return { error: `Position ${token} is out of range. Enter physical positions from 1 to ${inputWidth}.` };
    }
    if (seen.has(pos)) {
      return { error: `Duplicate position ${pos}. Enter each physical stitch position once.` };
    }
    seen.add(pos);
    positions.push(pos);
  }
  positions.sort((a, b) => a - b);
  return { positions };
}

/**
 * Compares declared expected increase positions against ordinary `inc` operations in the real row trace.
 * Returns unavailable for stopped rows and rows containing `inc3` or `dec`.
 */
export function compareExpectedIncreases(
  row: CheckedRow | undefined,
  expected: number[] | null,
): ExpectedIncreasesComparison {
  if (!expected || expected.length === 0) {
    return { status: 'unset' };
  }
  if (!row) {
    return {
      status: 'unavailable',
      reason: 'Row could not be traced. Fix the trace error before comparing expected increase positions.',
      expected,
    };
  }
  const unsupported = row.trace.operations.find(op => op.stitch === 'inc3' || op.stitch === 'dec');
  if (unsupported) {
    return {
      status: 'unavailable',
      reason: `Expected increase positions supports sc and ordinary inc only in this version (row contains ${unsupported.stitch}).`,
      expected,
    };
  }

  const observed: ObservedIncrease[] = row.trace.operations
    .filter(op => op.stitch === 'inc')
    .map(op => ({
      position: op.inputs[0],
      instruction: op.instruction,
      token: op.source.token,
    }))
    .sort((a, b) => a.position - b.position);

  const expectedSet = new Set(expected);
  const observedSet = new Set(observed.map(o => o.position));
  const matched = expected.filter(p => observedSet.has(p));
  const missing = expected.filter(p => !observedSet.has(p));
  const unexpected = observed.filter(o => !expectedSet.has(o.position));

  return {
    status: missing.length === 0 && unexpected.length === 0 ? 'match' : 'mismatch',
    expected,
    observed,
    matched,
    missing,
    unexpected,
  };
}
