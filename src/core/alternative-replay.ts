import { compareBaseline, pinBaseline } from './baseline';
import { checkPattern } from './check';
import { clonePattern } from './examples';
import type { CheckedRow, Finding, PatternInput, Report, RowTrace } from './model';
import { MAX_STITCHES } from './model';
import { boundedInteger, parseMarkers } from './parse';
import type { PlacementAlternative, PlacementAlternativesResult } from './placement-alternatives';
import type { CheckChange, MarkerChange, Regression } from './repair';
import { compareReports } from './repair-diff';
import {
  MAX_WITNESS_FILE_BYTES,
  buildFocusedWitnessCase,
  serializeWitnessCase,
} from './witness-file';

export interface MarkerOrigin {
  row: number;
  gap: number;
}

export interface ReplayedConsequence {
  regression: Regression;
  finding: Finding | null;
  candidateRow: CheckedRow | null;
  previousGap: number | null;
  candidateGap: number | null;
}

export interface ShiftedMarkerSummary {
  row: number;
  field: 'inputGap' | 'outputGap';
  before: number | null;
  after: number | null;
  label?: string;
}

export type AlternativeReplayOutcome =
  | {
      status: 'unavailable';
      alternative: PlacementAlternative;
      targetRow: number;
      reason: string;
      stoppedRow: number | null;
      candidatePattern: PatternInput;
      candidateReport: Report;
    }
  | {
      status: 'no-regression' | 'regression';
      alternative: PlacementAlternative;
      targetRow: number;
      candidatePattern: PatternInput;
      candidateReport: Report;
      localRow: CheckedRow;
      rowCountsBefore: number[];
      rowCountsAfter: number[];
      markerChanges: MarkerChange[];
      shiftedMarkers: ShiftedMarkerSummary[];
      checkChanges: CheckChange[];
      newRegressions: Regression[];
      newFindings: Finding[];
      preExistingFindings: Finding[];
      firstConsequence: ReplayedConsequence | null;
      scope: string;
    };

export type AlternativeWitnessResult =
  | { json: string; filename: string; focused: boolean; throughRow: number; omittedRows: number }
  | { error: string };

/**
 * Reconstructs each traced row's input marker origins using the same placement order as `checkPattern`.
 */
function computeRowInputOrigins(pattern: PatternInput, report: Report): MarkerOrigin[][] {
  const result: MarkerOrigin[][] = [];
  const width = boundedInteger(pattern.width, MAX_STITCHES);
  if (width === null) return result;
  let gaps = parseMarkers(pattern.marker, width) ?? [];
  let origins: MarkerOrigin[] = gaps.map(gap => ({ row: 0, gap }));

  for (let i = 0; i < report.rows.length; i++) {
    const input = pattern.rows[i];
    const row = report.rows[i];
    if (input?.replacement.trim()) {
      const replacement = parseMarkers(input.replacement, row.trace.inputWidth);
      if (replacement && replacement.length > 0) {
        gaps = replacement;
        origins = replacement.map(gap => ({ row: row.number, gap }));
      }
    }
    result.push([...origins]);
    if (row.trace.lostGaps.length) {
      const lost = new Set(row.trace.lostGaps.map(loss => loss.gap));
      origins = origins.filter((_, idx) => !lost.has(gaps[idx]));
    }
    gaps = row.trace.outputGaps;
  }
  return result;
}

function gapAtOrigin(row: CheckedRow | undefined, origins: MarkerOrigin[] | undefined, target: MarkerOrigin): number | null {
  if (!row || !origins) return null;
  const idx = origins.findIndex(origin => origin.row === target.row && origin.gap === target.gap);
  if (idx === -1) return null;
  return row.trace.inputGaps[idx] ?? null;
}

