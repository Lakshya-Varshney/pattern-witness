import type { BaselineComparison, BaselineSnapshot, PlacementDiff } from '../core/baseline';
import type { CheckedRow, Report, Stitch } from '../core/model';
import { formatToken } from '../core/parse';
import type { Selection } from './diagram';
import { dirLabel, esc } from './escape';

const MINI_SYM: Record<Stitch, string> = {
  sc: '×',
  inc: '∨',
  inc3: '∨3',
  dec: '∧',
};

function renderRulerLane(
  label: string,
  row: CheckedRow,
  highlightKeys: Set<string>,
  highlightKind: 'review' | 'removed' | 'loss',
  interactive: boolean,
  selection: Selection | null,
): string {
  const ops = [...row.trace.operations].sort((a, b) => a.inputs[0] - b.inputs[0]);
  const gaps = new Set(row.trace.inputGaps);
  const lostOps = new Set(row.trace.lostGaps.map(l => l.operation.instruction));

  let cells = '';
  for (const op of ops) {
    const inputs = [...op.inputs].sort((a, b) => a - b);
    const minPos = inputs[0];
    const maxPos = inputs[inputs.length - 1];
    const key = `${op.stitch}:${inputs.join(',')}`;
    const isLost = highlightKind === 'loss' && lostOps.has(op.instruction);
    const isDiff = highlightKeys.has(key);
    const isSelected = interactive && selection?.row === row.number && selection.instruction === op.instruction;

    const cls = [
      'ruler-cell',
      inputs.length === 2 ? 'span-2' : '',
      op.stitch !== 'sc' ? `ruler-${op.stitch}` : '',
      isLost ? 'ruler-loss' : isDiff ? (highlightKind === 'removed' ? 'ruler-removed' : 'ruler-review') : '',
      isSelected ? 'ruler-selected' : '',
    ].filter(Boolean).join(' ');

    const posText = inputs.length === 2 ? `${minPos}–${maxPos}` : `${minPos}`;
    const tag = isLost ? ' ▲' : isDiff ? (highlightKind === 'removed' ? ' −' : ' +') : '';
    const inner = `<span class="ruler-pos">#${posText}</span><span class="ruler-op">${MINI_SYM[op.stitch]}${tag}</span>`;

    if (interactive) {
      cells += `<button type="button" class="${cls}" data-action="select-cell" data-row="${row.number}" data-instruction="${op.instruction}" data-positions="${inputs.join(',')}" aria-pressed="${isSelected}" title="Row ${row.number} physical ${posText}: ${op.stitch} (${esc(formatToken(op.source.token))} #${op.instruction})">${inner}</button>`;
    } else {
      cells += `<span class="${cls}" title="Baseline physical ${posText}: ${op.stitch}">${inner}</span>`;
    }

    if (gaps.has(maxPos)) {
      cells += `<span class="ruler-gap" aria-label="Marker after stitch ${maxPos}">◆${maxPos}</span>`;
    }
  }

  const outText = row.trace.outputGaps.length ? `out ◆${row.trace.outputGaps.join(',')}` : 'out none';
  const lostText = row.trace.lostGaps.length
    ? ` · <span class="ruler-lost-pill">▲ LOST ${row.trace.lostGaps.map(l => l.gap).join(',')}</span>`
    : '';
  return `
    <div class="ruler-lane">
      <span class="ruler-lane-label">${label}</span>
      <div class="ruler-scroll">
        <div class="ruler-strip">${cells}<span class="ruler-meta tabular">${row.trace.outputWidth} sts · ${outText}${lostText}</span></div>
      </div>
    </div>
  `;
}

function diffKeySet(items: PlacementDiff['removed'] | undefined): Set<string> {
  return new Set((items ?? []).map(it => `${it.stitch}:${it.positions.join(',')}`));
}

/**
 * Renders aligned before/after physical rulers for every changed row in a completed baseline comparison.
 * Separates author-review placement changes from newly failing/unavailable checks and marker losses.
 */
export function renderAlignedRulerHtml(
  baseline: BaselineSnapshot,
  draftReport: Report,
  comparison: Extract<BaselineComparison, { status: 'compared' }>,
  selection: Selection | null,
): string {
  if (!comparison.rows.length) return '';

  const rowsHtml = comparison.rows.map(row => {
    const beforeRow = baseline.report.rows[row.number - 1];
    const afterRow = draftReport.rows[row.number - 1];
    if (!beforeRow || !afterRow) return '';

    const hasRegression = row.checkChanges.some(cc => cc.after === 'fail' || cc.after === 'unavailable');
    const hasNewLoss = afterRow.trace.lostGaps.length > beforeRow.trace.lostGaps.length
      || row.markerChanges.some(mc => mc.label?.includes('lost') || mc.label?.includes('consumed'));

    const badge = hasNewLoss
      ? '<span class="badge badge-unavailable">▲ Marker consumed / unavailable</span>'
      : hasRegression
        ? '<span class="badge badge-fail">! Check regressed</span>'
        : row.placementDiff
          ? '<span class="badge badge-unchecked">↔ Placement review</span>'
          : '<span class="badge badge-unchecked">◆ Marker / count shift</span>';

    const removedKeys = diffKeySet(row.placementDiff?.removed);
    const addedKeys = diffKeySet(row.placementDiff?.added);
    const beforeOut = beforeRow.trace.outputGaps.length ? beforeRow.trace.outputGaps.join(', ') : 'none';
    const afterOut = afterRow.trace.outputGaps.length ? afterRow.trace.outputGaps.join(', ') : 'none';
    const markerSummary = beforeOut !== afterOut
      ? `Output marker: gap ${beforeOut} → gap ${afterOut}`
      : `Output marker: gap ${afterOut} (unchanged)`;

    return `
      <div class="aligned-ruler-row" data-aligned-row="${row.number}">
        <div class="aligned-ruler-head">
          <span><strong>Row ${row.number}</strong> <span class="dir-pill">${dirLabel(afterRow.trace.direction)}</span></span>
          ${badge}
        </div>
        ${renderRulerLane('Before', beforeRow, removedKeys, 'removed', false, null)}
        ${renderRulerLane('After', afterRow, addedKeys, hasNewLoss ? 'loss' : 'review', true, selection)}
        <p class="aligned-ruler-note tabular">${esc(markerSummary)}</p>
      </div>
    `;
  }).join('');

  return `
    <div class="aligned-ruler-wrap" data-aligned-ruler aria-label="Aligned before and after physical ruler">
      <div class="aligned-ruler-title-row">
        <strong>Aligned physical ruler (Before vs. After)</strong>
        <span class="panel-note" style="margin:0">Click any After stitch to inspect its chart &amp; token</span>
      </div>
      ${rowsHtml}
    </div>
  `;
}
