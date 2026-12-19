import { checkPattern } from './check';
import { clonePattern } from './examples';
import type { CheckName, Finding, PatternInput, Report, Verdict } from './model';
import { parseMarkers } from './parse';
import { ALL_CHECKS, compareReports } from './repair-diff';

export interface ReplacementPreviewTarget {
  row: number;
  gap: string;
}

export interface ReplacementCheckResult {
  row: number;
  rule: CheckName;
  before: Verdict;
  after: Verdict;
  message: string;
}

export type ReplacementPreview =
  | {
      status: 'error';
      row: number;
      gap: string;
      message: string;
    }
  | {
      status: 'ready';
      row: number;
      normalizedGap: string;
      earlierLosses: Finding[];
      newlyAvailable: ReplacementCheckResult[];
      laterChanges: ReplacementCheckResult[];
      laterLosses: Finding[];
      stopped?: Finding;
    };

export function previewMarkerReplacement(
  pattern: PatternInput,
  baseReport: Report,
  target: ReplacementPreviewTarget,
): ReplacementPreview {
  const { row, gap } = target;
  if (!Number.isInteger(row) || row < 1 || row > baseReport.rows.length) {
    return { status: 'error', row, gap, message: 'Choose a traced row before previewing a replacement marker.' };
  }
  const baseRow = baseReport.rows[row - 1];
  const width = baseRow.trace.inputWidth;
  if (width < 2) {
    return { status: 'error', row, gap, message: `Row ${row} has only 1 input stitch, so no interior replacement gap exists.` };
  }
  const parsed = parseMarkers(gap, width);
  if (parsed === null || parsed.length === 0) {
    return {
      status: 'error',
      row,
      gap,
      message: `Enter unique replacement gap(s) from 1 to ${width - 1} (for example, ${Math.min(width - 1, Math.max(1, width - 1))}).`,
    };
  }

  const normalizedGap = parsed.join(', ');
  const candidate = clonePattern(pattern);
  candidate.rows[row - 1].replacement = normalizedGap;
  const afterReport = checkPattern(candidate);

  const earlierLosses: Finding[] = [];
  for (const r of baseReport.rows) {
    if (r.number >= row) break;
    for (const f of r.findings) {
      if (f.kind === 'loss') earlierLosses.push(f);
    }
  }

  const newlyAvailable: ReplacementCheckResult[] = [];
  const laterChanges: ReplacementCheckResult[] = [];
  const maxRows = Math.min(baseReport.rows.length, afterReport.rows.length);
  for (let i = row - 1; i < maxRows; i++) {
    const beforeR = baseReport.rows[i];
    const afterR = afterReport.rows[i];
    for (const rule of ALL_CHECKS) {
      const b = beforeR.checks[rule];
      const a = afterR.checks[rule];
      if (b.verdict === a.verdict) continue;
      const entry: ReplacementCheckResult = {
        row: afterR.number,
        rule,
        before: b.verdict,
        after: a.verdict,
        message: a.message,
      };
      if (b.verdict === 'unavailable' && a.verdict !== 'unavailable') {
        newlyAvailable.push(entry);
      } else {
        laterChanges.push(entry);
      }
    }
  }

  const diff = compareReports(baseReport, afterReport, row);
  const laterLosses = diff.newDownstreamFindings.filter(f => f.kind === 'loss')
    .concat(
      afterReport.rows[row - 1]?.findings.filter(f => (
        f.kind === 'loss' && diff.regressions.some(reg => reg.kind === 'loss' && reg.row === row)
      )) ?? [],
    );

  return {
    status: 'ready',
    row,
    normalizedGap,
    earlierLosses,
    newlyAvailable,
    laterChanges,
    laterLosses,
    stopped: afterReport.stopped,
  };
}
