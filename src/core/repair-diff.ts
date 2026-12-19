import type { Check, CheckName, Finding, Report, Rule } from './model';
import type { CheckChange, MarkerChange, Regression, RepairCandidate, SwapMove } from './repair';

export const ALL_CHECKS: readonly CheckName[] = ['count', 'mirror', 'edge', 'edgeDec', 'singleEdge'];
export const CHECK_LABELS: Record<CheckName, string> = {
  count: 'count',
  mirror: 'mirror shaping',
  edge: 'exact-edge widening',
  edgeDec: 'exact-edge narrowing',
  singleEdge: 'single-edge widening',
};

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

export function compareReports(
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
        label: bIn !== aIn && (beforeRow.trace.inputGaps.length > 1 || afterRow.trace.inputGaps.length > 1
          || (beforeRow.trace.inputGap === null && afterRow.trace.inputGap === null))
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
        label: bOut !== aOut && (beforeRow.trace.outputGaps.length > 1 || afterRow.trace.outputGaps.length > 1
          || (beforeRow.trace.outputGap === null && afterRow.trace.outputGap === null))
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

export function summarizeRegressions(regressions: Regression[], move: SwapMove, dirLabel: string): string {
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
