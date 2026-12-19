import { checkPattern } from './check';
import {
  rowDirection,
  type Check,
  type CheckName,
  type CheckedRow,
  type Finding,
  type PatternInput,
  type Report,
  type Rule,
  type Side,
  type SingleEdge,
  type Stitch,
} from './model';

export type RepairStatus = 'safe' | 'blocked' | 'none' | 'already-passing' | 'unavailable';

export interface SwapMove {
  kind: 'inc' | 'dec';
  fromPosition: number;
  toPosition: number;
  fromInstruction: number;
  toInstruction: number;
  fromToken?: string;
  toToken?: string;
  newFromInstruction: number;
  newToInstruction: number;
  crossedGap: boolean;
}

export interface MarkerChange {
  row: number;
  field: 'inputGap' | 'outputGap';
  before: number | null;
  after: number | null;
  label?: string;
}

export interface CheckChange {
  row: number;
  rule: CheckName;
  before: Check['verdict'];
  after: Check['verdict'];
  beforeMessage: string;
  afterMessage: string;
  regressed: boolean;
}

export interface Regression {
  row: number;
  rule: Rule;
  kind: 'fail' | 'unavailable' | 'loss' | 'stopped';
  beforeVerdict?: Check['verdict'];
  afterVerdict?: Check['verdict'];
  message: string;
  positions?: number[];
}

export interface PartialRuleFix {
  rule: 'mirror' | 'edge' | 'edgeDec' | 'singleEdge';
  fromPosition: number;
  toPosition: number;
  proposedText: string;
}

export interface EvaluatedSwapSummary {
  kind: 'inc' | 'dec';
  fromPosition: number;
  toPosition: number;
  proposedText: string;
  status: 'safe' | 'blocked';
  summary: string;
}

export interface RepairCandidate {
  row: number;
  preserve: Side;
  move: SwapMove;
  originalText: string;
  proposedText: string;
  proposedPattern: PatternInput;
  beforeReport: Report;
  afterReport: Report;
  markerChanges: MarkerChange[];
  checkChanges: CheckChange[];
  newDownstreamFindings: Finding[];
  regressions: Regression[];
  unchangedFindings: Finding[];
}

export interface RepairResult {
  row: number;
  preserve: Side;
  status: RepairStatus;
  canApply: boolean;
  reason: string;
  candidate?: RepairCandidate;
  conflictingFindings: Finding[];
  partialFixes: PartialRuleFix[];
  evaluatedSwaps: EvaluatedSwapSummary[];
  pairsScanned: number;
}

const ALL_CHECKS: readonly CheckName[] = ['count', 'mirror', 'edge', 'edgeDec', 'singleEdge'];
const CHECK_LABELS: Record<CheckName, string> = {
  count: 'count',
  mirror: 'mirror shaping',
  edge: 'exact-edge widening',
  edgeDec: 'exact-edge narrowing',
  singleEdge: 'single-edge widening',
};

function formatStitches(stitches: Stitch[]): string {
  const tokens: string[] = [];
  let index = 0;
  while (index < stitches.length) {
    const stitch = stitches[index];
    let count = 1;
    while (index + count < stitches.length && stitches[index + count] === stitch) count++;
    tokens.push(count === 1 ? stitch : `${count}${stitch}`);
    index += count;
  }
  return tokens.join(' ');
}

function buildSwappedIncText(row: CheckedRow, fromPosition: number, toPosition: number): {
  text: string;
  fromInstruction: number;
  toInstruction: number;
  fromToken?: string;
  toToken?: string;
  newFromInstruction: number;
  newToInstruction: number;
} {
  const { operations } = row.trace;
  const fromOp = operations.find(op => op.stitch === 'inc' && op.inputs[0] === fromPosition);
  const toOp = operations.find(op => op.stitch === 'sc' && op.inputs[0] === toPosition);
  if (!fromOp || !toOp) {
    throw new Error(`Invalid swap positions ${fromPosition} and ${toPosition}.`);
  }

  // Build stitch strip in working order so run-length formatting matches the written row.
  const stitches = operations.map(op => op.stitch);
  stitches[fromOp.instruction - 1] = 'sc';
  stitches[toOp.instruction - 1] = 'inc';

  return {
    text: formatStitches(stitches),
    fromInstruction: fromOp.instruction,
    toInstruction: toOp.instruction,
    fromToken: fromOp.source.token,
    toToken: toOp.source.token,
    newFromInstruction: fromOp.instruction,
    newToInstruction: toOp.instruction,
  };
}

