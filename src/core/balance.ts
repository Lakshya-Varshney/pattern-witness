import type { CheckedRow, Direction, Stitch } from './model';

export interface RowBalance {
  row: number;
  direction: Direction;
  inputWidth: number;
  outputWidth: number;
  delta: number;
  counts: Record<Stitch, number>;
  primaryGapIn: number | null;
  primaryGapOut: number | null;
  markerLost: boolean;
  leftIn: number | null;
  rightIn: number | null;
  leftOut: number | null;
  rightOut: number | null;
}

export function summarizeRowBalances(rows: CheckedRow[]): RowBalance[] {
  return rows.map(row => {
    const counts: Record<Stitch, number> = { sc: 0, inc: 0, inc3: 0, dec: 0 };
    for (const op of row.trace.operations) counts[op.stitch]++;
    const gapIn = row.trace.inputGap;
    const gapOut = row.trace.outputGap;
    const markerLost = Boolean(row.trace.lostBy);
    return {
      row: row.number,
      direction: row.trace.direction,
      inputWidth: row.trace.inputWidth,
      outputWidth: row.trace.outputWidth,
      delta: row.trace.outputWidth - row.trace.inputWidth,
      counts,
      primaryGapIn: gapIn,
      primaryGapOut: gapOut,
      markerLost,
      leftIn: gapIn === null ? null : gapIn,
      rightIn: gapIn === null ? null : row.trace.inputWidth - gapIn,
      leftOut: markerLost || gapOut === null ? null : gapOut,
      rightOut: markerLost || gapOut === null ? null : row.trace.outputWidth - gapOut,
    };
  });
}
