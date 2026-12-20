import type { CheckedRow, Direction, Stitch } from './model';

export interface OperationAuditRow {
  instruction: number;
  stitch: Stitch;
  token: string;
  charStart: number;
  charEnd: number;
  repeatIndex: number;
  repeatCount: number;
  direction: Direction;
  inputs: number[];
  outputs: number[];
  zone: 'left edge' | 'right edge' | 'both edges' | 'interior';
  markerDistance: number | null;
  reflectedPartner: number[] | null;
  partnerStatus: 'match' | 'missing' | 'outside' | 'consumes' | 'n/a';
}

export interface RowAudit {
  row: number;
  direction: Direction;
  normalizedText: string;
  operations: OperationAuditRow[];
}

const asc = (a: number, b: number): number => a - b;

export function formatNormalizedRow(row: CheckedRow): string {
  const ops = row.trace.operations;
  const parts: string[] = [];
  let i = 0;
  while (i < ops.length) {
    const stitch = ops[i].stitch;
    let count = 1;
    while (i + count < ops.length && ops[i + count].stitch === stitch) count++;
    parts.push(count === 1 ? stitch : `${count}${stitch}`);
    i += count;
  }
  return parts.join(' ');
}

function stitchZone(inputs: number[], inputWidth: number): OperationAuditRow['zone'] {
  const min = inputs[0];
  const max = inputs[inputs.length - 1];
  if (min === 1 && max === inputWidth) return 'both edges';
  if (min === 1) return 'left edge';
  if (max === inputWidth) return 'right edge';
  return 'interior';
}

export function buildRowAudit(row: CheckedRow): RowAudit {
  const { direction, inputWidth, inputGap, lostBy, operations } = row.trace;
  const shapingSet = new Set<string>();
  for (const op of operations) {
    if (op.stitch === 'sc') continue;
    shapingSet.add(`${op.stitch}:${[...op.inputs].sort(asc).join(',')}`);
  }

  const rows: OperationAuditRow[] = operations.map(op => {
    const inputs = [...op.inputs].sort(asc);
    const outputs = [...op.outputs].sort(asc);
    const zone = stitchZone(inputs, inputWidth);

    let markerDistance: number | null = null;
    let reflectedPartner: number[] | null = null;
    let partnerStatus: OperationAuditRow['partnerStatus'] = 'n/a';

    if (inputGap !== null) {
      if (lostBy && lostBy.instruction === op.instruction) {
        markerDistance = 0;
        partnerStatus = 'consumes';
      } else {
        markerDistance = Math.min(...inputs.map(p => (p <= inputGap ? inputGap + 1 - p : p - inputGap)));
        if (op.stitch !== 'sc') {
          reflectedPartner = inputs.map(p => 2 * inputGap + 1 - p).sort(asc);
          if (reflectedPartner.some(p => p < 1 || p > inputWidth)) {
            partnerStatus = 'outside';
          } else {
            partnerStatus = shapingSet.has(`${op.stitch}:${reflectedPartner.join(',')}`) ? 'match' : 'missing';
          }
        }
      }
    }

    return {
      instruction: op.instruction,
      stitch: op.stitch,
      token: op.source.token,
      charStart: op.source.start + 1,
      charEnd: op.source.end,
      repeatIndex: op.repeatIndex,
      repeatCount: op.repeatCount,
      direction,
      inputs,
      outputs,
      zone,
      markerDistance,
      reflectedPartner,
      partnerStatus,
    };
  });

  return {
    row: row.number,
    direction,
    normalizedText: formatNormalizedRow(row),
    operations: rows,
  };
}
