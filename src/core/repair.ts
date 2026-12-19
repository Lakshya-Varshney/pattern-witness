import { checkPattern } from './check';
import {
  rowDirection,
  type Check,
  type CheckedRow,
  type Finding,
  type PatternInput,
  type Report,
  type Rule,
  type Side,
  type Stitch,
} from './model';

export type RepairStatus = 'safe' | 'blocked' | 'none' | 'already-passing' | 'unavailable';

export interface SwapMove {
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
}

export interface CheckChange {
  row: number;
  rule: 'count' | 'mirror' | 'edge';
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
  rule: 'mirror' | 'edge';
  fromPosition: number;
  toPosition: number;
  proposedText: string;
}

export interface EvaluatedSwapSummary {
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

function buildSwappedText(row: CheckedRow, fromPosition: number, toPosition: number): {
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

  // Swapping two 1-consuming operations preserves every instruction index, even with earlier decreases.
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

function findingKey(finding: Finding): string {
  const pos = finding.positions ? [...finding.positions].sort((a, b) => a - b).join(',') : '';
  return `${finding.row}|${finding.rule}|${finding.kind}|${finding.code}|${pos}`;
}

function isRegressionVerdict(before: Check['verdict'], after: Check['verdict']): boolean {
  if (after === 'fail' && before !== 'fail') return true;
  if (after === 'unavailable' && before !== 'unavailable') return true;
  return false;
}

function localRulesPass(row: CheckedRow, expectedCount: number): boolean {
  if (row.trace.outputWidth !== expectedCount) return false;
  if (row.checks.count.verdict === 'fail') return false;
  if (row.checks.mirror.verdict === 'fail' || row.checks.mirror.verdict === 'unavailable') return false;
  if (row.checks.edge.verdict === 'fail' || row.checks.edge.verdict === 'unavailable') return false;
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

    if (beforeRow.trace.inputGap !== afterRow.trace.inputGap) {
      markerChanges.push({ row: rowNumber, field: 'inputGap', before: beforeRow.trace.inputGap, after: afterRow.trace.inputGap });
    }
    if (beforeRow.trace.outputGap !== afterRow.trace.outputGap) {
      markerChanges.push({ row: rowNumber, field: 'outputGap', before: beforeRow.trace.outputGap, after: afterRow.trace.outputGap });
    }

    const regressedFailRules = new Set<Rule>();
    for (const rule of ['count', 'mirror', 'edge'] as const) {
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
      } else if (rowNumber > targetRowNumber) {
        newDownstreamFindings.push(finding);
        if (finding.kind === 'loss') {
          regressions.push({
            row: rowNumber,
            rule: finding.rule,
            kind: 'loss',
            message: finding.message,
            positions: finding.positions,
          });
        } else if (finding.kind === 'fail' && !regressedFailRules.has(finding.rule)) {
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
  const moveDesc = `moving increase ${move.fromPosition} to ${move.toPosition} (${dirLabel} instruction ${move.fromInstruction} to ${move.toInstruction})`;
  if (!first) return `Blocked: a downstream regression prevents ${moveDesc}.`;
  if (first.kind === 'loss') {
    return `Blocked: ${moveDesc} causes row ${first.row} to lose the marker (${first.message})`;
  }
  if (first.kind === 'stopped') {
    return `Blocked: ${moveDesc} causes row ${first.row} to stop tracing (${first.message})`;
  }
  const label = first.rule === 'mirror' ? 'mirror shaping' : first.rule === 'edge' ? 'exact-edge widening' : 'count';
  if (first.beforeVerdict === 'fail' && first.afterVerdict === 'fail') {
    return `Blocked: ${moveDesc} introduces a new row ${first.row} ${label} failure (${first.message})`;
  }
  return `Blocked: ${moveDesc} changes row ${first.row} ${label} from ${first.beforeVerdict} to ${first.afterVerdict}.`;
}

function isOnEditableSide(position: number, gap: number, preserve: Side): boolean {
  return preserve === 'left' ? position > gap : position <= gap;
}

/**
 * Evaluates local exact-edge widening for a single inc<->sc swap in O(1).
 */
function swapSatisfiesEdge(incSet: Set<number>, decCount: number, inputWidth: number, from: number, to: number): boolean {
  if (inputWidth < 2 || decCount > 0 || incSet.size !== 2) return false;
  const remaining = [...incSet].filter(p => p !== from);
  const a = remaining[0];
  const b = to;
  return (a === 1 && b === inputWidth) || (a === inputWidth && b === 1);
}

/**
 * Evaluates local mirror shaping for a single inc<->sc swap in O(incCount).
 * Assumes all decreases already mirror around the gap (since inc<->sc swaps cannot change dec pairs).
 */
function swapSatisfiesMirror(
  incSet: Set<number>,
  decMirrorOk: boolean,
  gap: number,
  inputWidth: number,
  from: number,
  to: number,
): boolean {
  if (!decMirrorOk) return false;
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
 * Generates and replays single-increase swaps for the target row.
 * Evaluates local mirror/edge validity directly before running full downstream replay so
 * large patterns inside the 100-row x 200-stitch bounds stay responsive.
 */
export function suggestRepair(pattern: PatternInput, rowIndex: number, preserve: Side = 'left'): RepairResult {
  const rowNumber = rowIndex + 1;
  const before = checkPattern(pattern);
  const targetInput = pattern.rows[rowIndex];
  const targetRow = before.rows[rowIndex];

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
  if (!targetInput.mirror && !targetInput.edge) {
    return {
      row: rowNumber,
      preserve,
      status: 'unavailable',
      canApply: false,
      reason: 'Enable mirror shaping or exact-edge widening on this row before generating a repair.',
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
      reason: `Cannot repair with a stitch swap: ${targetRow.checks.count.message} Moving an increase preserves the output stitch count.`,
      conflictingFindings,
      partialFixes: [],
      evaluatedSwaps: [],
      pairsScanned: 0,
    };
  }

  if (targetInput.mirror && (targetRow.trace.inputGap === null || targetRow.trace.lostBy)) {
    const edgeNote = targetInput.edge
      ? ' Exact-edge widening can still be checked or repaired separately if mirror shaping is turned off or a replacement marker is set.'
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
  const scPositions: number[] = [];
  const decPairs: number[][] = [];
  for (const op of operations) {
    if (op.stitch === 'inc') incPositions.push(op.inputs[0]);
    else if (op.stitch === 'sc') scPositions.push(op.inputs[0]);
    else decPairs.push([...op.inputs].sort((a, b) => a - b));
  }
  const incSet = new Set(incPositions);
  const decKeys = new Set(decPairs.map(pair => pair.join(',')));
  const decMirrorOk = inputGap !== null && decPairs.every(([a, b]) => {
    const ra = 2 * inputGap + 1 - b;
    const rb = 2 * inputGap + 1 - a;
    return ra >= 1 && rb <= inputWidth && decKeys.has(`${ra},${rb}`);
  });

  const strictSideOnly = targetInput.mirror && inputGap !== null;
  const pairs: { from: number; to: number; crossedGap: boolean }[] = [];
  for (const from of incPositions) {
    for (const to of scPositions) {
      const crossedGap = inputGap !== null && (from <= inputGap) !== (to <= inputGap);
      if (strictSideOnly && (!isOnEditableSide(from, inputGap, preserve) || !isOnEditableSide(to, inputGap, preserve))) {
        continue;
      }
      // On edge-only rows, avoid moving an already-correct preserved edge stitch.
      if (!strictSideOnly) {
        if (preserve === 'left' && from === 1) continue;
        if (preserve === 'right' && from === inputWidth) continue;
      }
      pairs.push({ from, to, crossedGap });
    }
  }

  pairs.sort((a, b) => Math.abs(a.to - a.from) - Math.abs(b.to - b.from) || a.from - b.from || a.to - b.to);

  const validCandidates: RepairCandidate[] = [];
  const partialFixes: PartialRuleFix[] = [];
  const evaluatedSwaps: EvaluatedSwapSummary[] = [];
  const seenPartial = new Set<string>();
  const expectedCount = targetRow.trace.outputWidth;
  const dirLabel = rowDirection(pattern.direction, rowIndex) === 'ltr' ? 'left to right' : 'right to left';
  let pairsScanned = 0;

  for (const { from, to, crossedGap } of pairs) {
    pairsScanned++;
    const passesMirror = !targetInput.mirror || (inputGap !== null && swapSatisfiesMirror(incSet, decMirrorOk, inputGap, inputWidth, from, to));
    const passesEdge = !targetInput.edge || swapSatisfiesEdge(incSet, decPairs.length, inputWidth, from, to);

    if (targetInput.mirror && targetRow.checks.mirror.verdict === 'fail' && passesMirror && !seenPartial.has('mirror')) {
      seenPartial.add('mirror');
      const swapped = buildSwappedText(targetRow, from, to);
      partialFixes.push({ rule: 'mirror', fromPosition: from, toPosition: to, proposedText: swapped.text });
    }
    if (targetInput.edge && targetRow.checks.edge.verdict === 'fail' && passesEdge && !seenPartial.has('edge')) {
      seenPartial.add('edge');
      const swapped = buildSwappedText(targetRow, from, to);
      partialFixes.push({ rule: 'edge', fromPosition: from, toPosition: to, proposedText: swapped.text });
    }

    // Only replay the full pattern when every enabled local rule passes in O(W).
    if (!passesMirror || !passesEdge) continue;

    const swapped = buildSwappedText(targetRow, from, to);
    const proposedPattern = buildProposedPattern(pattern, rowIndex, swapped.text);
    const after = checkPattern(proposedPattern);
    const afterRow = after.rows[rowIndex];
    if (!afterRow || !localRulesPass(afterRow, expectedCount)) continue;

    const diff = compareReports(before, after, rowNumber);
    const candidate: RepairCandidate = {
      row: rowNumber,
      preserve,
      move: {
        fromPosition: from,
        toPosition: to,
        fromInstruction: swapped.fromInstruction,
        toInstruction: swapped.toInstruction,
        fromToken: swapped.fromToken,
        toToken: swapped.toToken,
        newFromInstruction: swapped.newFromInstruction,
        newToInstruction: swapped.newToInstruction,
        crossedGap,
      },
      originalText: targetInput.text,
      proposedText: swapped.text,
      proposedPattern,
      beforeReport: before,
      afterReport: after,
      ...diff,
    };

    const isSafe = candidate.regressions.length === 0;
    if (evaluatedSwaps.length < 12) {
      const firstReg = candidate.regressions[0];
      evaluatedSwaps.push({
        fromPosition: from,
        toPosition: to,
        proposedText: swapped.text,
        status: isSafe ? 'safe' : 'blocked',
        summary: isSafe
          ? 'Passes all enabled checks with no downstream regression.'
          : firstReg
            ? `Row ${firstReg.row} (${firstReg.rule}/${firstReg.kind}): ${firstReg.message}`
            : 'Blocked by downstream regression.',
      });
    }

    // Return the shortest safe candidate immediately to avoid redundant full replays.
    if (isSafe) {
      return {
        row: rowNumber,
        preserve,
        status: 'safe',
        canApply: true,
        reason: `Safe to apply: moving increase from physical stitch ${candidate.move.fromPosition} to ${candidate.move.toPosition} (${dirLabel} instruction ${candidate.move.fromInstruction} to ${candidate.move.toInstruction}) passes all enabled checks on row ${rowNumber} with count ${expectedCount} and introduces no downstream regression.`,
        candidate,
        conflictingFindings,
        partialFixes,
        evaluatedSwaps,
        pairsScanned,
      };
    }

    validCandidates.push(candidate);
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

  if (targetInput.mirror && targetInput.edge && partialFixes.length >= 2) {
    const mirrorFix = partialFixes.find(f => f.rule === 'mirror');
    const edgeFix = partialFixes.find(f => f.rule === 'edge');
    return {
      row: rowNumber,
      preserve,
      status: 'none',
      canApply: false,
      reason: mirrorFix && edgeFix
        ? `No single swap satisfies both enabled rules. Moving increase ${mirrorFix.fromPosition} to ${mirrorFix.toPosition} satisfies mirror shaping; moving increase ${edgeFix.fromPosition} to ${edgeFix.toPosition} satisfies exact-edge widening.`
        : 'No single swap satisfies both enabled rules.',
      conflictingFindings,
      partialFixes,
      evaluatedSwaps,
      pairsScanned,
    };
  }

  if (targetInput.mirror && targetInput.edge && partialFixes.length === 1) {
    const only = partialFixes[0];
    const otherRule = only.rule === 'mirror' ? 'edge' : 'mirror';
    const other = otherRule === 'mirror' ? 'mirror shaping' : 'exact-edge widening';
    const fixed = only.rule === 'mirror' ? 'mirror shaping' : 'exact-edge widening';
    const reason = targetRow.checks[otherRule].verdict === 'pass'
      ? `No single swap satisfies both enabled rules. Moving increase ${only.fromPosition} to ${only.toPosition} fixes ${fixed}, but breaks ${other} (which currently passes).`
      : `No single swap satisfies both enabled rules. Moving increase ${only.fromPosition} to ${only.toPosition} fixes ${fixed} alone, but no single move satisfies ${other}.`;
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
    ? `No single increase swap on the ${preserve === 'left' ? 'right' : 'left'} side satisfies every enabled check on row ${rowNumber}.`
    : `No single increase swap satisfies every enabled check on row ${rowNumber}.`;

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
