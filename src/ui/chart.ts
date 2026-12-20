import type { StitchLineage } from '../core/lineage';
import type { CheckedRow, PatternInput, Report, Verdict } from '../core/model';
import { formatToken } from '../core/parse';
import type { RepairResult } from '../core/repair';
import { renderFabricRowHtml, type Selection } from './diagram';
import { esc } from './escape';

const VERDICT_SYMBOL: Record<Verdict, string> = {
  pass: '✓',
  fail: '✕',
  unavailable: '!',
  unchecked: '—',
};

function renderRulePill(label: string, verdict: Verdict): string {
  return `<span class="badge badge-${verdict}">${VERDICT_SYMBOL[verdict]} ${esc(label)}: ${esc(verdict)}</span>`;
}

function renderStoppedChartNotice(report: Report): string {
  if (!report.stopped) return '';
  const s = report.stopped;
  const loc = s.row > 0 ? `Row ${s.row}` : 'Foundation setup';
  const token = s.source ? ` · token “${esc(formatToken(s.source.token))}”` : '';
  return `
    <div class="stopped-banner chart-stopped" role="alert">
      <strong>Tracing stopped at ${loc}${token}</strong>
      ${esc(s.message)}
    </div>
  `;
}

export function renderChartStageHtml(
  pattern: PatternInput,
  report: Report,
  activeRowIndex: number,
  selection: Selection | null,
  repair: RepairResult | null,
  lineage: StitchLineage | null,
  missingPositions: number[] = [],
): string {
  const totalRows = pattern.rows.length;
  const safeIndex = Math.min(Math.max(0, activeRowIndex), Math.max(0, totalRows - 1));
  const rowNumber = safeIndex + 1;
  const row: CheckedRow | undefined = report.rows[safeIndex];
  const rowInput = pattern.rows[safeIndex];

  const prevDisabled = safeIndex <= 0 ? 'disabled' : '';
  const nextDisabled = safeIndex >= totalRows - 1 ? 'disabled' : '';

  const navButtons = totalRows > 1
    ? `<div class="chart-row-nav" role="group" aria-label="Step between rows">
        <button type="button" class="btn btn-small" data-action="select-row" data-index="${safeIndex - 1}" ${prevDisabled} aria-label="Previous row">← Prev</button>
        <span class="chart-row-pos tabular">Row ${rowNumber} / ${totalRows}</span>
        <button type="button" class="btn btn-small" data-action="select-row" data-index="${safeIndex + 1}" ${nextDisabled} aria-label="Next row">Next →</button>
      </div>`
    : `<span class="chart-row-pos tabular">Row 1 / 1</span>`;

  if (!row) {
    return `
      <div class="panel chart-stage">
        <div class="chart-stage-head">
          <div>
            <h2 class="chart-stage-title">Physical stitch chart</h2>
            <p class="panel-note" style="margin:2px 0 0">Row ${rowNumber} could not be traced yet.</p>
          </div>
          ${navButtons}
        </div>
        ${renderStoppedChartNotice(report)}
        <p class="panel-note">Fix the input error in <strong>Edit</strong> to inspect fixed left-to-right physical stitch positions.</p>
      </div>
    `;
  }

  const lineageOps = new Set<string>();
  if (lineage) {
    for (const lr of lineage.rows) {
      for (const step of lr.steps) lineageOps.add(`${lr.row}:${step.operation.instruction}`);
    }
  }

  const quickSwitch = rowInput?.mirror && !rowInput.edge
    ? `<button type="button" class="btn btn-small" data-action="switch-rule" data-index="${safeIndex}" data-to="edge">Switch to exact-edge</button>`
    : rowInput?.edge && !rowInput.mirror
      ? `<button type="button" class="btn btn-small" data-action="switch-rule" data-index="${safeIndex}" data-to="mirror">Switch to mirror</button>`
      : '';

  const pills = [
    renderRulePill('Count', row.checks.count.verdict),
    renderRulePill('Mirror', row.checks.mirror.verdict),
    renderRulePill('Exact-edge', row.checks.edge.verdict),
    row.checks.edgeDec.verdict !== 'unchecked' ? renderRulePill('Edge dec', row.checks.edgeDec.verdict) : '',
    row.checks.singleEdge.verdict !== 'unchecked' ? renderRulePill('Single edge', row.checks.singleEdge.verdict) : '',
  ].filter(Boolean).join('');

  const missingNote = missingPositions.length
    ? `<span class="key-item"><span class="key-miss" aria-hidden="true">MISS</span> expected inc missing</span>`
    : '';

  return `
    <div class="panel chart-stage">
      <div class="chart-stage-head">
        <div class="chart-stage-heading">
          <h2 class="chart-stage-title">Physical stitch chart · Row&nbsp;${row.number}</h2>
          <p class="chart-stage-sub tabular">
            ${row.trace.inputWidth} input → <strong>${row.trace.outputWidth} output sts</strong>
            · Fixed left-to-right physical positions
          </p>
        </div>
        ${navButtons}
      </div>

      ${renderStoppedChartNotice(report)}

      <div class="chart-status-bar">
        <div class="chart-pills">${pills}</div>
        ${quickSwitch}
      </div>

      ${renderFabricRowHtml(pattern, row, selection, repair, lineageOps, { prominent: true, missingPositions })}

      <div class="chart-key" aria-label="Chart symbol key">
        <span class="key-item"><span class="key-sym">×</span> sc (1→1)</span>
        <span class="key-item"><span class="key-sym">∨</span> inc (1→2)</span>
        <span class="key-item"><span class="key-sym">∨3</span> inc3 (1→3)</span>
        <span class="key-item"><span class="key-sym">∧</span> dec (2→1)</span>
        <span class="key-item"><span class="key-marker" aria-hidden="true"></span> marker gap</span>
        <span class="key-item"><span class="key-sel" aria-hidden="true">●</span> selected</span>
        ${missingNote}
      </div>

      <p class="chart-scope-line">
        Verdicts cover only the entered excerpt and declared rule(s) with uncounted turning chains.
      </p>
    </div>
  `;
}
