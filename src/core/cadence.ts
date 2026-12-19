import type { CheckedRow } from './model';

export interface PlainRun {
  fromRow: number;
  toRow: number;
  length: number;
}

export interface RowSpacing {
  row: number;
  intervals: number[];
  uniformInterior: boolean;
}

export interface StackedShaping {
  row: number;
  position: number;
  stitch: 'inc' | 'inc3' | 'dec';
  previousRow: number;
  previousStitch: 'inc' | 'inc3';
}

export interface PatternCadence {
  widths: number[];
  minWidth: number;
  maxWidth: number;
  netDelta: number;
  shapingRows: number;
  plainRows: number;
  plainRuns: PlainRun[];
  spacings: RowSpacing[];
  stacked: StackedShaping[];
}

export function analyzeCadence(rows: CheckedRow[]): PatternCadence | null {
  if (!rows.length) return null;
  const widths = [rows[0].trace.inputWidth, ...rows.map(r => r.trace.outputWidth)];
  const minWidth = Math.min(...widths);
  const maxWidth = Math.max(...widths);
  const netDelta = widths[widths.length - 1] - widths[0];

  let shapingRows = 0;
  let plainRows = 0;
  const plainRuns: PlainRun[] = [];
  let runStart = -1;
  const spacings: RowSpacing[] = [];
  const stacked: StackedShaping[] = [];
  let prevIncOutputs = new Map<number, 'inc' | 'inc3'>();

  for (const row of rows) {
    const opsPhysical = [...row.trace.operations].sort((a, b) => Math.min(...a.inputs) - Math.min(...b.inputs));
    const shaping = opsPhysical.filter(op => op.stitch !== 'sc');

    if (shaping.length === 0) {
      plainRows++;
      if (runStart === -1) runStart = row.number;
    } else {
      shapingRows++;
      if (runStart !== -1) {
        plainRuns.push({ fromRow: runStart, toRow: row.number - 1, length: row.number - runStart });
        runStart = -1;
      }

      // Compute sc stitch counts before, between, and after shaping ops in physical order.
      const intervals: number[] = [];
      let scRun = 0;
      for (const op of opsPhysical) {
        if (op.stitch === 'sc') scRun++;
        else {
          intervals.push(scRun);
          scRun = 0;
        }
      }
      intervals.push(scRun);
      const interior = intervals.slice(1, -1);
      const uniformInterior = interior.length >= 2 && interior.every(gap => gap === interior[0]);
      if (shaping.length >= 2) spacings.push({ row: row.number, intervals, uniformInterior });

      for (const op of shaping) {
        for (const inp of [...op.inputs].sort((a, b) => a - b)) {
          const prevStitch = prevIncOutputs.get(inp);
          if (prevStitch && op.stitch !== 'sc') {
            stacked.push({
              row: row.number,
              position: inp,
              stitch: op.stitch,
              previousRow: row.number - 1,
              previousStitch: prevStitch,
            });
          }
        }
      }
    }

    const nextIncOutputs = new Map<number, 'inc' | 'inc3'>();
    for (const op of opsPhysical) {
      if (op.stitch === 'inc' || op.stitch === 'inc3') {
        for (const out of op.outputs) nextIncOutputs.set(out, op.stitch);
      }
    }
    prevIncOutputs = nextIncOutputs;
  }

  if (runStart !== -1) {
    const lastRow = rows[rows.length - 1].number;
    plainRuns.push({ fromRow: runStart, toRow: lastRow, length: lastRow - runStart + 1 });
  }

  return { widths, minWidth, maxWidth, netDelta, shapingRows, plainRows, plainRuns, spacings, stacked };
}
