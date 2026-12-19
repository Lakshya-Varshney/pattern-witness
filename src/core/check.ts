import {
  MAX_ROWS, MAX_STITCHES, rowDirection, type Check, type CheckedRow, type Finding,
  type PatternInput, type Report, type RowTrace, type SingleEdge, type TracedOperation,
} from './model';
import { boundedInteger, parseMarkers, parseRow } from './parse';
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
  const parsedMarkers = parseMarkers(pattern.marker, width);
  if (parsedMarkers === null) {
    return inputError(rows, 0, 'marker', 'Foundation marker(s) must be unique integers between two input stitches (e.g. 4 or 2, 6).');
  }
  if (!pattern.rows.length) return inputError(rows, 1, 'missing-rows', 'Add at least one row.');
  if (pattern.rows.length > MAX_ROWS) return inputError(rows, MAX_ROWS + 1, 'row-limit', `Enter at most ${MAX_ROWS} rows.`);

  let inputWidth = width;
  let gaps = parsedMarkers;
  let markerOrigins = gaps.map(gap => ({ row: 0, gap }));
  let primaryActive = parsedMarkers.length > 0;
  let lostAt: number | undefined;
  for (const [index, input] of pattern.rows.entries()) {
    const number = index + 1;
    if (input.setup !== 'none' && input.setup !== 'uncounted') {
      return inputError(rows, number, 'row-turning', 'An explicitly uncounted turning chain is supported. Counted or unknown turning chains stop the trace.');
    }
    const singleEdge: SingleEdge = input.singleEdge ?? 'none';
    if (singleEdge !== 'none' && singleEdge !== 'left' && singleEdge !== 'right') {
      return inputError(rows, number, 'single-edge', 'Single-edge shaping must be none, left, or right.');
    }
    const expected = boundedInteger(input.expected, MAX_STITCHES);
    if (input.expected.trim() && expected === null) {
      return inputError(rows, number, 'expected', `Expected output must be a whole number from 1 to ${MAX_STITCHES}.`);
    }
    if (input.replacement.trim()) {
      const replacementGaps = parseMarkers(input.replacement, inputWidth);
      if (replacementGaps === null || replacementGaps.length === 0) {
        return inputError(rows, number, 'replacement', 'Place replacement marker(s) between two input stitches (e.g. 4 or 2, 6).');
      }
      gaps = replacementGaps;
      markerOrigins = gaps.map(gap => ({ row: number, gap }));
      primaryActive = true;
      lostAt = undefined;
    }
    const parsed = parseRow(input.text, number);
    if ('error' in parsed) return { rows, stopped: parsed.error };
    const result = traceRow(parsed.operations, number, rowDirection(pattern.direction, index), inputWidth, gaps, primaryActive);
    if ('error' in result) return { rows, stopped: result.error };
    const { trace } = result;
    if (trace.lostBy) {
      lostAt = number;
      primaryActive = false;
    }

    const findings: Finding[] = [];
    const add = (rule: Finding['rule'], kind: Finding['kind'], code: string, message: string, operation?: TracedOperation) => {
      findings.push({ row: number, rule, kind, code, message, operation, source: operation?.source, positions: operation?.inputs });
    };
    for (const loss of trace.lostGaps) {
      const markerOrigin = markerOrigins[gaps.indexOf(loss.gap)];
      const origin = markerOrigin.row ? `row ${markerOrigin.row} input` : 'the foundation';
      const label = gaps.length > 1 || markerOrigin.gap !== loss.gap
        ? ` (placed after stitch ${markerOrigin.gap} on ${origin})` : '';
      const message = `Decrease over physical stitches ${ascending(loss.operation.inputs).join(' and ')} consumes the marker after stitch ${loss.gap}${label}.`;
      findings.push({
        row: number, rule: 'marker', kind: 'loss', code: 'marker-loss', message, markerOrigin,
        operation: loss.operation, source: loss.operation.source, positions: loss.operation.inputs,
      });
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
            : operation.stitch === 'inc3' ? 'Exact-edge widening expects inc (2 sc), not inc3 (3 sc).'
              : operation.stitch === 'inc' ? 'This interior stitch must be single crochet.' : 'This edge needs an increase.';
          add('edge', 'fail', 'edge-mismatch', `Physical stitch ${positions}. ${issue}`, operation);
        }
      } else {
        edge = { verdict: 'pass', message: 'Both endpoints increase and every interior stitch is single crochet.' };
      }
    }

    let edgeDec: Check = { verdict: 'unchecked', message: 'Exact-edge narrowing was left unchecked.' };
    if (input.edgeDec) {
      const checked = checkEdgeDec(trace);
      edgeDec = { verdict: checked.verdict, message: checked.message };
      if (checked.verdict === 'fail') {
        for (const { operation, code, message } of checked.mismatches) add('edgeDec', 'fail', code, message, operation);
      }
    }

    let singleEdgeCheck: Check = { verdict: 'unchecked', message: 'Single-edge shaping was left unchecked.' };
    if (singleEdge !== 'none') {
      const checked = checkSingleEdge(trace, singleEdge);
      singleEdgeCheck = { verdict: checked.verdict, message: checked.message };
      if (checked.verdict === 'fail') {
        for (const { operation, message } of checked.mismatches) add('singleEdge', 'fail', 'single-edge-mismatch', message, operation);
      }
    }

    rows.push({
      number,
      trace,
      checks: { count, mirror, edge, edgeDec, singleEdge: singleEdgeCheck },
      findings,
    });
    // Surviving markers stay in the same left-to-right order as their output gaps.
    if (trace.lostGaps.length) {
      const lost = new Set(trace.lostGaps.map(loss => loss.gap));
      markerOrigins = markerOrigins.filter((_, i) => !lost.has(gaps[i]));
    }
    gaps = trace.outputGaps;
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

