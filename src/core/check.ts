import {
  MAX_ROWS, MAX_STITCHES, rowDirection, type Check, type CheckedRow, type Finding,
  type PatternInput, type Report, type RowTrace, type TracedOperation,
} from './model';
import { boundedInteger, parseRow } from './parse';
import { traceRow } from './trace';

function inputError(rows: CheckedRow[], row: number, code: string, message: string): Report {
  return { rows, stopped: { row, rule: 'input', kind: 'fail', code, message } };
}

export function checkPattern(pattern: PatternInput): Report {
  const rows: CheckedRow[] = [];
  if (!pattern.confirmTurning) return inputError(rows, 0, 'turning', 'Confirm that turning chains are uncounted before tracing rows.');
  if (pattern.direction !== 'ltr' && pattern.direction !== 'rtl') {
    return inputError(rows, 0, 'direction', 'Choose a first working direction.');
  }
  const width = boundedInteger(pattern.width, MAX_STITCHES);
  if (width === null) return inputError(rows, 0, 'width', `Foundation width must be a whole number from 1 to ${MAX_STITCHES}.`);
  let gap = boundedInteger(pattern.marker, width - 1);
  if (pattern.marker.trim() && gap === null) {
    return inputError(rows, 0, 'marker', 'The foundation marker must sit between two input stitches.');
  }
  if (!pattern.rows.length) return inputError(rows, 1, 'missing-rows', 'Add at least one row.');
  if (pattern.rows.length > MAX_ROWS) return inputError(rows, MAX_ROWS + 1, 'row-limit', `Enter at most ${MAX_ROWS} rows.`);

  let inputWidth = width;
  let lostAt: number | undefined;
  for (const [index, input] of pattern.rows.entries()) {
    const number = index + 1;
    if (input.setup !== 'none' && input.setup !== 'uncounted') {
      return inputError(rows, number, 'row-turning', 'An explicitly uncounted turning chain is supported. Counted or unknown turning chains stop the trace.');
    }
    const expected = boundedInteger(input.expected, MAX_STITCHES);
    if (input.expected.trim() && expected === null) {
      return inputError(rows, number, 'expected', `Expected output must be a whole number from 1 to ${MAX_STITCHES}.`);
    }
    if (input.replacement.trim()) {
      gap = boundedInteger(input.replacement, inputWidth - 1);
      if (gap === null) return inputError(rows, number, 'replacement', 'Place the replacement marker between two input stitches.');
      lostAt = undefined;
    }
    const parsed = parseRow(input.text, number);
    if ('error' in parsed) return { rows, stopped: parsed.error };
    const result = traceRow(parsed.operations, number, rowDirection(pattern.direction, index), inputWidth, gap);
    if ('error' in result) return { rows, stopped: result.error };
    const { trace } = result;
    if (trace.lostBy) lostAt = number;

    const findings: Finding[] = [];
    const add = (rule: Finding['rule'], kind: Finding['kind'], code: string, message: string, operation?: TracedOperation) => {
      findings.push({ row: number, rule, kind, code, message, operation, source: operation?.source, positions: operation?.inputs });
    };
    if (trace.lostBy) {
      add('marker', 'loss', 'marker-loss', `Decrease over physical stitches ${ascending(trace.lostBy.inputs).join(' and ')} consumes the marker after stitch ${gap}.`, trace.lostBy);
    }
    const count = checkCount(trace.outputWidth, expected);
    if (count.verdict === 'fail') add('count', 'fail', 'count-mismatch', count.message);

    let mirror: Check = { verdict: 'unchecked', message: 'Mirror shaping was left unchecked.' };
    if (input.mirror) {
      const checked = checkMirror(trace, lostAt);
      mirror = { verdict: checked.verdict, message: checked.message };
      if (checked.verdict === 'unavailable') add('mirror', 'unavailable', 'mirror-unavailable', checked.message, trace.lostBy);
      if (checked.verdict === 'fail') {
        for (const { operation, message } of checked.mismatches) add('mirror', 'fail', 'mirror-mismatch', message, operation);
      }
    }

    let edge: Check = { verdict: 'unchecked', message: 'Exact-edge widening was left unchecked.' };
    if (input.edge) {
      const mismatches = trace.operations.filter(operation => {
        const position = operation.inputs[0];
        const desired = position === 1 || position === inputWidth ? 'inc' : 'sc';
        return operation.stitch !== desired;
      });
      if (inputWidth < 2) {
        edge = { verdict: 'fail', message: 'Exact-edge widening requires two distinct input stitches.' };
        add('edge', 'fail', 'distinct-edges', edge.message, trace.operations[0]);
      } else if (mismatches.length) {
        edge = { verdict: 'fail', message: 'Use an increase at each edge and single crochet everywhere between.' };
        for (const operation of mismatches) {
          const positions = ascending(operation.inputs).join('–');
          const issue = operation.stitch === 'dec' ? 'A decrease is outside the exact-edge rule.'
            : operation.stitch === 'inc' ? 'This interior stitch must be single crochet.' : 'This edge needs an increase.';
          add('edge', 'fail', 'edge-mismatch', `Physical stitch ${positions}. ${issue}`, operation);
        }
      } else {
        edge = { verdict: 'pass', message: 'Both endpoints increase and every interior stitch is single crochet.' };
      }
    }
    rows.push({ number, trace, checks: { count, mirror, edge }, findings });
    gap = trace.outputGap;
    inputWidth = trace.outputWidth;
  }
  return { rows };
}

