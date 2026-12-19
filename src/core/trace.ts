import type { Direction, Finding, LostGap, Operation, RowTrace, TracedOperation } from './model';
import { consumption, production } from './parse';

type TraceResult = { trace: RowTrace } | { error: Finding };

export function traceRow(
  operations: Operation[],
  row: number,
  direction: Direction,
  inputWidth: number,
  inputGapsOrSingle: number | number[] | null,
  hasPrimaryMarker = true,
): TraceResult {
  const inputGaps = inputGapsOrSingle === null
    ? []
    : Array.isArray(inputGapsOrSingle)
      ? [...inputGapsOrSingle].sort((a, b) => a - b)
      : [inputGapsOrSingle];

  let consumed = 0;
  let produced = 0;
  const traced: TracedOperation[] = [];

  for (const operation of operations) {
    const take = consumption[operation.stitch];
    const give = production[operation.stitch];
    if (consumed + take > inputWidth) {
      return {
        error: {
          row,
          rule: 'input',
          kind: 'fail',
          code: 'over-consumed',
          source: operation.source,
          message: `Instruction ${operation.instruction} needs ${take} input ${take === 1 ? 'stitch' : 'stitches'}, with ${inputWidth - consumed} remaining.`,
        },
      };
    }

    const inputs = Array.from({ length: take }, (_, offset) => (
      direction === 'ltr' ? consumed + offset + 1 : inputWidth - consumed - offset
    ));
    const outputs = Array.from({ length: give }, (_, offset) => produced + offset + 1);
    const step = { ...operation, inputs, outputs };
    traced.push(step);

    consumed += take;
    produced += give;
  }

  if (consumed < inputWidth) {
    return {
      error: {
        row,
        rule: 'input',
        kind: 'fail',
        code: 'under-consumed',
        positions: Array.from({ length: inputWidth - consumed }, (_, offset) => (
          direction === 'ltr' ? consumed + offset + 1 : inputWidth - consumed - offset
        )),
        message: `The row consumes ${consumed} of ${inputWidth} input stitches. Add instructions for the remaining ${inputWidth - consumed}.`,
      },
    };
  }

  if (direction === 'rtl') {
    for (const step of traced) step.outputs = step.outputs.map(position => produced + 1 - position);
  }

  const outputBoundary = new Map<number, number>();
  const crossedBoundary = new Map<number, TracedOperation>();
  if (inputGaps.length) {
    // A surviving gap is the right boundary of the operation immediately to its left.
    for (const step of traced) {
      outputBoundary.set(Math.max(...step.inputs), Math.max(...step.outputs));
      if (step.stitch === 'dec') crossedBoundary.set(Math.min(...step.inputs), step);
    }
  }
  const outputGaps: number[] = [];
  const lostGaps: LostGap[] = [];
  for (const gap of inputGaps) {
    const crossedBy = crossedBoundary.get(gap);
    if (crossedBy) lostGaps.push({ gap, operation: crossedBy });
    else outputGaps.push(outputBoundary.get(gap)!);
  }
  if (direction === 'rtl') lostGaps.reverse();

  // Keep primary mirror marker inactive after prior primary loss even if secondary markers survive.
  const primaryInput = hasPrimaryMarker && inputGaps.length ? inputGaps[0] : null;
  const primaryLost = primaryInput === null ? undefined : crossedBoundary.get(primaryInput);
  const primaryOutput = primaryInput === null || primaryLost ? null : outputBoundary.get(primaryInput)!;

  return {
    trace: {
      direction,
      inputWidth,
      outputWidth: produced,
      inputGap: primaryInput,
      outputGap: primaryOutput,
      inputGaps,
      outputGaps,
      lostBy: primaryLost,
      lostGaps,
      operations: traced,
    },
  };
}
