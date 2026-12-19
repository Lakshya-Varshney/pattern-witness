import { checkPattern } from './check';
import { clonePattern } from './examples';
import type { Finding, PatternInput, Report } from './model';
import { compareReports } from './repair-diff';
import type { CheckChange, MarkerChange, Regression } from './repair';

export interface BaselineSnapshot {
  pattern: PatternInput;
  report: Report;
}

interface ComparedRow {
  number: number;
  edited: boolean;
  beforeCount: number;
  afterCount: number;
  markerChanges: MarkerChange[];
  checkChanges: CheckChange[];
}

export type BaselineComparison =
  | { status: 'paused'; reason: 'settings' | 'structure' }
  | { status: 'stopped'; finding: Finding }
  | {
      status: 'compared';
      rows: ComparedRow[];
      allCountsMatch: boolean;
      firstRegression: Regression | undefined;
      firstFinding?: { row: number; index: number; finding: Finding };
    };

export function pinBaseline(pattern: PatternInput): BaselineSnapshot | null {
  const report = checkPattern(pattern);
  return report.stopped ? null : { pattern: clonePattern(pattern), report };
}

function comparisonSetup(pattern: PatternInput): string {
  return JSON.stringify([
    pattern.width, pattern.marker, pattern.direction, pattern.confirmTurning,
    pattern.rows.map(row => [
      row.expected, row.replacement, row.setup, row.mirror, row.edge,
      row.edgeDec ?? false, row.singleEdge ?? 'none',
    ]),
  ]);
}

export function compareBaseline(baseline: BaselineSnapshot, draft: PatternInput, report: Report): BaselineComparison {
  if (comparisonSetup(baseline.pattern) !== comparisonSetup(draft)) return { status: 'paused', reason: 'settings' };
  if (report.stopped) return { status: 'stopped', finding: report.stopped };

  // Row zero includes findings on every actual row, even the first edited row.
  const diff = compareReports(baseline.report, report, 0);
  const rows = report.rows.map((row, index) => ({
    number: row.number,
    edited: baseline.pattern.rows[index].text !== draft.rows[index].text,
    beforeCount: baseline.report.rows[index].trace.outputWidth,
    afterCount: row.trace.outputWidth,
    markerChanges: diff.markerChanges.filter(change => change.row === row.number),
    checkChanges: diff.checkChanges.filter(change => change.row === row.number),
  }));
  const firstRegression = diff.regressions[0];
  const row = firstRegression ? report.rows[firstRegression.row - 1] : undefined;
  const finding = row && diff.newDownstreamFindings.find(item => (
    item.row === row.number && item.rule === firstRegression?.rule && item.kind === firstRegression.kind
  ));

  return {
    status: 'compared',
    rows: rows.filter(row => row.edited || row.beforeCount !== row.afterCount
      || row.markerChanges.length || row.checkChanges.length || diff.regressions.some(item => item.row === row.number)),
    allCountsMatch: rows.every(row => row.beforeCount === row.afterCount),
    firstRegression,
    firstFinding: finding && row ? { row: row.number, index: row.findings.indexOf(finding), finding } : undefined,
  };
}
