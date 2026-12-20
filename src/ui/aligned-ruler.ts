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
  newLosses: Set<string>,
  interactive: boolean,
  selection: Selection | null,
): string {
  const ops = [...row.trace.operations].sort((a, b) => a.inputs[0] - b.inputs[0]);
  const lostGaps = new Set(row.trace.lostGaps.map(loss => loss.gap));

  let cells = '';
  for (const op of ops) {
    const inputs = [...op.inputs].sort((a, b) => a - b);
    const minPos = inputs[0];
    const maxPos = inputs[inputs.length - 1];
    const key = `${op.stitch}:${inputs.join(',')}`;
    const isLost = newLosses.has(inputs.join(','));
    const isDiff = highlightKeys.has(key);
    const isSelected = interactive && selection?.row === row.number && selection.instruction === op.instruction;

    const cls = [
      'ruler-cell',
      op.stitch !== 'sc' ? `ruler-${op.stitch}` : '',
      isLost ? 'ruler-loss' : isDiff ? (interactive ? 'ruler-review' : 'ruler-removed') : '',
      isSelected ? 'ruler-selected' : '',
    ].filter(Boolean).join(' ');

    const posText = inputs.length === 2 ? `${minPos}–${maxPos}` : `${minPos}`;
    const tag = isLost ? ' ▲' : isDiff ? (interactive ? ' +' : ' −') : '';
    const inner = `<span class="ruler-pos">#${posText}</span><span class="ruler-op">${MINI_SYM[op.stitch]}${tag}</span>`;
    const coords = `style="grid-column:${minPos} / span ${inputs.length}"`;

    if (interactive) {
      cells += `<button type="button" class="${cls}" ${coords} data-action="select-cell" data-row="${row.number}" data-instruction="${op.instruction}" data-positions="${inputs.join(',')}" aria-pressed="${isSelected}" title="Row ${row.number} physical ${posText}: ${op.stitch} (${esc(formatToken(op.source.token))} #${op.instruction})">${inner}</button>`;
    } else {
      cells += `<span class="${cls}" ${coords} title="Baseline physical ${posText}: ${op.stitch}">${inner}</span>`;
    }
  }
  const gaps = row.trace.inputGaps.map(gap => {
    const lost = lostGaps.has(gap);
    const label = `Marker after stitch ${gap}${lost ? ' (consumed)' : ''}`;
    return `<span class="ruler-gap" style="grid-column:${gap}" role="img" aria-label="${label}" title="${label}">${lost ? '▲' : '◆'}${gap}</span>`;
  }).join('');

  return `
    <div class="ruler-lane">
      <span class="ruler-lane-label">${label}</span>
      <div class="ruler-strip">${cells}${gaps}</div>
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

    const newLosses = new Set(row.regressions.filter(item => item.kind === 'loss').map(item => (
      [...(item.positions ?? [])].sort((a, b) => a - b).join(',')
    )));

    const badge = newLosses.size
      ? '<span class="badge badge-unavailable">▲ Marker consumed</span>'
      : row.regressions.length
        ? '<span class="badge badge-fail">! Check regressed</span>'
        : row.placementDiff
          ? '<span class="badge badge-unchecked">↔ Placement review</span>'
          : '<span class="badge badge-unchecked">◆ Marker / count shift</span>';

    const removedKeys = diffKeySet(row.placementDiff?.removed);
    const addedKeys = diffKeySet(row.placementDiff?.added);
    const beforeOut = beforeRow.trace.outputGaps.length ? `gap ${beforeRow.trace.outputGaps.join(', ')}` : 'none';
    const afterOut = afterRow.trace.outputGaps.length ? `gap ${afterRow.trace.outputGaps.join(', ')}` : 'none';
    const markerSummary = beforeOut !== afterOut
      ? `Output marker: ${beforeOut} → ${afterOut}`
      : `Output marker: ${afterOut} (unchanged)`;
    const width = Math.max(beforeRow.trace.inputWidth, afterRow.trace.inputWidth);

    return `
      <div class="aligned-ruler-row" data-aligned-row="${row.number}">
        <div class="aligned-ruler-head">
          <span><strong>Row ${row.number}</strong> <span class="dir-pill">${dirLabel(afterRow.trace.direction)}</span></span>
          ${badge}
        </div>
        <div class="ruler-scroll" data-ruler-scroll="${row.number}" tabindex="0" role="region" aria-label="Row ${row.number} before and after stitches" style="--ruler-width:${width}">
          ${renderRulerLane('Before', beforeRow, removedKeys, new Set(), false, null)}
          ${renderRulerLane('After', afterRow, addedKeys, newLosses, true, selection)}
        </div>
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
