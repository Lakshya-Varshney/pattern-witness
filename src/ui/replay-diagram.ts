import type { CheckedRow } from '../core/model';
import type { RepairCandidate } from '../core/repair';
import { dirLabel, esc } from './escape';

function renderMiniStrip(row: CheckedRow, highlightPos?: number, highlightKind?: 'from' | 'to' | 'loss'): string {
  const ops = [...row.trace.operations].sort((a, b) => Math.min(...a.inputs) - Math.min(...b.inputs));
  const gapSet = new Set(row.trace.inputGaps);
  let cells = '';
  for (const op of ops) {
    const sorted = [...op.inputs].sort((a, b) => a - b);
    const minPos = sorted[0];
    const maxPos = sorted[sorted.length - 1];
    const isLostBy = row.trace.lostGaps.some(l => minPos === Math.min(...l.operation.inputs));
    const cls = [
      'mini-cell',
      sorted.length === 2 ? 'span-2' : '',
      op.stitch === 'inc' || op.stitch === 'inc3' ? 'inc' : op.stitch === 'dec' ? 'dec' : '',
      highlightPos !== undefined && sorted.includes(highlightPos) ? `mark-${highlightKind}` : '',
      isLostBy ? 'mark-loss' : '',
    ].filter(Boolean).join(' ');
    const posLabel = sorted.length === 2 ? `${minPos}–${maxPos}` : `${minPos}`;
    cells += `<span class="${cls}" title="Physical ${posLabel}: ${op.stitch}"><b>${posLabel}</b>${op.stitch}</span>`;
    if (gapSet.has(maxPos)) {
      cells += `<span class="mini-gap" title="Input marker after stitch ${maxPos}">|${maxPos}</span>`;
    }
  }
  const outLabel = row.trace.lostGaps.length && row.trace.outputGaps.length === 0
    ? `<span class="mini-lost">LOST</span>`
    : `<span class="mini-out">out gap: ${row.trace.outputGaps.length ? row.trace.outputGaps.join(', ') : 'none'}${row.trace.lostGaps.length ? ` (lost: ${row.trace.lostGaps.map(l => l.gap).join(',')})` : ''}</span>`;
  return `<div class="mini-strip">${cells}${outLabel}</div>`;
}

export function renderReplayVisualDiff(candidate: RepairCandidate): string {
  const affectedRows = new Set<number>([candidate.row]);
  for (const mc of candidate.markerChanges) affectedRows.add(mc.row);
  for (const reg of candidate.regressions) affectedRows.add(reg.row);

  const allSorted = [...affectedRows].sort((a, b) => a - b);
  const shown = allSorted.slice(0, 5);
  const extraCount = allSorted.length - shown.length;
  const blocks = shown.map(rowNumber => {
    const beforeRow = candidate.beforeReport.rows[rowNumber - 1];
    const afterRow = candidate.afterReport.rows[rowNumber - 1];
    if (!beforeRow) return '';
    if (!afterRow) {
      const stopMsg = candidate.afterReport.stopped?.row === rowNumber
        ? candidate.afterReport.stopped.message
        : 'Row no longer traces after replay.';
      return `
        <div class="replay-diff-row">
          <div class="replay-diff-head">
            <strong>Row ${rowNumber} (${dirLabel(beforeRow.trace.direction)})</strong>
            <span class="badge badge-fail">Stopped</span>
          </div>
          <p class="panel-note" style="margin:0">${esc(stopMsg)}</p>
        </div>
      `;
    }
    const isTarget = rowNumber === candidate.row;
    const reg = candidate.regressions.find(r => r.row === rowNumber);
    const tag = isTarget
      ? 'Edited row'
      : reg?.kind === 'loss'
        ? 'Marker consumed'
        : reg
          ? `Regressed (${reg.rule})`
          : 'Shifted marker';
    const tagCls = reg ? 'badge-blocked' : isTarget ? 'badge-pass' : 'badge-none';

    return `
      <div class="replay-diff-row">
        <div class="replay-diff-head">
          <strong>Row ${rowNumber} (${dirLabel(beforeRow.trace.direction)})</strong>
          <span class="badge ${tagCls}">${esc(tag)}</span>
        </div>
        <div class="replay-diff-pair">
          <div class="replay-diff-lane">
            <span class="lane-label">Before</span>
            ${renderMiniStrip(beforeRow, isTarget ? candidate.move.fromPosition : undefined, 'from')}
          </div>
          <div class="replay-diff-lane">
            <span class="lane-label">After</span>
            ${renderMiniStrip(afterRow, isTarget ? candidate.move.toPosition : undefined, 'to')}
          </div>
        </div>
      </div>
    `;
  }).join('');

  const extraNote = extraCount > 0
    ? `<p class="panel-note" style="margin:0">…and ${extraCount} more affected ${extraCount === 1 ? 'row' : 'rows'} shifted downstream.</p>`
    : '';
  return blocks ? `<div class="replay-visual-diff">${blocks}${extraNote}</div>` : '';
}