/**
 * Shifts one decrease to another 2-stitch physical span by placing sc across the vacated
 * positions and dec across the target span, preserving total consumed and produced counts.
 */
function buildMovedDecText(row: CheckedRow, fromStart: number, toStart: number): {
  text: string;
  fromInstruction: number;
  toInstruction: number;
  fromToken?: string;
  newToInstruction: number;
} | null {
  const { direction, inputWidth, operations } = row.trace;
  const fromOp = operations.find(op => {
    if (op.stitch !== 'dec') return false;
    const min = Math.min(...op.inputs);
    return min === fromStart;
  });
  if (!fromOp) return null;

  // Expand to physical 1..inputWidth stitch ownership.
  const physical = new Array<Stitch | 'dec-tail'>(inputWidth).fill('sc');
  for (const op of operations) {
    const sorted = [...op.inputs].sort((a, b) => a - b);
    if (op.stitch === 'dec') {
      physical[sorted[0] - 1] = 'dec';
      physical[sorted[1] - 1] = 'dec-tail';
    } else {
      physical[sorted[0] - 1] = op.stitch;
    }
  }

  // Vacate original dec span into two sc stitches.
  physical[fromStart - 1] = 'sc';
  physical[fromStart] = 'sc';

  // Target span must now hold two plain sc stitches (non-overlapping with other shaping ops).
  if (toStart < 1 || toStart + 1 > inputWidth) return null;
  if (physical[toStart - 1] !== 'sc' || physical[toStart] !== 'sc') return null;
  physical[toStart - 1] = 'dec';
  physical[toStart] = 'dec-tail';

  // Rebuild operation list in working order.
  const working: Stitch[] = [];
  let newToInstruction = 1;
  if (direction === 'ltr') {
    for (let p = 0; p < inputWidth; p++) {
      const slot = physical[p];
      if (slot === 'dec-tail') continue;
      working.push(slot);
      if (p === toStart - 1) newToInstruction = working.length;
    }
  } else {
    for (let p = inputWidth - 1; p >= 0; p--) {
      const slot = physical[p];
      if (slot === 'dec-tail') continue;
      working.push(slot);
      if (p === toStart - 1) newToInstruction = working.length;
    }
  }

  return {
    text: formatStitches(working),
    fromInstruction: fromOp.instruction,
    toInstruction: newToInstruction,
    fromToken: fromOp.source.token,
    newToInstruction,
  };
}

function findingKey(finding: Finding): string {
  const pos = finding.positions ? [...finding.positions].sort((a, b) => a - b).join(',') : '';
  const origin = finding.markerOrigin;
  return `${finding.row}|${finding.rule}|${finding.kind}|${finding.code}|${pos}|${origin?.row ?? ''},${origin?.gap ?? ''}`;
}

function isRegressionVerdict(before: Check['verdict'], after: Check['verdict']): boolean {
  if (after === 'fail' && before !== 'fail') return true;
  if (after === 'unavailable' && before !== 'unavailable') return true;
  return false;
}

function localRulesPass(row: CheckedRow, expectedCount: number): boolean {
  if (row.trace.outputWidth !== expectedCount) return false;
  for (const name of ALL_CHECKS) {
    const verdict = row.checks[name].verdict;
    if (verdict === 'fail' || verdict === 'unavailable') return false;
  }
  return true;
}

function buildProposedPattern(pattern: PatternInput, rowIndex: number, text: string): PatternInput {
  return {
    ...pattern,
    rows: pattern.rows.map((row, index) => (index === rowIndex ? { ...row, text } : { ...row })),
  };
}

function stoppedChanged(before?: Finding, after?: Finding): boolean {
  if (!after) return false;
  if (!before) return true;
  const bPos = before.positions ? before.positions.join(',') : '';
  const aPos = after.positions ? after.positions.join(',') : '';
  return (
    after.row !== before.row
    || after.code !== before.code
    || after.message !== before.message
    || aPos !== bPos
  );
}

