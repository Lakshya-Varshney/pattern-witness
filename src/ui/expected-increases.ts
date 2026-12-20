import { compareExpectedIncreases } from '../core/expected-increases';
import type { CheckedRow } from '../core/model';
import { formatToken } from '../core/parse';
import type { Selection } from './diagram';
import { esc } from './escape';
import type { ExpectedIncreaseTarget, PendingIntentPreview } from './expected-state';
import { canSaveIntentTest, checkSaveAllTargets, renderIntentPreviewHtml, renderIntentTestActionsHtml } from './intent-test';

export function renderExpectedIncreasesHtml(
  rowNumber: number,
  row: CheckedRow | undefined,
  target: ExpectedIncreaseTarget | null,
  draftRaw: string | undefined,
  error: string,
  selection: Selection | null,
  reportStopped = false,
  pendingIntentPreview: PendingIntentPreview | null = null,
  allRows: CheckedRow[] = [],
  allTargets: Record<number, ExpectedIncreaseTarget> = {},
  allDraftRaw: Record<number, string> = {},
  allErrors: Record<number, string> = {},
): string {
  const inputVal = draftRaw ?? target?.raw ?? '';
  const placeholder = row ? `e.g. 2, ${Math.max(2, row.trace.inputWidth - 1)}…` : 'Trace row first…';
  const errorHtml = error
    ? `<p id="expected-inc-error" class="expected-inc-error" role="alert">${esc(error)}</p>`
    : '';

  let bodyHtml = '';
  if (target?.needsReconfirm) {
    const why = target.reconfirmReason === 'width'
      ? `The input width changed from ${target.inputWidth} to ${row ? row.trace.inputWidth : 'untraced'}.`
      : 'The row identity changed (loaded, imported, moved, or removed rows).';
    bodyHtml = `
      <div class="expected-inc-reconfirm" role="status" data-expected-inc-status="reconfirm">
        <p><strong>Reconfirmation required.</strong> ${esc(why)} Saved target: <code>${esc(target.positions.join(', '))}</code>.</p>
      </div>
    `;
  } else {
    const result = compareExpectedIncreases(row, target ? target.positions : null);
    if (result.status === 'unavailable') {
      bodyHtml = `
        <div class="expected-inc-unavailable" role="status" data-expected-inc-status="unavailable">
          <span class="badge badge-unavailable">! Unavailable</span>
          <p>${esc(result.reason)}</p>
        </div>
      `;
    } else if (result.status === 'match' || result.status === 'mismatch') {
      const statusBadge = result.status === 'match'
        ? '<span class="badge badge-pass">✓ Match</span>'
        : '<span class="badge badge-unavailable">! Position mismatch</span>';
      const missingChips = result.missing.length
        ? result.missing.map(pos => {
            const active = selection?.row === rowNumber && selection.source === 'expected-missing' && selection.positions.includes(pos);
            return `<button
              type="button"
              class="expected-chip expected-chip-missing ${active ? 'active' : ''}"
              aria-pressed="${active}"
              data-action="select-missing-inc"
              data-row="${rowNumber}"
              data-position="${pos}"
              title="Highlight physical input stitch ${pos} (no increase token invented)"
            >? #${pos}</button>`;
          }).join('')
        : '<span class="expected-none">None</span>';
      const unexpectedChips = result.unexpected.length
        ? result.unexpected.map(item => {
            const active = selection?.row === rowNumber && selection.source !== 'expected-missing' && selection.instruction === item.instruction;
            return `<button
              type="button"
              class="expected-chip expected-chip-unexpected ${active ? 'active' : ''}"
              aria-pressed="${active}"
              data-action="select-cell"
              data-row="${rowNumber}"
              data-instruction="${item.instruction}"
              data-positions="${item.position}"
              title="Highlight unexpected ${esc(formatToken(item.token))} at physical stitch ${item.position}"
            >! #${item.position} (${esc(formatToken(item.token))})</button>`;
          }).join('')
        : '<span class="expected-none">None</span>';
      const observedText = result.observed.length
        ? result.observed.map(o => o.position).join(', ')
        : 'none';
      bodyHtml = `
        <div class="expected-inc-result" data-expected-inc-status="${result.status}">
          <div class="expected-inc-result-head">
            <strong>Row ${rowNumber} comparison</strong>
            ${statusBadge}
          </div>
          <dl class="expected-inc-grid tabular">
            <div><dt>Expected</dt><dd data-expected-list>${result.expected.join(', ')}</dd></div>
            <div><dt>Observed</dt><dd data-observed-list>${observedText}</dd></div>
            <div><dt>Missing</dt><dd class="expected-chip-row" data-missing-list>${missingChips}</dd></div>
            <div><dt>Unexpected</dt><dd class="expected-chip-row" data-unexpected-list>${unexpectedChips}</dd></div>
          </dl>
        </div>
      `;
    }
  }

  const canSave = canSaveIntentTest(row, target, draftRaw, error, reportStopped);
  const multiSave = checkSaveAllTargets(allRows, allTargets, allDraftRaw, allErrors, reportStopped);

  return `
    <section class="panel expected-inc-panel" aria-label="Expected increase positions">
      <div class="panel-header" style="margin-bottom:6px">
        <h3 class="expected-inc-title">Expected increase positions · Row ${rowNumber}</h3>
        <span class="expected-scope-tag">Session-only</span>
      </div>
      <p class="panel-note" style="margin:0 0 8px">Read-only check for ordinary <code>inc</code> physical positions in this session (not saved in pattern or witness files).</p>
      <div class="expected-inc-controls">
        <label for="expected-inc-input" class="sr-only">Expected increase positions for Row ${rowNumber}</label>
        <input
          id="expected-inc-input"
          type="text"
          class="mono"
          data-field="expected-inc"
          value="${esc(inputVal)}"
          placeholder="${placeholder}"
          autocomplete="off"
          spellcheck="false"
          ${error ? 'aria-invalid="true" aria-describedby="expected-inc-error"' : ''}
        />
        <button type="button" class="btn btn-small btn-primary" data-action="set-expected-inc">${target?.needsReconfirm ? `Reconfirm for Row ${rowNumber}` : 'Compare'}</button>
        ${target ? '<button type="button" class="btn btn-small" data-action="clear-expected-inc">Clear</button>' : ''}
      </div>
      ${errorHtml}
      ${bodyHtml}
      ${renderIntentTestActionsHtml(canSave, multiSave)}
      ${renderIntentPreviewHtml(pendingIntentPreview)}
    </section>
  `;
}
