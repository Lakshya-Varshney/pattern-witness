import type { AlternativeReplayOutcome } from '../core/alternative-replay';
import type { StitchLineage } from '../core/lineage';
import type { CheckedRow, PatternInput, Report, Stitch, Verdict } from '../core/model';
import { formatToken } from '../core/parse';
import type { PlacementAlternative } from '../core/placement-alternatives';
import type { RepairResult } from '../core/repair';
import { renderFabricRowHtml, type Selection } from './diagram';
import { dirLabel, esc } from './escape';

export interface ChartAlternativePreview {
  row: number;
  alternative: PlacementAlternative;
  replay?: AlternativeReplayOutcome;
  consequenceFocused?: boolean;
  standalone?: boolean;
}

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

const STITCH_SYMBOL: Record<Stitch, string> = {
  sc: '×',
  inc: '∨',
  inc3: '∨3',
  dec: '∧',
};

function renderAlternativeChartPreviewHtml(preview: ChartAlternativePreview): string {
  const { row, alternative: alt } = preview;
  const altRow = alt.checkedRow;
  const opsPhysical = [...altRow.trace.operations].sort((a, b) => a.inputs[0] - b.inputs[0]);
  const gapSet = new Set(altRow.trace.inputGaps);
  const addedSet = new Set(alt.changedPositions.added);
  const removedSet = new Set(alt.changedPositions.removed);

  let cells = '';
  for (const op of opsPhysical) {
    const pos = op.inputs[0];
    const isAdded = addedSet.has(pos);
    const isRemoved = removedSet.has(pos);
    const classes = [
      'fabric-cell',
      'fabric-cell-lg',
      `stitch-${op.stitch}`,
      isAdded ? 'swap-to' : '',
      isRemoved ? 'swap-from' : '',
    ].filter(Boolean).join(' ');
    const flag = isAdded
      ? '<span class="cell-flag cell-flag-alt">NEW</span>'
      : isRemoved
        ? '<span class="cell-flag cell-flag-old">WAS</span>'
        : '';
    const outLabel = op.outputs.length === 2 ? '→2' : '';
    cells += `
      <div class="${classes}" title="Preview physical #${pos}: ${op.stitch}">
        ${flag}
        <div class="fabric-pos">#${pos}</div>
        <div class="fabric-sym">${STITCH_SYMBOL[op.stitch]}</div>
        <div class="fabric-label">${op.stitch}${outLabel}</div>
      </div>
    `;
    if (gapSet.has(pos)) {
      cells += `<div class="gap-divider" data-gap="gap ${pos}" aria-label="Marker after stitch ${pos}"></div>`;
    }
  }

  const tokensHtml = alt.text.split(' ').map(token => `<span class="token-chip">${esc(token)}</span>`).join('');
  const pills = [
    renderRulePill('Count', altRow.checks.count.verdict),
    renderRulePill('Mirror', altRow.checks.mirror.verdict),
    renderRulePill('Exact-edge', altRow.checks.edge.verdict),
  ].join('');
  const rem = alt.changedPositions.removed.map(p => `#${p}`).join(', ') || 'none';
  const add = alt.changedPositions.added.map(p => `#${p}`).join(', ') || 'none';

  let downstreamHtml = '';
  const fc = preview.replay?.status === 'regression' ? preview.replay.firstConsequence : null;
  if (preview.consequenceFocused && preview.replay?.status === 'regression' && fc?.candidateRow && fc.finding?.operation) {
    const op = fc.finding.operation;
    const sortedPos = [...op.inputs].sort((a, b) => a - b);
    const candSelection: Selection = {
      row: fc.candidateRow.number,
      positions: sortedPos,
      instruction: op.instruction,
      source: 'finding',
    };
    const originText = fc.finding.markerOrigin
      ? ` · origin ${fc.finding.markerOrigin.row === 0 ? `foundation gap ${fc.finding.markerOrigin.gap}` : `row ${fc.finding.markerOrigin.row} gap ${fc.finding.markerOrigin.gap}`}`
      : '';
    const gapText = fc.previousGap !== null && fc.candidateGap !== null
      ? ` · gap ${fc.previousGap} → ${fc.candidateGap}`
      : '';
    downstreamHtml = `
      <div class="alt-downstream-preview" data-alt-downstream-row="${fc.candidateRow.number}">
        <div class="alt-preview-banner alt-downstream-banner" role="status">
          Candidate downstream Row ${fc.candidateRow.number} — token <code>${esc(formatToken(op.source.token))}</code> (instr #${op.instruction}), physical ${sortedPos.join('–')}${esc(originText)}${esc(gapText)}
        </div>
        ${renderFabricRowHtml(preview.replay.candidatePattern, fc.candidateRow, candSelection, null, new Set(), { prominent: false })}
      </div>
    `;
  }

  return `
    <div class="alt-chart-preview" data-alt-chart-preview="${alt.positions.join(',')}" role="region" aria-label="Read-only alternative placement preview">
      <div class="alt-preview-banner" role="status">
        ${preview.replay
          ? 'Read-only excerpt replay. The draft, baseline, and undo stack are unchanged.'
          : 'Read-only preview — draft, baseline, and undo stack unchanged; not a safe repair or downstream check'}
      </div>
      <div class="diagram-row diagram-row-stage alt-diagram-row">
        <div class="diagram-row-head">
          <div>
            <strong>Preview Row ${row} [${alt.positions[0]}, ${alt.positions[1]}]</strong>
            <span class="dir-pill">${dirLabel(altRow.trace.direction)}</span>
            <span class="panel-note tabular">In: ${altRow.trace.inputWidth} → Out: <strong>${altRow.trace.outputWidth}</strong></span>
          </div>
          <div class="tabular panel-note" style="margin:0">Changed: ${esc(rem)} → ${esc(add)}</div>
        </div>
        <div class="chart-pills" style="margin-bottom:8px">${pills}</div>
        <div class="diagram-scroll">
          <div class="fabric-strip fabric-strip-lg" role="group" aria-label="Preview Row ${row} physical fabric order">
            ${cells}
          </div>
        </div>
        <div class="written-tokens">
          <span class="written-tokens-label">Preview written (${dirLabel(altRow.trace.direction)}):</span>
          ${tokensHtml}
        </div>
      </div>
      ${downstreamHtml}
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
  alternativePreview: ChartAlternativePreview | null = null,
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
        ${alternativePreview?.standalone ? renderAlternativeChartPreviewHtml(alternativePreview) : ''}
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

      ${alternativePreview && (alternativePreview.standalone || alternativePreview.row === row.number) ? renderAlternativeChartPreviewHtml(alternativePreview) : ''}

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
