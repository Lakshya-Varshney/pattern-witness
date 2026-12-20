import type { BaselineComparison, BaselineSnapshot, PlacementDiff } from '../core/baseline';
import type { Report } from '../core/model';
import { formatToken } from '../core/parse';
import { CHECK_LABELS } from '../core/repair-diff';
import { renderAlignedRulerHtml } from './aligned-ruler';
import type { Selection } from './diagram';
import { esc } from './escape';
import { renderFindingButton } from './results';

function formatPos(positions: number[]): string {
  return positions.length === 1 ? `${positions[0]}` : positions.join('–');
}

function renderPlacementDiff(diff: PlacementDiff): string {
  const baseItems = diff.removed.length
    ? diff.removed.map(item => (
        `<span class="placement-chip" data-placement-side="baseline">${esc(item.stitch)} @ ${formatPos(item.positions)} <small>(${esc(formatToken(item.token))} #${item.instruction})</small></span>`
      )).join('')
    : '<span class="panel-note" style="margin:0">None removed</span>';
  const draftItems = diff.added.length
    ? diff.added.map(item => (
        `<button type="button" class="placement-chip placement-chip-btn" data-placement-side="draft"
          data-action="select-cell" data-row="${diff.row}" data-instruction="${item.instruction}"
          data-positions="${item.positions.join(',')}">
          ${esc(item.stitch)} @ ${formatPos(item.positions)} <small>(${esc(formatToken(item.token))} #${item.instruction})</small>
        </button>`
      )).join('')
    : '<span class="panel-note" style="margin:0">None added</span>';

  return `
    <div class="placement-diff" data-placement-diff="${diff.row}">
      <p class="placement-diff-note">Shaping placement changed — difference for author review (does not alter declared verdicts).</p>
      <div class="placement-diff-grid">
        <div class="placement-col">
          <span class="placement-col-label">Baseline (no longer present)</span>
          <div class="placement-chips">${baseItems}</div>
        </div>
        <div class="placement-col">
          <span class="placement-col-label">Draft (click to inspect)</span>
          <div class="placement-chips">${draftItems}</div>
        </div>
      </div>
    </div>
  `;
}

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
    const placementHtml = row.placementDiff
      ? renderPlacementDiff(row.placementDiff)
      : row.edited && !changes.length && row.beforeCount === row.afterCount
        ? '<div class="panel-note" style="margin:2px 0 0">Equivalent shaping placement (notation changed only).</div>'
        : '';
    return `<li data-baseline-row="${row.number}">
      <strong>Row ${row.number}</strong> · ${row.edited ? 'Edited instructions' : 'Unchanged instructions'}
      · Output ${row.beforeCount} → ${row.afterCount}
      ${changes.length ? `<ul>${changes.join('')}</ul>` : ''}
      ${placementHtml}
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
  totalRows = 0,
  baseline: BaselineSnapshot | null = null,
  draftReport: Report | null = null,
): string {
  const first = comparison?.status === 'compared' ? comparison.firstFinding : undefined;
  const regression = comparison?.status === 'compared' ? comparison.firstRegression : undefined;
  const alignedHtml = comparison?.status === 'compared' && baseline && draftReport
    ? renderAlignedRulerHtml(baseline, draftReport, comparison, selection)
    : '';
  const canFocus = Boolean(comparison?.status === 'compared' && regression && totalRows > regression.row);
  const omitted = canFocus && regression ? totalRows - regression.row : 0;
  const focusNote = canFocus && regression
    ? `<p class="panel-note" style="margin:6px 0 0" data-focused-witness-note>Focused witness retains rows 1–${regression.row} (${omitted} later ${omitted === 1 ? 'row' : 'rows'} omitted) and covers only this consequence.</p>`
    : '';
  const noticeHtml = notice ? `<div class="json-error" role="alert">${esc(notice)}</div>` : '';
  return `<div class="panel" data-baseline-status="${comparison?.status ?? 'unpinned'}">
    <div class="panel-header">
      <h2 class="panel-title" tabindex="-1">Compare with baseline</h2>
      <div class="baseline-actions">
        ${comparison?.status === 'compared'
          ? '<button class="btn btn-small" type="button" data-action="open-witness">Print witness</button><button class="btn btn-small" type="button" data-action="copy-witness-report">Copy errata summary</button><button class="btn btn-small" type="button" data-action="copy-witness-md">Copy Markdown errata</button><button class="btn btn-small" type="button" data-action="download-witness-case">Download witness case</button>'
          : ''}
        ${canFocus && regression
          ? `<button class="btn btn-small" type="button" data-action="download-focused-witness">Download focused witness (rows 1–${regression.row})</button>`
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
    ${alignedHtml}
    ${focusNote}
    ${first
      ? `<div class="findings-list">${renderFindingButton(first.finding, first.index, selection)}</div>`
      : regression ? `<p>${esc(regression.message)}</p>` : ''}
  </div>`;
}
