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
} from './model';
import { ALL_CHECKS, CHECK_LABELS, compareReports, summarizeRegressions } from './repair-diff';
import { buildMovedDecText, buildSwappedIncText, isOnEditableSide, swapSatisfiesEdge, swapSatisfiesMirror, swapSatisfiesSingleEdge } from './repair-operations';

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
