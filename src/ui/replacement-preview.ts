import type { CheckedRow } from '../core/model';
import type { MarkerPlacementJourney } from '../core/marker-journey';
import { CHECK_LABELS } from '../core/repair-diff';
import type { ReplacementPreview, ReplacementPreviewTarget } from '../core/replacement-preview';
import { esc } from './escape';

export function defaultReplacementRow(rows: CheckedRow[], selected?: MarkerPlacementJourney): number {
  if (selected?.outcome === 'consumed') {
    const consumedRow = selected.steps[selected.steps.length - 1]?.row ?? 0;
    if (consumedRow < rows.length) return consumedRow + 1;
  }
  return rows.length;
}

export function renderReplacementPreviewHtml(
  rows: CheckedRow[],
  selectedJourney: MarkerPlacementJourney | undefined,
  target: ReplacementPreviewTarget | null,
  preview: ReplacementPreview | null,
): string {
  if (!rows.length) return '';
  const selectedRow = target ? Math.min(Math.max(1, target.row), rows.length) : defaultReplacementRow(rows, selectedJourney);
  const inputWidth = rows[selectedRow - 1]?.trace.inputWidth ?? 1;
  const maxGap = Math.max(1, inputWidth - 1);
  const rowOptions = rows.map(row => (
    `<option value="${row.number}" data-input-width="${row.trace.inputWidth}"
      ${row.number === selectedRow ? 'selected' : ''}>Row ${row.number} (${row.trace.inputWidth} in)</option>`
  )).join('');

  let resultHtml = '';
  if (preview?.status === 'error') {
    resultHtml = `<p id="replacement-notice" class="lineage-notice" role="status">${esc(preview.message)}</p>`;
  } else if (preview?.status === 'ready') {
    const earlierHtml = preview.earlierLosses.length
      ? `<div><strong>Earlier marker losses (unchanged):</strong><ul class="replay-list">${preview.earlierLosses.map(loss => (
          `<li>Row ${loss.row}: ${esc(loss.message)}</li>`
        )).join('')}</ul></div>`
      : '';
    const availableHtml = preview.newlyAvailable.length
      ? `<div><strong>Checks made available:</strong><ul class="replay-list">${preview.newlyAvailable.map(ch => (
          `<li>Row ${ch.row} ${esc(CHECK_LABELS[ch.rule])}: <code>${ch.before}</code> → <strong>${ch.after}</strong> — ${esc(ch.message)}</li>`
        )).join('')}</ul></div>`
      : '<p class="panel-note" style="margin:4px 0 0">No previously unavailable checks became available.</p>';
    const laterHtml = preview.laterChanges.length
      ? `<div><strong>Other verdict changes:</strong><ul class="replay-list">${preview.laterChanges.map(ch => (
          `<li>Row ${ch.row} ${esc(CHECK_LABELS[ch.rule])}: <code>${ch.before}</code> → <strong>${ch.after}</strong> — ${esc(ch.message)}</li>`
        )).join('')}</ul></div>`
      : '';
    const lossHtml = preview.laterLosses.length
      ? `<div class="lab-conflict-note" style="margin-top:6px"><strong>Marker loss introduced:</strong><ul class="replay-list">${preview.laterLosses.map(loss => (
          `<li>Row ${loss.row}: ${esc(loss.message)}</li>`
        )).join('')}</ul></div>`
      : '';
    const stopHtml = preview.stopped
      ? `<div class="json-error" role="alert" style="margin-top:6px">Preview stopped at row ${preview.stopped.row}: ${esc(preview.stopped.message)}</div>`
      : '';

    resultHtml = `
      <div class="replacement-result" data-replacement-preview="${preview.row}:${esc(preview.normalizedGap)}">
        <p style="margin:0 0 6px; font-size:12.5px;">
          <strong>Read-only preview — Row ${preview.row}, replacement gap ${esc(preview.normalizedGap)}</strong>
          (not applied yet; separate from automatic single-move repair).
        </p>
        ${earlierHtml}
        ${availableHtml}
        ${laterHtml}
        ${lossHtml}
        ${stopHtml}
        <div class="replacement-actions">
          <button type="button" class="btn btn-small" data-action="apply-replacement" ${preview.stopped ? 'disabled' : ''}>Apply replacement</button>
          <button type="button" class="btn btn-small" data-action="cancel-replacement">Cancel preview</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="replacement-box" aria-label="Preview marker replacement">
      <div class="lineage-head" style="margin-bottom:4px">
        <strong>Preview marker replacement</strong>
        <span class="panel-note" style="margin:0">Author-declared input (cannot infer intended gap)</span>
      </div>
      <div class="lineage-controls">
        <label for="replacement-row-select">Row</label>
        <select id="replacement-row-select" data-field="replacement-row">${rowOptions}</select>
        <label for="replacement-gap-input">Gap</label>
        <input
          id="replacement-gap-input"
          type="text"
          inputmode="numeric"
          data-field="replacement-gap"
          value="${target ? esc(target.gap) : ''}"
          placeholder="${inputWidth < 2 ? 'none' : `1–${maxGap}`}"
          ${preview?.status === 'error' ? 'aria-invalid="true" aria-describedby="replacement-notice"' : ''}
        />
        <button type="button" class="btn btn-small" data-action="preview-replacement">Preview replacement</button>
      </div>
      ${resultHtml}
    </div>
  `;
}