function compareReports(
  before: Report,
  after: Report,
  targetRowNumber: number,
): Pick<RepairCandidate, 'markerChanges' | 'checkChanges' | 'newDownstreamFindings' | 'regressions' | 'unchangedFindings'> {
  const markerChanges: MarkerChange[] = [];
  const checkChanges: CheckChange[] = [];
  const newDownstreamFindings: Finding[] = [];
  const regressions: Regression[] = [];
  const unchangedFindings: Finding[] = [];

  const beforeKeys = new Set<string>();
  for (const row of before.rows) {
    for (const finding of row.findings) beforeKeys.add(findingKey(finding));
  }

  const maxRows = Math.max(before.rows.length, after.rows.length);
  for (let i = 0; i < maxRows; i++) {
    const beforeRow = before.rows[i];
    const afterRow = after.rows[i];
    const rowNumber = i + 1;
    if (!beforeRow || !afterRow) continue;

    const bIn = beforeRow.trace.inputGaps.join(',');
    const aIn = afterRow.trace.inputGaps.join(',');
    if (beforeRow.trace.inputGap !== afterRow.trace.inputGap || bIn !== aIn) {
      markerChanges.push({
        row: rowNumber,
        field: 'inputGap',
        before: beforeRow.trace.inputGap,
        after: afterRow.trace.inputGap,
        label: bIn !== aIn && (beforeRow.trace.inputGaps.length > 1 || afterRow.trace.inputGaps.length > 1)
          ? `${bIn || 'none'} → ${aIn || 'none'}`
          : undefined,
      });
    }
    const bOut = beforeRow.trace.outputGaps.join(',');
    const aOut = afterRow.trace.outputGaps.join(',');
    if (beforeRow.trace.outputGap !== afterRow.trace.outputGap || bOut !== aOut) {
      markerChanges.push({
        row: rowNumber,
        field: 'outputGap',
        before: beforeRow.trace.outputGap,
        after: afterRow.trace.outputGap,
        label: bOut !== aOut && (beforeRow.trace.outputGaps.length > 1 || afterRow.trace.outputGaps.length > 1)
          ? `${bOut || 'none'} → ${aOut || 'none'}`
          : undefined,
      });
    }

    const regressedFailRules = new Set<Rule>();
    for (const rule of ALL_CHECKS) {
      const b = beforeRow.checks[rule];
      const a = afterRow.checks[rule];
      const regressed = rowNumber > targetRowNumber && isRegressionVerdict(b.verdict, a.verdict);
      if (b.verdict !== a.verdict || regressed) {
        checkChanges.push({
          row: rowNumber,
          rule,
          before: b.verdict,
          after: a.verdict,
          beforeMessage: b.message,
          afterMessage: a.message,
          regressed,
        });
      }
      if (regressed) {
        if (a.verdict === 'fail') regressedFailRules.add(rule);
        regressions.push({
          row: rowNumber,
          rule,
          kind: a.verdict === 'unavailable' ? 'unavailable' : 'fail',
          beforeVerdict: b.verdict,
          afterVerdict: a.verdict,
          message: a.message,
        });
      }
    }

    for (const finding of afterRow.findings) {
      const key = findingKey(finding);
      if (beforeKeys.has(key)) {
        unchangedFindings.push(finding);
      } else if (finding.kind === 'loss' && rowNumber >= targetRowNumber) {
        // Block any move that newly consumes a marker, including on the edited row itself.
        if (rowNumber > targetRowNumber) newDownstreamFindings.push(finding);
        regressions.push({
          row: rowNumber,
          rule: finding.rule,
          kind: 'loss',
          message: finding.message,
          positions: finding.positions,
        });
      } else if (rowNumber > targetRowNumber) {
        newDownstreamFindings.push(finding);
        if (finding.kind === 'fail' && !regressedFailRules.has(finding.rule)) {
          // Catch fail -> worse fail where row verdict stayed 'fail' yet gained new failing stitches.
          regressions.push({
            row: rowNumber,
            rule: finding.rule,
            kind: 'fail',
            beforeVerdict: 'fail',
            afterVerdict: 'fail',
            message: finding.message,
            positions: finding.positions,
          });
        }
      }
    }
  }

  if (stoppedChanged(before.stopped, after.stopped) && after.stopped) {
    regressions.push({
      row: after.stopped.row,
      rule: after.stopped.rule,
      kind: 'stopped',
      message: after.stopped.message,
      positions: after.stopped.positions,
    });
  }

  const kindOrder: Record<Regression['kind'], number> = { stopped: 0, loss: 1, fail: 2, unavailable: 3 };
  regressions.sort((a, b) => a.row - b.row || kindOrder[a.kind] - kindOrder[b.kind]);

  return { markerChanges, checkChanges, newDownstreamFindings, regressions, unchangedFindings };
}

