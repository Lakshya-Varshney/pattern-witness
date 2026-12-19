import type { Direction, Finding, Operation, RowTrace, TracedOperation } from './model';
import { consumption, production } from './parse';

type TraceResult = { trace: RowTrace } | { error: Finding };

export function traceRow(
  operations: Operation[], row: number, direction: Direction, inputWidth: number, inputGap: number | null,
): TraceResult {
  let consumed = 0;
  let produced = 0;
  let leftOutputs = 0;
  let lostBy: TracedOperation | undefined;
  const traced: TracedOperation[] = [];

  for (const operation of operations) {
    const take = consumption[operation.stitch];
    const give = production[operation.stitch];
    if (consumed + take > inputWidth) {
      return { error: {
        row, rule: 'input', kind: 'fail', code: 'over-consumed', source: operation.source,
        message: `Instruction ${operation.instruction} needs ${take} input ${take === 1 ? 'stitch' : 'stitches'}, with ${inputWidth - consumed} remaining.`,
      } };
    }

    const inputs = Array.from({ length: take }, (_, offset) => (
      direction === 'ltr' ? consumed + offset + 1 : inputWidth - consumed - offset
    ));
    const outputs = Array.from({ length: give }, (_, offset) => produced + offset + 1);
    const step = { ...operation, inputs, outputs };
    traced.push(step);
    if (inputGap !== null) {
      const fromLeft = inputs.filter(position => position <= inputGap).length;
      if (fromLeft === inputs.length) leftOutputs += give;
      else if (fromLeft > 0) lostBy = step;
    }
    consumed += take;
    produced += give;
  }

  if (consumed < inputWidth) {
    return { error: {
      row, rule: 'input', kind: 'fail', code: 'under-consumed',
      positions: Array.from({ length: inputWidth - consumed }, (_, offset) => (
        direction === 'ltr' ? consumed + offset + 1 : inputWidth - consumed - offset
      )),
      message: `The row consumes ${consumed} of ${inputWidth} input stitches. Add instructions for the remaining ${inputWidth - consumed}.`,
    } };
  }

  if (direction === 'rtl') {
    for (const step of traced) step.outputs = step.outputs.map(position => produced + 1 - position);
  }
  return { trace: {
    direction, inputWidth, outputWidth: produced, inputGap,
    outputGap: inputGap === null || lostBy ? null : leftOutputs, lostBy, operations: traced,
  } };
}