function findMatchingFinding(row: CheckedRow | undefined, regression: Regression): Finding | null {
  if (!row) return null;
  return row.findings.find(f => {
    if (f.rule !== regression.rule || f.kind !== regression.kind) return false;
    if (regression.positions?.length) {
      const rp = [...regression.positions].sort((a, b) => a - b).join(',');
      const fp = f.positions ? [...f.positions].sort((a, b) => a - b).join(',') : '';
      if (rp !== fp) return false;
    }
    return f.message === regression.message;
  }) ?? row.findings.find(f => f.rule === regression.rule && f.kind === regression.kind) ?? null;
}

function isConsumedChange(change: MarkerChange, regressions: Regression[]): boolean {
  if (!regressions.some(reg => reg.kind === 'loss' && reg.row === change.row && change.field === 'outputGap')) {
    return false;
  }
  return change.after === null || Boolean(change.label?.includes('→ none'));
}

function buildReplayScope(pattern: PatternInput, targetRow: number): string {
  const total = pattern.rows.length;
  const rowsLabel = total === 1 ? 'row 1 only' : `rows 1–${total}`;
  return `Replayed ${rowsLabel} under declared rules (replacing row ${targetRow} text only). A locally passing placement does not guarantee downstream safety outside this excerpt.`;
}

/**
 * Replays one locally passing alternative across the full entered excerpt without mutating the draft.
 * Reuses `checkPattern` and `compareReports` so all verdicts and marker origins match production rules.
 */
export function replayAlternativePlacement(
  pattern: PatternInput,
  baseReport: Report,
  targetRowNumber: number,
  alternative: PlacementAlternative,
): AlternativeReplayOutcome {
  const rowIndex = targetRowNumber - 1;
  const candidatePattern = clonePattern(pattern);
  if (!candidatePattern.rows[rowIndex]) {
    return {
      status: 'unavailable',
      alternative,
      targetRow: targetRowNumber,
      reason: `Row ${targetRowNumber} does not exist in the current excerpt.`,
      stoppedRow: null,
      candidatePattern,
      candidateReport: { rows: [] },
    };
  }

  candidatePattern.rows[rowIndex].text = alternative.text;
  const candidateReport = checkPattern(candidatePattern);

  if (baseReport.stopped) {
    const loc = baseReport.stopped.row > 0 ? `row ${baseReport.stopped.row}` : 'foundation setup';
    return {
      status: 'unavailable',
      alternative,
      targetRow: targetRowNumber,
      reason: `Replay unavailable because the current excerpt stops at ${loc}: ${baseReport.stopped.message}`,
      stoppedRow: baseReport.stopped.row > 0 ? baseReport.stopped.row : null,
      candidatePattern,
      candidateReport,
    };
  }
  if (candidateReport.stopped) {
    const loc = candidateReport.stopped.row > 0 ? `row ${candidateReport.stopped.row}` : 'foundation setup';
    return {
      status: 'unavailable',
      alternative,
      targetRow: targetRowNumber,
      reason: `Replay unavailable because the candidate stops at ${loc}: ${candidateReport.stopped.message}`,
      stoppedRow: candidateReport.stopped.row > 0 ? candidateReport.stopped.row : null,
      candidatePattern,
      candidateReport,
    };
  }

  const localRow = candidateReport.rows[rowIndex];
  if (!localRow) {
    return {
      status: 'unavailable',
      alternative,
      targetRow: targetRowNumber,
      reason: `Candidate row ${targetRowNumber} could not be traced.`,
      stoppedRow: targetRowNumber,
      candidatePattern,
      candidateReport,
    };
  }

  const diff = compareReports(baseReport, candidateReport, targetRowNumber);
  const shiftedMarkers: ShiftedMarkerSummary[] = diff.markerChanges
    .filter(change => !isConsumedChange(change, diff.regressions))
    .map(change => ({
      row: change.row,
      field: change.field,
      before: change.before,
      after: change.after,
      label: change.label,
    }));

  let firstConsequence: ReplayedConsequence | null = null;
  if (diff.regressions.length > 0) {
    const regression = diff.regressions[0];
    const candidateRow = candidateReport.rows[regression.row - 1] ?? null;
    const baseRow = baseReport.rows[regression.row - 1];
    const finding = findMatchingFinding(candidateRow ?? undefined, regression);
    let previousGap: number | null = null;
    let candidateGap: number | null = null;

    if (finding?.kind === 'loss' && finding.markerOrigin && candidateRow) {
      const baseOrigins = computeRowInputOrigins(pattern, baseReport);
      const candOrigins = computeRowInputOrigins(candidatePattern, candidateReport);
      previousGap = gapAtOrigin(baseRow, baseOrigins[regression.row - 1], finding.markerOrigin);
      candidateGap = gapAtOrigin(candidateRow, candOrigins[regression.row - 1], finding.markerOrigin);
    }

    firstConsequence = {
      regression,
      finding,
      candidateRow,
      previousGap,
      candidateGap,
    };
  }

  return {
    status: diff.regressions.length > 0 ? 'regression' : 'no-regression',
    alternative,
    targetRow: targetRowNumber,
    candidatePattern,
    candidateReport,
    localRow,
    rowCountsBefore: baseReport.rows.map(r => r.trace.outputWidth),
    rowCountsAfter: candidateReport.rows.map(r => r.trace.outputWidth),
    markerChanges: diff.markerChanges,
    shiftedMarkers,
    checkChanges: diff.checkChanges,
    newRegressions: diff.regressions,
    newFindings: diff.newDownstreamFindings,
    preExistingFindings: diff.unchangedFindings,
    firstConsequence,
    scope: buildReplayScope(pattern, targetRowNumber),
  };
}

