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
  const fromIdx = fromOp.instruction - 1;
  const toIdx = toOp.instruction - 1;
  stitches[fromIdx] = 'sc';
  stitches[toIdx] = 'inc';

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
        }
      }
    }
  }

  // If the edited row introduces a stopping error downstream, record it as a regression.
  if (after.stopped && (!before.stopped || after.stopped.row !== before.stopped.row || after.stopped.code !== before.stopped.code)) {
    regressions.push({
      row: after.stopped.row,
      rule: after.stopped.rule,
      kind: 'stopped',
      message: after.stopped.message,
      positions: after.stopped.positions,
    });
  }

  // Deduplicate loss vs mirror-unavailable order by sorting by row, placing marker loss first.
  const kindOrder: Record<Regression['kind'], number> = { stopped: 0, loss: 1, fail: 2, unavailable: 3 };
  regressions.sort((a, b) => a.row - b.row || kindOrder[a.kind] - kindOrder[b.kind]);

  return { markerChanges, checkChanges, newDownstreamFindings, regressions, unchangedFindings };
}

function summarizeRegressions(regressions: Regression[]): string {
  const first = regressions[0];
  if (!first) return 'A downstream regression blocks this edit.';
  if (first.kind === 'loss') {
    return `Blocked: row ${first.row} loses the marker (${first.message})`;
  }
  if (first.kind === 'stopped') {
    return `Blocked: row ${first.row} stops tracing (${first.message})`;
  }
  const label = first.rule === 'mirror' ? 'mirror shaping' : first.rule === 'edge' ? 'exact-edge widening' : 'count';
  return `Blocked: row ${first.row} ${label} changes from ${first.beforeVerdict} to ${first.afterVerdict}.`;
}

function isOnEditableSide(position: number, gap: number, preserve: Side): boolean {
  return preserve === 'left' ? position > gap : position <= gap;
}

/**
 * Generates and replays single-increase swaps for the target row.
 * When mirror shaping is active, both endpoints stay on the editable side of the marker.
 * When only exact-edge widening is active, cross-gap swaps are allowed if needed so the
 * single valid edge repair is still discovered and replayed against downstream markers.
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
    };
  }

  if (targetInput.mirror && (targetRow.trace.inputGap === null || targetRow.trace.lostBy)) {
    return {
      row: rowNumber,
      preserve,
      status: 'unavailable',
      canApply: false,
      reason: targetRow.checks.mirror.message,
      conflictingFindings,
      partialFixes: [],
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
    };
  }

  const { inputWidth, inputGap, operations } = targetRow.trace;
  const singleOps = operations.filter(op => op.stitch !== 'dec');
  const incPositions = singleOps.filter(op => op.stitch === 'inc').map(op => op.inputs[0]);
  const scPositions = singleOps.filter(op => op.stitch === 'sc').map(op => op.inputs[0]);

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

  // Prefer smaller moves deterministically.
  pairs.sort((a, b) => Math.abs(a.to - a.from) - Math.abs(b.to - b.from) || a.from - b.from || a.to - b.to);

  const validCandidates: RepairCandidate[] = [];
  const partialFixes: PartialRuleFix[] = [];
  const seenPartial = new Set<string>();

  const expectedCount = targetRow.trace.outputWidth;
  for (const { from, to, crossedGap } of pairs) {
    const swapped = buildSwappedText(targetRow, from, to);
    const proposedPattern = buildProposedPattern(pattern, rowIndex, swapped.text);
    const after = checkPattern(proposedPattern);
    const afterRow = after.rows[rowIndex];
    if (!afterRow) continue;

    // Record partial fixes only for rules that currently fail on the original row.
    for (const rule of ['mirror', 'edge'] as const) {
      if (!targetInput[rule]) continue;
      if (targetRow.checks[rule].verdict !== 'fail') continue;
      if (afterRow.checks[rule].verdict === 'pass' && !seenPartial.has(rule)) {
        seenPartial.add(rule);
        partialFixes.push({ rule, fromPosition: from, toPosition: to, proposedText: swapped.text });
      }
    }

    if (!localRulesPass(afterRow, expectedCount)) continue;
    const diff = compareReports(before, after, rowNumber);
    validCandidates.push({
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
    });
  }

  const safe = validCandidates.find(c => c.regressions.length === 0);
  if (safe) {
    const dir = rowDirection(pattern.direction, rowIndex) === 'ltr' ? 'left to right' : 'right to left';
    return {
      row: rowNumber,
      preserve,
      status: 'safe',
      canApply: true,
      reason: `Safe to apply: moving increase from physical stitch ${safe.move.fromPosition} to ${safe.move.toPosition} (${dir} instruction ${safe.move.fromInstruction} to ${safe.move.newToInstruction}) passes all enabled checks on row ${rowNumber} with count ${expectedCount} and introduces no downstream regression.`,
      candidate: safe,
      conflictingFindings,
      partialFixes,
    };
  }

  const blocked = validCandidates[0];
  if (blocked) {
    return {
      row: rowNumber,
      preserve,
      status: 'blocked',
      canApply: false,
      reason: summarizeRegressions(blocked.regressions),
      candidate: blocked,
      conflictingFindings,
      partialFixes,
    };
  }

  // Build an explicit conflict explanation when separate single moves fix separate rules.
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
  };
}