function summarizeRegressions(regressions: Regression[], move: SwapMove, dirLabel: string): string {
  const first = regressions[0];
  const noun = move.kind === 'dec' ? 'decrease' : 'increase';
  const moveDesc = move.kind === 'dec'
    ? `moving ${noun} ${move.fromPosition}–${move.fromPosition + 1} to ${move.toPosition}–${move.toPosition + 1} (${dirLabel} instruction ${move.fromInstruction} to ${move.toInstruction})`
    : `moving ${noun} ${move.fromPosition} to ${move.toPosition} (${dirLabel} instruction ${move.fromInstruction} to ${move.toInstruction})`;
  if (!first) return `Blocked: a downstream regression prevents ${moveDesc}.`;
  if (first.kind === 'loss') {
    return `Blocked: ${moveDesc} causes row ${first.row} to lose the marker (${first.message})`;
  }
  if (first.kind === 'stopped') {
    return `Blocked: ${moveDesc} causes row ${first.row} to stop tracing (${first.message})`;
  }
  const label = first.rule in CHECK_LABELS ? CHECK_LABELS[first.rule as CheckName] : first.rule;
  if (first.beforeVerdict === 'fail' && first.afterVerdict === 'fail') {
    return `Blocked: ${moveDesc} introduces a new row ${first.row} ${label} failure (${first.message})`;
  }
  return `Blocked: ${moveDesc} changes row ${first.row} ${label} from ${first.beforeVerdict} to ${first.afterVerdict}.`;
}

function isOnEditableSide(position: number, gap: number, preserve: Side): boolean {
  return preserve === 'left' ? position > gap : position <= gap;
}

function swapSatisfiesEdge(incSet: Set<number>, inc3Count: number, decCount: number, inputWidth: number, from: number, to: number): boolean {
  if (inputWidth < 2 || inc3Count > 0 || decCount > 0 || incSet.size !== 2) return false;
  const remaining = [...incSet].filter(p => p !== from);
  const a = remaining[0];
  const b = to;
  return (a === 1 && b === inputWidth) || (a === inputWidth && b === 1);
}

function swapSatisfiesSingleEdge(
  incSet: Set<number>,
  inc3Count: number,
  decCount: number,
  inputWidth: number,
  edgeSide: SingleEdge,
  from: number,
  to: number,
): boolean {
  if (edgeSide === 'none') return true;
  if (inc3Count > 0 || decCount > 0 || incSet.size !== 1) return false;
  const target = edgeSide === 'left' ? 1 : inputWidth;
  return to === target && incSet.has(from);
}

function swapSatisfiesMirror(
  incSet: Set<number>,
  inc3MirrorOk: boolean,
  decMirrorOk: boolean,
  gap: number,
  inputWidth: number,
  from: number,
  to: number,
): boolean {
  if (!decMirrorOk || !inc3MirrorOk) return false;
  const hasInc = (pos: number): boolean => pos === to || (pos !== from && incSet.has(pos));
  for (const pos of incSet) {
    if (pos === from) continue;
    const reflected = 2 * gap + 1 - pos;
    if (reflected < 1 || reflected > inputWidth || !hasInc(reflected)) return false;
  }
  const reflectedTo = 2 * gap + 1 - to;
  return reflectedTo >= 1 && reflectedTo <= inputWidth && hasInc(reflectedTo);
}

/**
 * Generates and replays single-increase swaps and single-decrease shifts for the target row.
 * Evaluates local validity before full downstream replay so 100x200 patterns stay responsive.
 */
