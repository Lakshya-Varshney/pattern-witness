import type { BaselineComparison } from '../core/baseline';
import { CHECK_LABELS } from '../core/repair-diff';
import type { Selection } from './diagram';
import { esc } from './escape';
import { renderFindingButton } from './results';

function renderComparison(comparison: BaselineComparison): string {
  if (comparison.status === 'paused') {
    const why = comparison.reason === 'structure'
      ? 'The row structure changed. Pin the current draft to start a new comparison.'
      : 'Restore the pinned foundation, row settings, and rules, or pin the current draft.';
    return `<p role="status"><strong>Comparison paused.</strong> ${why}</p>`;
  }
  if (comparison.status === 'stopped') {
    const { finding } = comparison;
    const location = finding.row ? `row ${finding.row}` : 'foundation setup';
    return `<p role="status"><strong>Draft trace stopped at ${location}.</strong> ${esc(finding.message)}</p>`;
  }

  const rows = comparison.rows.map(row => {
    const markers = row.markerChanges.map(change => {
      const field = change.field === 'inputGap' ? 'Input gap' : 'Output gap';
      const value = change.label ?? `${change.before ?? 'none'} → ${change.after ?? 'none'}`;
      return `<li>${field} ${esc(value)}</li>`;
    });
    const verdicts = row.checkChanges.map(change => (
      `<li>${esc(CHECK_LABELS[change.rule])} ${change.before} → ${change.after}</li>`
    ));
    const changes = markers.concat(verdicts);
    return `<li data-baseline-row="${row.number}">
      <strong>Row ${row.number}</strong> · ${row.edited ? 'Edited instructions' : 'Unchanged instructions'}
      · Output ${row.beforeCount} → ${row.afterCount}
      ${changes.length ? `<ul>${changes.join('')}</ul>` : ''}
    </li>`;
  });
  const count = comparison.allCountsMatch ? 'All output counts match the baseline.' : 'Output counts changed.';
  const first = comparison.firstRegression;
  const summary = first ? `First new consequence in row ${first.row}.` : 'No new failures, unavailable checks, or marker losses.';
  return `<p role="status"><strong>${count}</strong> ${summary}</p>
    ${rows.length ? `<ul class="replay-list">${rows.join('')}</ul>` : '<p class="panel-note">The draft matches the pinned baseline.</p>'}`;
}

export function renderBaselineHtml(
  comparison: BaselineComparison | null,
  canPin: boolean,
  selection: Selection | null,
  notice = '',
): string {
  const first = comparison?.status === 'compared' ? comparison.firstFinding : undefined;
  const regression = comparison?.status === 'compared' ? comparison.firstRegression : undefined;
  const noticeHtml = notice ? `<div class="json-error" role="alert">${esc(notice)}</div>` : '';
  return `<div class="panel" data-baseline-status="${comparison?.status ?? 'unpinned'}">
    <div class="panel-header">
      <h2 class="panel-title" tabindex="-1">Compare with baseline</h2>
      <div class="baseline-actions">
        ${comparison?.status === 'compared'
          ? '<button class="btn btn-small" type="button" data-action="open-witness">Print witness</button><button class="btn btn-small" type="button" data-action="download-witness-case">Download witness case</button>'
          : ''}
        <label class="btn btn-small file-btn">
          Open witness case
          <input type="file" accept=".json,application/json" data-field="witness-file" class="sr-only" />
        </label>
        ${!comparison || comparison.status === 'paused'
          ? `<button class="btn btn-small" type="button" data-action="pin-baseline" ${canPin ? '' : 'disabled'}>${comparison ? 'Pin current draft' : 'Pin baseline'}</button>`
          : ''}
        ${comparison ? '<button class="btn btn-small" type="button" data-action="clear-baseline">Clear baseline</button>' : ''}
      </div>
    </div>
    ${noticeHtml}
    ${comparison ? renderComparison(comparison) : '<p class="panel-note">Pin a traceable pattern, then edit the row instructions to compare the draft under the same checks.</p>'}
    ${first
      ? `<div class="findings-list">${renderFindingButton(first.finding, first.index, selection)}</div>`
      : regression ? `<p>${esc(regression.message)}</p>` : ''}
  </div>`;
}