function checkCount(actual: number, expected: number | null): Check {
  if (expected === null) return { verdict: 'unchecked', message: `${actual} output stitches; no expected count was set.` };
  if (actual === expected) return { verdict: 'pass', message: `${actual} output stitches match the declared count.` };
  return { verdict: 'fail', message: `Expected ${expected} output stitches, traced ${actual}.` };
}

function ascending(positions: number[]): number[] {
  return [...positions].sort((a, b) => a - b);
}

type MirrorCheck = Exclude<VerdictWithoutMismatch, { verdict: 'fail' }>
  | { verdict: 'fail'; message: string; mismatches: { operation: TracedOperation; message: string }[] };
type VerdictWithoutMismatch = { [V in Check['verdict']]: { verdict: V; message: string } }[Check['verdict']];

function checkMirror(trace: RowTrace, lostAt?: number): MirrorCheck {
  const gap = trace.inputGap;
  if (gap === null || trace.lostBy) {
    return { verdict: 'unavailable', message: lostAt === undefined
      ? 'Set an input marker to check mirror shaping.'
      : `The marker was consumed in row ${lostAt}. Set a replacement marker to resume mirror checking.` };
  }
  const shaping = trace.operations.filter(operation => operation.stitch !== 'sc');
  const key = (stitch: string, positions: number[]) => `${stitch}:${ascending(positions).join(',')}`;
  const present = new Set(shaping.map(operation => key(operation.stitch, operation.inputs)));
  const mismatches = [];
  for (const operation of shaping) {
    const reflected = ascending(operation.inputs.map(position => 2 * gap + 1 - position));
    if (present.has(key(operation.stitch, reflected))) continue;
    const actual = ascending(operation.inputs);
    const distance = Math.min(...actual.map(position => position <= gap ? gap + 1 - position : position - gap));
    const location = `Physical ${actual.length === 1 ? 'stitch' : 'stitches'} ${actual.join('–')}, ${distance} from the marker.`;
    const opposite = reflected.some(position => position < 1 || position > trace.inputWidth)
      ? 'The reflected position is outside the row.'
      : `Add a matching ${operation.stitch === 'inc' ? 'increase' : 'decrease'} at ${reflected.join('–')}.`;
    mismatches.push({ operation, message: `${location} ${opposite}` });
  }
  if (mismatches.length) return { verdict: 'fail', message: 'Some shaping operations lack a reflected counterpart.', mismatches };
  const hasIncrease = shaping.some(operation => operation.stitch === 'inc');
  const hasDecrease = shaping.some(operation => operation.stitch === 'dec');
  if (hasIncrease && hasDecrease) return { verdict: 'pass', message: 'Increases and decreases mirror around the marker.' };
  if (hasIncrease) return { verdict: 'pass', message: 'Increases mirror around the marker.' };
  if (hasDecrease) return { verdict: 'pass', message: 'Decreases mirror around the marker.' };
  return { verdict: 'pass', message: 'There are no shaping operations to mirror.' };
}