export function suggestRepair(pattern: PatternInput, rowIndex: number, preserve: Side = 'left'): RepairResult {
  const rowNumber = rowIndex + 1;
  const before = checkPattern(pattern);
  const targetInput = pattern.rows[rowIndex];
  const targetRow = before.rows[rowIndex];
  const singleEdge: SingleEdge = targetInput?.singleEdge ?? 'none';
  const hasPlacementRule = Boolean(targetInput && (targetInput.mirror || targetInput.edge || targetInput.edgeDec || singleEdge !== 'none'));

  if (!targetInput || !targetRow) {
    return {
      row: rowNumber,
      preserve,
      status: 'unavailable',
      canApply: false,
      reason: before.stopped
        ? `Repair is unavailable because tracing stopped before row ${rowNumber}: ${before.stopped.message}`
        : `Row ${rowNumber} is unavailable.`,
      conflictingFindings: [],
      partialFixes: [],
      evaluatedSwaps: [],
      pairsScanned: 0,
    };
  }

  const conflictingFindings = targetRow.findings.filter(f => f.kind === 'fail' || f.kind === 'unavailable');
  if (!hasPlacementRule) {
    return {
      row: rowNumber,
      preserve,
      status: 'unavailable',
      canApply: false,
      reason: 'Enable a placement rule on this row before generating a repair.',
      conflictingFindings,
      partialFixes: [],
      evaluatedSwaps: [],
      pairsScanned: 0,
    };
  }

  if (targetRow.checks.count.verdict === 'fail') {
    return {
      row: rowNumber,
      preserve,
      status: 'none',
      canApply: false,
      reason: `Cannot repair with a stitch swap: ${targetRow.checks.count.message} Moving a shaping stitch preserves the output stitch count.`,
      conflictingFindings,
      partialFixes: [],
      evaluatedSwaps: [],
      pairsScanned: 0,
    };
  }

  if (targetInput.mirror && (targetRow.trace.inputGap === null || targetRow.trace.lostBy)) {
    const edgeNote = targetInput.edge && !targetInput.edgeDec && singleEdge === 'none'
      ? ' Exact-edge widening can still be checked or repaired separately if mirror shaping is turned off or a replacement marker is set.'
      : targetInput.edge || targetInput.edgeDec || singleEdge !== 'none'
        ? ' Edge rules can still be checked or repaired separately if mirror shaping is turned off or a replacement marker is set.'
        : '';
    return {
      row: rowNumber,
      preserve,
      status: 'unavailable',
      canApply: false,
      reason: `${targetRow.checks.mirror.message}${edgeNote}`,
      conflictingFindings,
      partialFixes: [],
      evaluatedSwaps: [],
      pairsScanned: 0,
    };
  }

  if (localRulesPass(targetRow, targetRow.trace.outputWidth)) {
    return {
      row: rowNumber,
      preserve,
      status: 'already-passing',
      canApply: false,
      reason: 'This row already passes all enabled checks.',
      conflictingFindings: [],
      partialFixes: [],
      evaluatedSwaps: [],
      pairsScanned: 0,
    };
  }

  const { inputWidth, inputGap, operations } = targetRow.trace;
  const incPositions: number[] = [];
  const inc3Positions: number[] = [];
  const scPositions: number[] = [];
  const decPairs: number[][] = [];
  for (const op of operations) {
    if (op.stitch === 'inc') incPositions.push(op.inputs[0]);
    else if (op.stitch === 'inc3') inc3Positions.push(op.inputs[0]);
    else if (op.stitch === 'sc') scPositions.push(op.inputs[0]);
    else decPairs.push([...op.inputs].sort((a, b) => a - b));
  }
  const incSet = new Set(incPositions);
  const inc3Set = new Set(inc3Positions);
  const decKeys = new Set(decPairs.map(pair => pair.join(',')));
  const inc3MirrorOk = inputGap !== null && inc3Positions.every(pos => {
    const reflected = 2 * inputGap + 1 - pos;
    return reflected >= 1 && reflected <= inputWidth && inc3Set.has(reflected);
  });
  const decMirrorOk = inputGap !== null && decPairs.every(([a, b]) => {
    const ra = 2 * inputGap + 1 - b;
    const rb = 2 * inputGap + 1 - a;
    return ra >= 1 && rb <= inputWidth && decKeys.has(`${ra},${rb}`);
  });

  const strictSideOnly = targetInput.mirror && inputGap !== null;
  const expectedCount = targetRow.trace.outputWidth;
  const dirLabel = rowDirection(pattern.direction, rowIndex) === 'ltr' ? 'left to right' : 'right to left';

  const validCandidates: RepairCandidate[] = [];
  const partialFixes: PartialRuleFix[] = [];
  const evaluatedSwaps: EvaluatedSwapSummary[] = [];
  const seenPartial = new Set<string>();
  let pairsScanned = 0;

  const tryEvaluate = (kind: 'inc' | 'dec', from: number, to: number, crossedGap: boolean, text: string, meta: { fromInstruction: number; toInstruction: number; fromToken?: string; toToken?: string; newFromInstruction: number; newToInstruction: number }): RepairResult | null => {
    const proposedPattern = buildProposedPattern(pattern, rowIndex, text);
    const after = checkPattern(proposedPattern);
    const afterRow = after.rows[rowIndex];
    if (!afterRow || !localRulesPass(afterRow, expectedCount)) return null;

    const diff = compareReports(before, after, rowNumber);
    const candidate: RepairCandidate = {
      row: rowNumber,
      preserve,
      move: { kind, fromPosition: from, toPosition: to, crossedGap, ...meta },
      originalText: targetInput.text,
      proposedText: text,
      proposedPattern,
      beforeReport: before,
      afterReport: after,
      ...diff,
    };

    const isSafe = candidate.regressions.length === 0;
    if (evaluatedSwaps.length < 12) {
      const firstReg = candidate.regressions[0];
      evaluatedSwaps.push({
        kind,
        fromPosition: from,
        toPosition: to,
        proposedText: text,
        status: isSafe ? 'safe' : 'blocked',
        summary: isSafe
          ? 'Passes all enabled checks with no downstream regression.'
          : firstReg
            ? `Row ${firstReg.row} (${firstReg.rule}/${firstReg.kind}): ${firstReg.message}`
            : 'Blocked by downstream regression.',
      });
    }

    if (isSafe) {
      const moveLabel = kind === 'dec'
        ? `moving decrease from physical stitches ${from}–${from + 1} to ${to}–${to + 1} (${dirLabel} instruction ${meta.fromInstruction} to ${meta.toInstruction})`
        : `moving increase from physical stitch ${from} to ${to} (${dirLabel} instruction ${meta.fromInstruction} to ${meta.toInstruction})`;
      return {
        row: rowNumber,
        preserve,
        status: 'safe',
        canApply: true,
        reason: `Safe to apply: ${moveLabel} passes all enabled checks on row ${rowNumber} with count ${expectedCount} and introduces no downstream regression.`,
        candidate,
        conflictingFindings,
        partialFixes,
        evaluatedSwaps,
        pairsScanned,
      };
    }

    validCandidates.push(candidate);
    return null;
  };

  // Phase 1: Single inc <-> sc swaps (skipped when exact-edge narrowing is enabled).
  const incPairs: { from: number; to: number; crossedGap: boolean }[] = [];
  if (!targetInput.edgeDec) {
    for (const from of incPositions) {
      for (const to of scPositions) {
        const crossedGap = inputGap !== null && (from <= inputGap) !== (to <= inputGap);
        if (strictSideOnly && (!isOnEditableSide(from, inputGap, preserve) || !isOnEditableSide(to, inputGap, preserve))) {
          continue;
        }
        if (!strictSideOnly) {
          if (preserve === 'left' && from === 1 && targetInput.edge) continue;
          if (preserve === 'right' && from === inputWidth && targetInput.edge) continue;
        }
        incPairs.push({ from, to, crossedGap });
      }
    }
    incPairs.sort((a, b) => Math.abs(a.to - a.from) - Math.abs(b.to - b.from) || a.from - b.from || a.to - b.to);

    for (const { from, to, crossedGap } of incPairs) {
      pairsScanned++;
      const passesMirror = !targetInput.mirror || (inputGap !== null && swapSatisfiesMirror(incSet, inc3MirrorOk, decMirrorOk, inputGap, inputWidth, from, to));
      const passesEdge = !targetInput.edge || swapSatisfiesEdge(incSet, inc3Positions.length, decPairs.length, inputWidth, from, to);
      const passesSingle = swapSatisfiesSingleEdge(incSet, inc3Positions.length, decPairs.length, inputWidth, singleEdge, from, to);

      if (targetInput.mirror && targetRow.checks.mirror.verdict === 'fail' && passesMirror && !seenPartial.has('mirror')) {
        seenPartial.add('mirror');
        const swapped = buildSwappedIncText(targetRow, from, to);
        partialFixes.push({ rule: 'mirror', fromPosition: from, toPosition: to, proposedText: swapped.text });
      }
      if (targetInput.edge && targetRow.checks.edge.verdict === 'fail' && passesEdge && !seenPartial.has('edge')) {
        seenPartial.add('edge');
        const swapped = buildSwappedIncText(targetRow, from, to);
        partialFixes.push({ rule: 'edge', fromPosition: from, toPosition: to, proposedText: swapped.text });
      }
      if (singleEdge !== 'none' && targetRow.checks.singleEdge.verdict === 'fail' && passesSingle && !seenPartial.has('singleEdge')) {
        seenPartial.add('singleEdge');
        const swapped = buildSwappedIncText(targetRow, from, to);
        partialFixes.push({ rule: 'singleEdge', fromPosition: from, toPosition: to, proposedText: swapped.text });
      }

      if (!passesMirror || !passesEdge || !passesSingle) continue;
      const swapped = buildSwappedIncText(targetRow, from, to);
      const safeResult = tryEvaluate('inc', from, to, crossedGap, swapped.text, swapped);
      if (safeResult) return safeResult;
    }
  }

  // Phase 2: Single dec shift repair (used when dec placement fails mirror or exact-edge narrowing).
  const canFixEdgeDec = !targetInput.edgeDec || (inputWidth >= 4 && decPairs.length === 2 && incPositions.length === 0 && inc3Positions.length === 0);
  const needsDecMove = decPairs.length > 0 && canFixEdgeDec && (
    (targetInput.edgeDec && targetRow.checks.edgeDec.verdict === 'fail')
    || (targetInput.mirror && targetRow.checks.mirror.verdict === 'fail' && !decMirrorOk)
  );
  if (needsDecMove && !targetInput.edge && singleEdge === 'none') {
    const incMirrorOk = inputGap !== null && incPositions.every(p => {
      const r = 2 * inputGap + 1 - p;
      return r >= 1 && r <= inputWidth && incSet.has(r);
    });
    const spanSide = (start: number, gap: number): 'left' | 'right' | 'span' => (
      start <= gap && start + 1 > gap ? 'span' : start + 1 <= gap ? 'left' : 'right'
    );
    const decMoves: { fromStart: number; toStart: number; crossedGap: boolean }[] = [];
    for (const [fromStart] of decPairs) {
      for (let toStart = 1; toStart <= inputWidth - 1; toStart++) {
        if (toStart === fromStart) continue;
        if (strictSideOnly) {
          const fromEditable = isOnEditableSide(fromStart, inputGap, preserve) && isOnEditableSide(fromStart + 1, inputGap, preserve);
          const toEditable = isOnEditableSide(toStart, inputGap, preserve) && isOnEditableSide(toStart + 1, inputGap, preserve);
          if (!fromEditable || !toEditable) continue;
        }
        if (!strictSideOnly) {
          if (preserve === 'left' && fromStart === 1) continue;
          if (preserve === 'right' && fromStart + 1 === inputWidth) continue;
        }
        const crossedGap = inputGap !== null && spanSide(fromStart, inputGap) !== spanSide(toStart, inputGap);
        decMoves.push({ fromStart, toStart, crossedGap });
      }
    }
    decMoves.sort((a, b) => Math.abs(a.toStart - a.fromStart) - Math.abs(b.toStart - b.fromStart) || a.fromStart - b.fromStart || a.toStart - b.toStart);

    for (const { fromStart, toStart, crossedGap } of decMoves) {
      // Check local O(decCount) rules before allocating the full stitch array in buildMovedDecText.
      const nextDecs = decPairs.map(([a, b]) => (a === fromStart ? [toStart, toStart + 1] : [a, b]));
      const passesEdgeDec = !targetInput.edgeDec || (
        nextDecs.some(([a, b]) => a === 1 && b === 2)
        && nextDecs.some(([a, b]) => a === inputWidth - 1 && b === inputWidth)
      );
      let passesMirror = true;
      if (targetInput.mirror) {
        if (inputGap === null || !incMirrorOk || !inc3MirrorOk) {
          passesMirror = false;
        } else {
          const nextDecKeys = new Set(nextDecs.map(d => d.join(',')));
          passesMirror = nextDecs.every(([a, b]) => {
            const ra = 2 * inputGap + 1 - b;
            const rb = 2 * inputGap + 1 - a;
            return ra >= 1 && rb <= inputWidth && nextDecKeys.has(`${ra},${rb}`);
          });
        }
      }
      if (!passesEdgeDec || !passesMirror) continue;

      const moved = buildMovedDecText(targetRow, fromStart, toStart);
      if (!moved) continue;
      pairsScanned++;

      const safeResult = tryEvaluate('dec', fromStart, toStart, crossedGap, moved.text, {
        fromInstruction: moved.fromInstruction,
        toInstruction: moved.toInstruction,
        fromToken: moved.fromToken,
        newFromInstruction: moved.fromInstruction,
        newToInstruction: moved.newToInstruction,
      });
      if (safeResult) return safeResult;
    }
  }

  const blocked = validCandidates[0];
  if (blocked) {
    return {
      row: rowNumber,
      preserve,
      status: 'blocked',
      canApply: false,
      reason: summarizeRegressions(blocked.regressions, blocked.move, dirLabel),
      candidate: blocked,
      conflictingFindings,
      partialFixes,
      evaluatedSwaps,
      pairsScanned,
    };
  }

  const enabledRules: PartialRuleFix['rule'][] = [];
  if (targetInput.mirror) enabledRules.push('mirror');
  if (targetInput.edge) enabledRules.push('edge');
  if (targetInput.edgeDec) enabledRules.push('edgeDec');
  if (singleEdge !== 'none') enabledRules.push('singleEdge');

  if (enabledRules.length >= 2 && partialFixes.length >= 2) {
    const first = partialFixes[0];
    const second = partialFixes[1];
    return {
      row: rowNumber,
      preserve,
      status: 'none',
      canApply: false,
      reason: `No single swap satisfies all enabled rules. Moving increase ${first.fromPosition} to ${first.toPosition} satisfies ${CHECK_LABELS[first.rule]}; moving increase ${second.fromPosition} to ${second.toPosition} satisfies ${CHECK_LABELS[second.rule]}.`,
      conflictingFindings,
      partialFixes,
      evaluatedSwaps,
      pairsScanned,
    };
  }

  if (enabledRules.length >= 2 && partialFixes.length === 1) {
    const only = partialFixes[0];
    const otherRules = enabledRules.filter(r => r !== only.rule);
    const passingOther = otherRules.find(r => targetRow.checks[r].verdict === 'pass');
    const targetOther = passingOther ?? otherRules[0];
    const fixed = CHECK_LABELS[only.rule];
    const other = CHECK_LABELS[targetOther];
    const reason = passingOther
      ? `No single swap satisfies all enabled rules. Moving increase ${only.fromPosition} to ${only.toPosition} fixes ${fixed}, but breaks ${other} (which currently passes).`
      : `No single swap satisfies all enabled rules. Moving increase ${only.fromPosition} to ${only.toPosition} fixes ${fixed} alone, but no single move satisfies ${other}.`;
    return {
      row: rowNumber,
      preserve,
      status: 'none',
      canApply: false,
      reason,
      conflictingFindings,
      partialFixes,
      evaluatedSwaps,
      pairsScanned,
    };
  }

  const reason = strictSideOnly
    ? `No single shaping move on the ${preserve === 'left' ? 'right' : 'left'} side satisfies every enabled check on row ${rowNumber}.`
    : `No single shaping move satisfies every enabled check on row ${rowNumber}.`;

  return {
    row: rowNumber,
    preserve,
    status: 'none',
    canApply: false,
    reason,
    conflictingFindings,
    partialFixes,
    evaluatedSwaps,
    pairsScanned,
  };
}
