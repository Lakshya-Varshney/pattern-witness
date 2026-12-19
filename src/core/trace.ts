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
  const leftCounts = new Map<number, number>();
  const lostGapSet = new Set<number>();
  const lostGaps: LostGap[] = [];
  for (const g of inputGaps) leftCounts.set(g, 0);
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

    for (const g of inputGaps) {
      const fromLeft = inputs.filter(position => position <= g).length;
      if (fromLeft === inputs.length) {
        leftCounts.set(g, (leftCounts.get(g) ?? 0) + give);
      } else if (fromLeft > 0) {
        lostGapSet.add(g);
        lostGaps.push({ gap: g, operation: step });
      }
    }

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

  const outputGaps = inputGaps
    .filter(g => !lostGapSet.has(g))
    .map(g => leftCounts.get(g) ?? 0)
    .sort((a, b) => a - b);

  // Keep primary mirror marker inactive after prior primary loss even if secondary markers survive.
  const primaryInput = hasPrimaryMarker && inputGaps.length ? inputGaps[0] : null;
  const primaryLost = primaryInput !== null ? lostGaps.find(l => l.gap === primaryInput)?.operation : undefined;
  const primaryOutput = primaryInput === null || primaryLost ? null : (leftCounts.get(primaryInput) ?? 0);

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
