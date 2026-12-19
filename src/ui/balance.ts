import { summarizeRowBalances, type RowBalance } from '../core/balance';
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

export function renderBalanceAuditHtml(rows: CheckedRow[]): string {
  if (!rows.length) return '';
  const balances = summarizeRowBalances(rows);
  const totalDelta = balances.reduce((sum, r) => sum + r.delta, 0);
  const tableRows = balances.map(row => `
    <tr data-balance-row="${row.row}">
      <td><strong>Row ${row.row}</strong> <span class="dir-pill">${dirLabel(row.direction)}</span></td>
      <td><code>${row.inputWidth} → ${row.outputWidth} (${formatDelta(row.delta)})</code></td>
      <td>${formatOpCounts(row.counts)}</td>
      <td>${formatSides(row)}</td>
    </tr>
  `).join('');

  return `
    <details class="swaps-details" data-balance-audit>
      <summary>Shaping &amp; count audit (${balances.length} ${balances.length === 1 ? 'row' : 'rows'} · net ${formatDelta(totalDelta)} sts)</summary>
      <p class="panel-note" style="margin:6px 0 4px">Informational math grid only. Unequal left/right counts do not fail mirror shaping.</p>
      <table class="swaps-table">
        <thead><tr><th>Row</th><th>Count (Δ)</th><th>Operations</th><th>Primary marker L | R</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
    </details>
  `;
}
