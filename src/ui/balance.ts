import { summarizeRowBalances, type RowBalance } from '../core/balance';
import { analyzeCadence } from '../core/cadence';
import type { CheckedRow, Stitch } from '../core/model';
import { dirLabel } from './escape';

function formatOpCounts(counts: Record<Stitch, number>): string {
  const order: Stitch[] = ['sc', 'inc', 'inc3', 'dec'];
  return order.filter(key => counts[key] > 0).map(key => `${counts[key]} ${key}`).join(', ');
}

function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : `${delta}`;
}

function formatSides(row: RowBalance): string {
  if (row.primaryGapIn === null) return 'no primary marker';
  const inText = `in ${row.leftIn} | ${row.rightIn}`;
  if (row.markerLost) return `${inText} → marker lost`;
  if (row.leftOut === null || row.rightOut === null) return `${inText} → none`;
  const diff = Math.abs(row.leftOut - row.rightOut);
  const tag = diff === 0 ? 'even' : `diff ${diff}`;
  return `${inText} → out ${row.leftOut} | ${row.rightOut} (${tag})`;
}

export function renderBalanceAuditHtml(rows: CheckedRow[], open = false): string {
  if (!rows.length) return '';
  const balances = summarizeRowBalances(rows);
  const cadence = analyzeCadence(rows);
  const totalDelta = balances.reduce((sum, r) => sum + r.delta, 0);
  const tableRows = balances.map(row => `
    <tr data-balance-row="${row.row}">
      <td><strong>Row ${row.row}</strong> <span class="dir-pill">${dirLabel(row.direction)}</span></td>
      <td><code>${row.inputWidth} → ${row.outputWidth} (${formatDelta(row.delta)})</code></td>
      <td>${formatOpCounts(row.counts)}</td>
      <td>${formatSides(row)}</td>
    </tr>
  `).join('');

  let cadenceHtml = '';
  if (cadence) {
    const widthTrail = cadence.widths.length <= 12
      ? cadence.widths.join(' → ')
      : `${cadence.widths[0]} → … → ${cadence.widths[cadence.widths.length - 1]} (range ${cadence.minWidth}–${cadence.maxWidth})`;
    const runsNote = cadence.plainRuns.length
      ? ` · Plain runs: ${cadence.plainRuns.map(r => r.fromRow === r.toRow ? `row ${r.fromRow}` : `rows ${r.fromRow}–${r.toRow} (${r.length})`).join(', ')}`
      : '';
    const spacingItems = cadence.spacings.slice(0, 6).map(sp => (
      `Row ${sp.row} sc gaps [${sp.intervals.join(', ')}]${sp.uniformInterior ? ' (uniform interior)' : ''}`
    ));
    const stackItems = cadence.stacked.slice(0, 6).map(st => (
      `Row ${st.row} ${st.stitch} @ ${st.position} sits on row ${st.previousRow} ${st.previousStitch} output`
    ));
    cadenceHtml = `
      <div class="cadence-summary" data-cadence-summary>
        <p class="panel-note" style="margin:6px 0 2px">
          <strong>Progression:</strong> <code>${widthTrail}</code>
          · ${cadence.shapingRows} shaping / ${cadence.plainRows} plain${runsNote}
        </p>
        ${spacingItems.length ? `<p class="panel-note" style="margin:2px 0"><strong>Shaping spacing:</strong> ${spacingItems.join(' · ')}</p>` : ''}
        ${stackItems.length ? `<p class="panel-note" style="margin:2px 0"><strong>Stacked shaping (review):</strong> ${stackItems.join(' · ')}</p>` : ''}
      </div>
    `;
  }

  return `
    <details class="swaps-details" data-balance-audit ${open ? 'open' : ''}>
      <summary>Shaping &amp; count audit (${balances.length} ${balances.length === 1 ? 'row' : 'rows'} · net ${formatDelta(totalDelta)} sts)</summary>
      <p class="panel-note" style="margin:6px 0 4px">Informational math grid only. Unequal left/right counts do not fail mirror shaping.</p>
      <table class="swaps-table">
        <thead><tr><th>Row</th><th>Count (Δ)</th><th>Operations</th><th>Primary marker L | R</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
      ${cadenceHtml}
    </details>
  `;
}
