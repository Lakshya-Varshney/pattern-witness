import { checkPattern } from './check';
import { emptyRow, type CheckedRow, type Direction, type PatternInput, type RowInput } from './model';
import { formatTwoIncRow } from './rule-lab';

export const MAX_ALTERNATIVE_WIDTH = 24;
export const MAX_ALTERNATIVE_PAIRS = (MAX_ALTERNATIVE_WIDTH * (MAX_ALTERNATIVE_WIDTH - 1)) / 2;

export interface ChangedPositions {
  removed: number[];
  added: number[];
}

export interface PlacementAlternative {
  positions: [number, number];
  text: string;
  outputWidth: number;
  changedPositions: ChangedPositions;
  checkedRow: CheckedRow;
  pattern: PatternInput;
}

export type PlacementAlternativesResult =
  | {
      status: 'unsupported';
      reason: string;
      scope: string;
    }
  | {
      status: 'ready';
      row: number;
      inputWidth: number;
      outputWidth: number;
      direction: Direction;
      inputGap: number | null;
      originalPositions: [number, number];
      totalPairs: number;
      evaluatedPairs: number;
      scope: string;
      alternatives: PlacementAlternative[];
    };

const DEFAULT_SCOPE = `Active traced row, widths 2–${MAX_ALTERNATIVE_WIDTH}, exactly two ordinary inc with sc elsewhere, mirror and/or exact-edge widening (up to ${MAX_ALTERNATIVE_PAIRS} pairs).`;

function buildScope(rowInput: RowInput, checkedRow: CheckedRow): string {
  const { trace } = checkedRow;
  const rules: string[] = [];
  if (rowInput.mirror) {
    rules.push(trace.inputGap !== null ? `mirror (gap ${trace.inputGap})` : 'mirror');
  }
  if (rowInput.edge) rules.push('exact-edge widening');
  const ruleText = rules.length ? rules.join(' + ') : 'no supported placement rule enabled';
  const totalPairs = (trace.inputWidth * (trace.inputWidth - 1)) / 2;
  return `Row ${checkedRow.number}: ${trace.inputWidth} input sts (${trace.direction.toUpperCase()}), ${ruleText}, ${totalPairs} total pairs (max ${MAX_ALTERNATIVE_PAIRS}).`;
}

export function findPassingAlternatives(
  rowInput: RowInput | undefined,
  checkedRow: CheckedRow | undefined,
): PlacementAlternativesResult {
  if (!rowInput || !checkedRow) {
    return {
      status: 'unsupported',
      reason: 'Trace this row first before searching for alternative placements.',
      scope: DEFAULT_SCOPE,
    };
  }

  const { trace, checks } = checkedRow;
  const scope = buildScope(rowInput, checkedRow);

  if (trace.inputWidth < 2) {
    return {
      status: 'unsupported',
      reason: 'Alternative placement search requires at least 2 input stitches.',
      scope,
    };
  }
  if (trace.inputWidth > MAX_ALTERNATIVE_WIDTH) {
    return {
      status: 'unsupported',
      reason: `Alternative placement search supports widths 2–${MAX_ALTERNATIVE_WIDTH} (this row has ${trace.inputWidth} input stitches).`,
      scope,
    };
  }

  const unsupportedOp = trace.operations.find(op => op.stitch !== 'sc' && op.stitch !== 'inc');
  if (unsupportedOp) {
    return {
      status: 'unsupported',
      reason: `Alternative placement search supports sc and ordinary inc only (row contains ${unsupportedOp.stitch}).`,
      scope,
    };
  }

  const incOps = trace.operations.filter(op => op.stitch === 'inc');
  if (incOps.length !== 2) {
    return {
      status: 'unsupported',
      reason: `Alternative placement search requires exactly two ordinary inc operations (found ${incOps.length}).`,
      scope,
    };
  }

  if (rowInput.edgeDec || (rowInput.singleEdge ?? 'none') !== 'none') {
    return {
      status: 'unsupported',
      reason: 'Alternative placement search supports mirror shaping and/or exact-edge widening only (not narrowing or single-edge rules).',
      scope,
    };
  }

  if (!rowInput.mirror && !rowInput.edge) {
    return {
      status: 'unsupported',
      reason: 'Enable mirror shaping and/or exact-edge widening on this row to search for passing alternatives.',
      scope,
    };
  }

  if (rowInput.mirror && trace.inputGap === null) {
    return {
      status: 'unsupported',
      reason: 'Mirror shaping requires an active primary marker gap on this row.',
      scope,
    };
  }

  if (checks.count.verdict === 'fail') {
    return {
      status: 'unsupported',
      reason: 'Current row fails its declared output stitch count. Fix or clear the count before searching.',
      scope,
    };
  }

  if ((rowInput.mirror && checks.mirror.verdict !== 'pass') || (rowInput.edge && checks.edge.verdict !== 'pass')) {
    return {
      status: 'unsupported',
      reason: 'Current row must pass all enabled placement rules before searching for other passing placements.',
      scope,
    };
  }

  const sortedOrig = incOps.map(op => op.inputs[0]).sort((a, b) => a - b);
  const originalPositions: [number, number] = [sortedOrig[0], sortedOrig[1]];
  const [origA, origB] = originalPositions;
  const origSet = new Set<number>(originalPositions);

  const width = trace.inputWidth;
  const totalPairs = (width * (width - 1)) / 2;
  const marker = trace.inputGap !== null ? String(trace.inputGap) : '';
  const alternatives: PlacementAlternative[] = [];
  let evaluatedPairs = 0;

  for (let a = 1; a < width; a++) {
    for (let b = a + 1; b <= width; b++) {
      if (a === origA && b === origB) continue;
      evaluatedPairs++;

      const text = formatTwoIncRow(width, a, b, trace.direction);
      const pattern: PatternInput = {
        width: String(width),
        marker,
        direction: trace.direction,
        confirmTurning: true,
        rows: [{
          ...emptyRow(),
          text,
          expected: rowInput.expected,
          mirror: rowInput.mirror,
          edge: rowInput.edge,
          setup: 'uncounted',
        }],
      };
      const candidateReport = checkPattern(pattern);
      const candidateRow = candidateReport.rows[0];
      if (candidateReport.stopped || !candidateRow) continue;
      if (candidateRow.trace.outputWidth !== trace.outputWidth) continue;
      if (candidateRow.checks.count.verdict === 'fail') continue;
      if (rowInput.mirror && candidateRow.checks.mirror.verdict !== 'pass') continue;
      if (rowInput.edge && candidateRow.checks.edge.verdict !== 'pass') continue;

      const candSet = new Set<number>([a, b]);
      const removed = originalPositions.filter(pos => !candSet.has(pos));
      const added = [a, b].filter(pos => !origSet.has(pos));

      alternatives.push({
        positions: [a, b],
        text,
        outputWidth: candidateRow.trace.outputWidth,
        changedPositions: { removed, added },
        checkedRow: candidateRow,
        pattern,
      });
    }
  }

  return {
    status: 'ready',
    row: checkedRow.number,
    inputWidth: width,
    outputWidth: trace.outputWidth,
    direction: trace.direction,
    inputGap: trace.inputGap,
    originalPositions,
    totalPairs,
    evaluatedPairs,
    scope,
    alternatives,
  };
}
