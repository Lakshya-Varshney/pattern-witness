import { checkPattern } from '../core/check';
import { parseExpectedIncreases } from '../core/expected-increases';
import type { IntentTestReplayResult } from '../core/intent-test';
import type { AnyIntentTestReplayResult } from '../core/intent-test-v2';
import type { PatternInput } from '../core/model';

export type PendingIntentPreview =
  | {
      filename: string;
      status: 'error';
      error: string;
    }
  | {
      filename: string;
      status: 'ready';
      result: IntentTestReplayResult;
      v2Result?: never;
    }
  | {
      filename: string;
      status: 'ready-v2';
      v2Result: Extract<AnyIntentTestReplayResult, { version: 2 }>['result'];
      result?: never;
    };

export interface ExpectedIncreaseTarget {
  rowIndex: number;
  rowId: string;
  raw: string;
  positions: number[];
  inputWidth: number;
  needsReconfirm: boolean;
  reconfirmReason?: 'width' | 'row';
}

export interface ExpectedIncreaseSlice {
  rowIds: string[];
  expectedIncreases: Record<number, ExpectedIncreaseTarget>;
  expectedIncreaseDraftRaw: Record<number, string>;
  expectedIncreaseErrors: Record<number, string>;
}

let nextRowSeq = 1;

export function makeRowIds(count: number): string[] {
  return Array.from({ length: count }, () => `r${nextRowSeq++}`);
}

export function createExpectedIncreaseSlice(rowCount: number): ExpectedIncreaseSlice {
  return {
    rowIds: makeRowIds(rowCount),
    expectedIncreases: {},
    expectedIncreaseDraftRaw: {},
    expectedIncreaseErrors: {},
  };
}

/**
 * Reconciles session-only expected increase targets after edits, row moves, or loads.
 * Preserves targets across same-row edits and flags reconfirmation on width or row-identity changes.
 */
export function reconcileExpectedIncreases(
  pattern: PatternInput,
  slice: ExpectedIncreaseSlice,
  rowIds: string[],
): ExpectedIncreaseSlice {
  const keys = Object.keys(slice.expectedIncreases);
  if (!keys.length) return { ...slice, rowIds };
  const report = checkPattern(pattern);
  const next: Record<number, ExpectedIncreaseTarget> = {};
  for (const rawKey of keys) {
    const idx = Number(rawKey);
    const target = slice.expectedIncreases[idx];
    if (!target) continue;
    const currentRowId = rowIds[idx];
    if (!currentRowId) continue;
    const currentWidth = report.rows[idx]?.trace.inputWidth;
    if (currentRowId !== target.rowId) {
      next[idx] = { ...target, needsReconfirm: true, reconfirmReason: 'row' };
    } else if (currentWidth !== undefined && currentWidth !== target.inputWidth) {
      next[idx] = { ...target, needsReconfirm: true, reconfirmReason: 'width' };
    } else {
      next[idx] = target;
    }
  }
  return { ...slice, rowIds, expectedIncreases: next };
}

export function applyExpectedIncreasesInput(
  pattern: PatternInput,
  slice: ExpectedIncreaseSlice,
  rowIndex: number,
  raw: string,
): ExpectedIncreaseSlice {
  const report = checkPattern(pattern);
  const row = report.rows[rowIndex];
  if (!row) {
    return {
      ...slice,
      expectedIncreaseDraftRaw: { ...slice.expectedIncreaseDraftRaw, [rowIndex]: raw },
      expectedIncreaseErrors: {
        ...slice.expectedIncreaseErrors,
        [rowIndex]: 'Trace this row before setting expected increase positions.',
      },
    };
  }
  const parsed = parseExpectedIncreases(raw, row.trace.inputWidth);
  if ('error' in parsed) {
    return {
      ...slice,
      expectedIncreaseDraftRaw: { ...slice.expectedIncreaseDraftRaw, [rowIndex]: raw },
      expectedIncreaseErrors: { ...slice.expectedIncreaseErrors, [rowIndex]: parsed.error },
    };
  }
  const rowId = slice.rowIds[rowIndex] ?? `r${nextRowSeq++}`;
  const nextDrafts = { ...slice.expectedIncreaseDraftRaw };
  const nextErrors = { ...slice.expectedIncreaseErrors };
  delete nextDrafts[rowIndex];
  delete nextErrors[rowIndex];
  return {
    ...slice,
    expectedIncreases: {
      ...slice.expectedIncreases,
      [rowIndex]: {
        rowIndex,
        rowId,
        raw: parsed.positions.join(', '),
        positions: parsed.positions,
        inputWidth: row.trace.inputWidth,
        needsReconfirm: false,
      },
    },
    expectedIncreaseDraftRaw: nextDrafts,
    expectedIncreaseErrors: nextErrors,
  };
}

export function clearExpectedIncreaseAt(
  slice: ExpectedIncreaseSlice,
  rowIndex: number,
): ExpectedIncreaseSlice {
  const next = { ...slice.expectedIncreases };
  const nextDrafts = { ...slice.expectedIncreaseDraftRaw };
  const nextErrors = { ...slice.expectedIncreaseErrors };
  delete next[rowIndex];
  delete nextDrafts[rowIndex];
  delete nextErrors[rowIndex];
  return {
    ...slice,
    expectedIncreases: next,
    expectedIncreaseDraftRaw: nextDrafts,
    expectedIncreaseErrors: nextErrors,
  };
}
