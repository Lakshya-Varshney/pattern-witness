import { checkPattern } from './check';
import { clonePattern } from './examples';
import type { CheckedRow, Finding, PatternInput, Report, Stitch } from './model';
import { compareReports } from './repair-diff';
import type { CheckChange, MarkerChange, Regression } from './repair';

export interface BaselineSnapshot {
  pattern: PatternInput;
  report: Report;
}

export interface ShapingFootprint {
  stitch: Exclude<Stitch, 'sc'>;
  positions: number[];
  instruction: number;
  token: string;
}

export interface PlacementDiff {
  row: number;
  removed: ShapingFootprint[];
  added: ShapingFootprint[];
}

interface ComparedRow {
  number: number;
  edited: boolean;
  beforeCount: number;
  afterCount: number;
  markerChanges: MarkerChange[];
  checkChanges: CheckChange[];
  regressions: Regression[];
  placementDiff?: PlacementDiff;
}

function shapingFootprints(row: CheckedRow): Map<string, ShapingFootprint> {
  const map = new Map<string, ShapingFootprint>();
  for (const op of row.trace.operations) {
    if (op.stitch === 'sc') continue;
    const positions = [...op.inputs].sort((a, b) => a - b);
    const key = `${op.stitch}:${positions.join(',')}`;
    map.set(key, {
      stitch: op.stitch,
      positions,
      instruction: op.instruction,
      token: op.source.token,
    });
  }
  return map;
}

function computePlacementDiff(beforeRow: CheckedRow, afterRow: CheckedRow): PlacementDiff | undefined {
  const before = shapingFootprints(beforeRow);
  const after = shapingFootprints(afterRow);
  const removed: ShapingFootprint[] = [];
  const added: ShapingFootprint[] = [];
  for (const [key, item] of before) {
    if (!after.has(key)) removed.push(item);
  }
  for (const [key, item] of after) {
    if (!before.has(key)) added.push(item);
  }
  if (!removed.length && !added.length) return undefined;
  removed.sort((a, b) => a.positions[0] - b.positions[0]);
  added.sort((a, b) => a.positions[0] - b.positions[0]);
  return { row: afterRow.number, removed, added };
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
    regressions: diff.regressions.filter(regression => regression.row === row.number),
    placementDiff: computePlacementDiff(baseline.report.rows[index], row),
  }));
  const firstRegression = diff.regressions[0];
  const row = firstRegression ? report.rows[firstRegression.row - 1] : undefined;
  const finding = row && diff.newDownstreamFindings.find(item => (
    item.row === row.number && item.rule === firstRegression?.rule && item.kind === firstRegression.kind
  ));

  return {
    status: 'compared',
    rows: rows.filter(row => row.edited || row.beforeCount !== row.afterCount
      || row.markerChanges.length || row.checkChanges.length || row.placementDiff
      || row.regressions.length),
    allCountsMatch: rows.every(row => row.beforeCount === row.afterCount),
    firstRegression,
    firstFinding: finding && row ? { row: row.number, index: row.findings.indexOf(finding), finding } : undefined,
  };
}