export function replayAllPassingAlternatives(
  pattern: PatternInput,
  baseReport: Report,
  result: PlacementAlternativesResult,
): AlternativeReplayOutcome[] {
  if (result.status !== 'ready') return [];
  return result.alternatives.map(alt => replayAlternativePlacement(pattern, baseReport, result.row, alt));
}

export function getLostOperation(trace: RowTrace, positions: number[] | undefined) {
  if (!positions?.length) return undefined;
  const key = [...positions].sort((a, b) => a - b).join(',');
  return trace.operations.find(op => [...op.inputs].sort((a, b) => a - b).join(',') === key);
}

/**
 * Serializes a replayed regression into the existing `pattern-witness-case` v1 format.
 * Uses focused prefix trimming when later rows follow the first consequence.
 */
export function buildAlternativeWitness(
  basePattern: PatternInput,
  outcome: AlternativeReplayOutcome,
): AlternativeWitnessResult {
  if (outcome.status !== 'regression' || !outcome.firstConsequence) {
    return { error: 'Only a replayed downstream regression can be exported as a witness case.' };
  }
  const snapshot = pinBaseline(basePattern);
  if (!snapshot) {
    return { error: 'Current draft could not be pinned as a witness baseline.' };
  }
  const comparison = compareBaseline(snapshot, outcome.candidatePattern, outcome.candidateReport);
  if (comparison.status !== 'compared' || !comparison.firstRegression) {
    return { error: 'Replayed consequence could not be verified as a witness comparison.' };
  }

  const posSlug = outcome.alternative.positions.join('-');
  const throughRow = comparison.firstRegression.row;
  const totalRows = outcome.candidatePattern.rows.length;
  if (totalRows > throughRow) {
    const focused = buildFocusedWitnessCase(basePattern, outcome.candidatePattern, comparison);
    if ('error' in focused) return focused;
    return {
      json: focused.json,
      filename: `pattern-witness-alt-r${outcome.targetRow}-${posSlug}-focused-r1-${focused.throughRow}.json`,
      focused: true,
      throughRow: focused.throughRow,
      omittedRows: focused.omittedRows,
    };
  }

  const json = serializeWitnessCase(basePattern, outcome.candidatePattern);
  if (new TextEncoder().encode(json).length > MAX_WITNESS_FILE_BYTES) {
    return { error: 'Witness case exceeds the 256 KiB limit.' };
  }
  return {
    json,
    filename: `pattern-witness-alt-r${outcome.targetRow}-${posSlug}-witness.json`,
    focused: false,
    throughRow: totalRows,
    omittedRows: 0,
  };
}