function checkEdgeDec(trace: RowTrace): {
  verdict: Check['verdict'];
  message: string;
  mismatches: { operation: TracedOperation; code: string; message: string }[];
} {
  const { inputWidth, operations } = trace;
  if (inputWidth < 4) {
    return {
      verdict: 'fail',
      message: 'Exact-edge narrowing requires at least 4 input stitches for two distinct edge decreases.',
      mismatches: [{
        operation: operations[0],
        code: 'distinct-edge-decreases',
        message: 'Exact-edge narrowing requires at least 4 input stitches for two distinct edge decreases.',
      }],
    };
  }
  const mismatches = [];
  for (const op of operations) {
    const sorted = ascending(op.inputs);
    const isLeftEdgeDec = op.stitch === 'dec' && sorted[0] === 1 && sorted[1] === 2;
    const isRightEdgeDec = op.stitch === 'dec' && sorted[0] === inputWidth - 1 && sorted[1] === inputWidth;
    const isInteriorSc = op.stitch === 'sc' && sorted[0] >= 3 && sorted[0] <= inputWidth - 2;
    if (isLeftEdgeDec || isRightEdgeDec || isInteriorSc) continue;
    const pos = sorted.join('–');
    const issue = op.stitch === 'inc' || op.stitch === 'inc3'
      ? 'An increase is outside the exact-edge narrowing rule.'
      : op.stitch === 'dec'
        ? 'Decreases must sit at physical stitches 1–2 and the final two stitches.'
        : 'Edge pairs must be decreases and interior stitches must be single crochet.';
    mismatches.push({ operation: op, code: 'edge-dec-mismatch', message: `Physical ${sorted.length === 1 ? 'stitch' : 'stitches'} ${pos}. ${issue}` });
  }
  if (mismatches.length) {
    return {
      verdict: 'fail',
      message: 'Use a decrease at each outer pair (1–2 and last two stitches) and single crochet everywhere between.',
      mismatches,
    };
  }
  return { verdict: 'pass', message: 'Both outer stitch pairs decrease and every interior stitch is single crochet.', mismatches: [] };
}

function checkSingleEdge(trace: RowTrace, edgeSide: 'left' | 'right'): {
  verdict: Check['verdict'];
  message: string;
  mismatches: { operation: TracedOperation; message: string }[];
} {
  const target = edgeSide === 'left' ? 1 : trace.inputWidth;
  const mismatches = [];
  for (const op of trace.operations) {
    const pos = ascending(op.inputs);
    const desired = pos[0] === target && pos.length === 1 ? 'inc' : 'sc';
    if (op.stitch === desired) continue;
    const issue = op.stitch === 'dec'
      ? 'A decrease is outside the single-edge widening rule.'
      : op.stitch === 'inc3'
        ? 'Single-edge widening expects inc (2 sc), not inc3 (3 sc).'
        : pos[0] === target
          ? `The ${edgeSide} physical edge needs an increase.`
          : 'This non-edge stitch must be single crochet.';
    mismatches.push({ operation: op, message: `Physical ${pos.length === 1 ? 'stitch' : 'stitches'} ${pos.join('–')}. ${issue}` });
  }
  if (mismatches.length) {
    return {
      verdict: 'fail',
      message: `Increase only at the physical ${edgeSide} edge (stitch ${target}) and single crochet everywhere else.`,
      mismatches,
    };
  }
  return {
    verdict: 'pass',
    message: `Only the physical ${edgeSide} edge (stitch ${target}) increases; every other stitch is single crochet.`,
    mismatches: [],
  };
}

type MirrorCheck = Exclude<VerdictWithoutMismatch, { verdict: 'fail' }>
  | { verdict: 'fail'; message: string; mismatches: { operation: TracedOperation; message: string }[] };
type VerdictWithoutMismatch = { [V in Check['verdict']]: { verdict: V; message: string } }[Check['verdict']];

function checkMirror(trace: RowTrace, lostAt?: number): MirrorCheck {
  const gap = trace.inputGap;
  if (gap === null || trace.lostBy) {
    return {
      verdict: 'unavailable',
      message: lostAt === undefined
        ? 'Set an input marker to check mirror shaping.'
        : `The marker was consumed in row ${lostAt}. Set a replacement marker to resume mirror checking.`,
    };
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
    const opLabel = operation.stitch === 'inc3' ? '3-stitch increase (inc3)'
      : operation.stitch === 'inc' ? 'increase' : 'decrease';
    const opposite = reflected.some(position => position < 1 || position > trace.inputWidth)
      ? 'The reflected position is outside the row.'
      : `Add a matching ${opLabel} at ${reflected.join('–')}.`;
    mismatches.push({ operation, message: `${location} ${opposite}` });
  }
  const suffix = trace.inputGaps.length > 1 ? ` (marker after stitch ${gap})` : '';
  if (mismatches.length) return { verdict: 'fail', message: `Some shaping operations lack a reflected counterpart${suffix}.`, mismatches };
  const hasInc = shaping.some(operation => operation.stitch === 'inc' || operation.stitch === 'inc3');
  const hasDec = shaping.some(operation => operation.stitch === 'dec');
  if (hasInc && hasDec) return { verdict: 'pass', message: `Increases and decreases mirror around the marker${suffix}.` };
  if (hasInc) return { verdict: 'pass', message: `Increases mirror around the marker${suffix}.` };
  if (hasDec) return { verdict: 'pass', message: `Decreases mirror around the marker${suffix}.` };
  return { verdict: 'pass', message: `There are no shaping operations to mirror${suffix}.` };
}
