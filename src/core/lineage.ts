import type { CheckedRow, Direction, TracedOperation } from './model';

export interface LineageConsumer {
  row: number;
  input: number;
  instruction: number;
  token: string;
}

export interface LineageStep {
  operation: TracedOperation;
  inputs: number[];
  outputs: number[];
  tracedOutputs: number[];
  relation: 'single' | 'split' | 'shared';
  consumers: LineageConsumer[];
}

export interface LineageRow {
  row: number;
  direction: Direction;
  steps: LineageStep[];
}

export interface StitchLineage {
  startRow: number;
  outputPosition: number;
  rows: LineageRow[];
  foundationPositions: number[];
}

const asc = (a: number, b: number): number => a - b;

export function isValidLineageTarget(
  rows: CheckedRow[],
  target: { row: number; output: number } | null,
): boolean {
  if (!target || !Number.isInteger(target.row) || !Number.isInteger(target.output)) return false;
  if (target.row < 1 || target.row > rows.length) return false;
  return target.output >= 1 && target.output <= rows[target.row - 1].trace.outputWidth;
}

export function traceStitchBack(
  rows: CheckedRow[],
  startRow: number,
  outputPosition: number,
): StitchLineage | null {
  if (!isValidLineageTarget(rows, { row: startRow, output: outputPosition })) return null;

  let activeOutputs = new Set<number>([outputPosition]);
  let consumersByOutput = new Map<number, LineageConsumer[]>();
  const lineageRows: LineageRow[] = [];

  for (let rowIndex = startRow - 1; rowIndex >= 0; rowIndex--) {
    const row = rows[rowIndex];
    const steps: LineageStep[] = [];
    const nextOutputs = new Set<number>();
    const nextConsumers = new Map<number, LineageConsumer[]>();

    for (const operation of row.trace.operations) {
      const tracedOutputs = operation.outputs.filter(pos => activeOutputs.has(pos)).sort(asc);
      if (!tracedOutputs.length) continue;

      const inputs = [...operation.inputs].sort(asc);
      const outputs = [...operation.outputs].sort(asc);
      const consumers: LineageConsumer[] = [];
      for (const out of tracedOutputs) {
        const linked = consumersByOutput.get(out);
        if (linked) consumers.push(...linked);
      }

      const relation: LineageStep['relation'] = operation.stitch === 'dec'
        ? 'split'
        : tracedOutputs.length > 1
          ? 'shared'
          : 'single';

      steps.push({ operation, inputs, outputs, tracedOutputs, relation, consumers });

      for (const inp of inputs) {
        nextOutputs.add(inp);
        const list = nextConsumers.get(inp) ?? [];
        list.push({
          row: row.number,
          input: inp,
          instruction: operation.instruction,
          token: operation.source.token,
        });
        nextConsumers.set(inp, list);
      }
    }

    steps.sort((a, b) => a.inputs[0] - b.inputs[0]);
    lineageRows.push({ row: row.number, direction: row.trace.direction, steps });
    activeOutputs = nextOutputs;
    consumersByOutput = nextConsumers;
  }

  return {
    startRow,
    outputPosition,
    rows: lineageRows,
    foundationPositions: [...activeOutputs].sort(asc),
  };
}
