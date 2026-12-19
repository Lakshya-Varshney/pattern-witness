import { buildRowAudit } from '../core/op-audit';
import type { CheckedRow, PatternInput } from '../core/model';
import { formatToken } from '../core/parse';
import { dirLabel, esc } from './escape';

export type OpAuditFilter = 'shaping' | 'all';

function formatRange(vals: number[]): string {
  if (vals.length <= 1) return vals.join('');
  if (vals.length === 2 && vals[1] === vals[0] + 1) return `${vals[0]}–${vals[1]}`;
  return vals.join(', ');
}

export function renderOpAuditHtml(
  pattern: PatternInput,
  rows: CheckedRow[],
  selectedRowIndex: number,
  filter: OpAuditFilter,
  open = false,
): string {
  if (!rows.length) return '';
  const idx = Math.min(Math.max(0, selectedRowIndex), rows.length - 1);
  const row = rows[idx];
  const rawText = (pattern.rows[idx]?.text ?? '').trim().replace(/[ \t\r\n]+/g, ' ');
  const audit = buildRowAudit(row);
  const canNormalize = audit.normalizedText !== rawText && rawText.length > 0;
  const visible = filter === 'shaping'
    ? audit.operations.filter(op => op.stitch !== 'sc')
    : audit.operations;

  const rowOptions = rows.map((r, i) => (
    `<option value="${i}" ${i === idx ? 'selected' : ''}>Row ${r.number} (${r.trace.operations.length} ops)</option>`
  )).join('');

  const bodyRows = visible.length
    ? visible.map(op => {
        const repeat = op.repeatCount > 1 ? ` (#${op.repeatIndex}/${op.repeatCount})` : '';
        const refText = op.partnerStatus === 'consumes'
          ? 'consumes gap'
          : op.reflectedPartner
            ? `${formatRange(op.reflectedPartner)} (${op.partnerStatus === 'n/a' ? 'sc' : op.partnerStatus})`
            : '—';
        const distText = op.markerDistance === null ? '—' : `${op.markerDistance}`;
        return `
          <tr>
            <td>
              <button type="button" class="placement-chip placement-chip-btn"
                data-action="select-cell" data-row="${row.number}"
                data-instruction="${op.instruction}" data-positions="${op.inputs.join(',')}">
                #${op.instruction} ${esc(op.stitch)}
              </button>
            </td>
            <td><code>${esc(formatToken(op.token))}</code>${esc(repeat)} <span class="witness-meta">c${op.charStart}–${op.charEnd}</span></td>
            <td><code>${formatRange(op.inputs)} → ${formatRange(op.outputs)}</code></td>
            <td>${esc(op.zone)}</td>
            <td>${distText}</td>
            <td>${esc(refText)}</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="6" class="panel-note">No shaping operations in row ${row.number} (plain single crochet). Switch filter to All operations to inspect each stitch.</td></tr>`;

  const normalizeHtml = canNormalize
    ? `<div class="audit-norm">
        <span>Normalized repeat notation: <code>${esc(audit.normalizedText)}</code> (same physical trace)</span>
        <button type="button" class="btn btn-small" data-action="normalize-row" data-index="${idx}" data-normalized="${esc(audit.normalizedText)}">Normalize repeats</button>
      </div>`
    : `<p class="panel-note" style="margin:6px 0 0">Row ${row.number} repeat notation is canonical (<code>${esc(audit.normalizedText)}</code>).</p>`;

  return `
    <details class="swaps-details" data-op-audit ${open ? 'open' : ''}>
      <summary>Detailed operation trace &amp; repeat normalizer (Row ${row.number} · ${dirLabel(audit.direction)})</summary>
      <div class="lineage-controls" style="margin-top:8px">
        <label for="op-audit-row">Row</label>
        <select id="op-audit-row" data-field="op-audit-row">${rowOptions}</select>
        <label for="op-audit-filter">Show</label>
        <select id="op-audit-filter" data-field="op-audit-filter">
          <option value="shaping" ${filter === 'shaping' ? 'selected' : ''}>Shaping only</option>
          <option value="all" ${filter === 'all' ? 'selected' : ''}>All operations</option>
        </select>
      </div>
      ${normalizeHtml}
      <table class="swaps-table">
        <thead>
          <tr><th>Instr</th><th>Written token &amp; span</th><th>Physical in → out</th><th>Zone</th><th>Dist</th><th>Reflected partner</th></tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </details>
  `;
}
