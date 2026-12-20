import type { AlternativeReplayOutcome } from '../core/alternative-replay';
import { formatToken } from '../core/parse';
import { CHECK_LABELS } from '../core/repair-diff';
import { esc } from './escape';

function formatPos(positions?: number[]): string {
  if (!positions?.length) return '';
  const sorted = [...positions].sort((a, b) => a - b);
  return sorted.length === 1 ? `${sorted[0]}` : `${sorted[0]}–${sorted[sorted.length - 1]}`;
}

function formatOrigin(origin?: { row: number; gap: number }): string {
  if (!origin) return 'unknown origin';
  return origin.row === 0
    ? `foundation gap ${origin.gap}`
    : `row ${origin.row} input gap ${origin.gap}`;
}

export function renderReplayOptionBadgeHtml(outcome: AlternativeReplayOutcome | undefined): string {
  if (!outcome) return '';
  if (outcome.status === 'unavailable') {
    return '<span class="badge badge-unavailable alt-replay-badge">! Unavailable</span>';
  }
  if (outcome.status === 'regression') {
    const first = outcome.firstConsequence?.regression;
    const text = first?.kind === 'loss' ? '▲ Marker consumed' : '! New regression';
    return `<span class="badge badge-unavailable alt-replay-badge">${text}</span>`;
  }
  const shifted = outcome.shiftedMarkers.length > 0
    ? ' <span class="badge badge-unchecked alt-replay-badge">◆ Shifted</span>'
    : '';
  return `<span class="badge badge-pass alt-replay-badge">✓ No new regression</span>${shifted}`;
}

export function renderAlternativeReplayDetailHtml(
  outcome: AlternativeReplayOutcome | undefined,
  consequenceFocused: boolean,
): string {
  if (!outcome) return '';

  if (outcome.status === 'unavailable') {
    return `
      <div class="alt-replay-box alt-unsupported" data-alt-replay-status="unavailable" role="status">
        <div class="alt-detail-head">
          <strong>Excerpt replay</strong>
          <span class="badge badge-unavailable">! Replay unavailable</span>
        </div>
        <p>${esc(outcome.reason)}</p>
        <p class="panel-note alt-disclaimer">Read-only check — working draft, Intent Tests, baseline, and undo stack unchanged.</p>
      </div>
    `;
  }

  const countsText = outcome.rowCountsAfter.join(', ');
  const localChecks = outcome.localRow.checks;
  const shiftedHtml = outcome.shiftedMarkers.length
    ? `<div class="alt-replay-section" data-alt-shifted>
        <strong>Marker positions that shifted:</strong>
        <ul class="alt-replay-list">${outcome.shiftedMarkers.map(s => (
          `<li>Row ${s.row} ${s.field === 'inputGap' ? 'input' : 'output'}: <code>${esc(s.label ?? `${s.before ?? 'none'} → ${s.after ?? 'none'}`)}</code></li>`
        )).join('')}</ul>
      </div>`
    : '';

  const preExistingHtml = outcome.preExistingFindings.length
    ? `<div class="alt-replay-section" data-alt-preexisting>
        <strong>Pre-existing findings (unchanged from draft):</strong>
        <ul class="alt-replay-list">${outcome.preExistingFindings.map(f => (
          `<li>Row ${f.row} [${esc(f.rule)}]: ${esc(f.message)}</li>`
        )).join('')}</ul>
      </div>`
    : '';

  let consequenceHtml = '<p class="alt-replay-ok"><strong>No new regression in the entered excerpt.</strong></p>';
  let witnessBtn = '';
  if (outcome.firstConsequence) {
    const fc = outcome.firstConsequence;
    const reg = fc.regression;
    const op = fc.finding?.operation;
    const posText = formatPos(fc.finding?.positions ?? reg.positions);
    const originText = fc.finding?.markerOrigin ? formatOrigin(fc.finding.markerOrigin) : '';
    const gapShift = fc.previousGap !== null && fc.candidateGap !== null
      ? `Gap ${fc.previousGap} → ${fc.candidateGap}`
      : '';
    const label = reg.kind === 'loss'
      ? `▲ Consumed marker — Row ${reg.row}`
      : `! New ${reg.rule in CHECK_LABELS ? CHECK_LABELS[reg.rule as keyof typeof CHECK_LABELS] : reg.rule} ${reg.kind} — Row ${reg.row}`;
    const opMeta = op
      ? `Token ${formatToken(op.source.token)} (instr #${op.instruction})`
      : '';
    const details = [
      opMeta,
      posText ? `physical ${posText}` : '',
      originText ? `origin: ${originText}` : '',
      gapShift,
    ].filter(Boolean).join(' · ');
    const canInspect = Boolean(fc.candidateRow && op && posText);
    const inspectBtn = canInspect
      ? `<button
          type="button"
          class="btn btn-small ${consequenceFocused ? 'btn-primary' : ''}"
          aria-pressed="${consequenceFocused}"
          data-action="inspect-alt-consequence"
        >${consequenceFocused ? `Showing candidate Row ${reg.row}` : `Inspect candidate Row ${reg.row}`}</button>`
      : '';

    consequenceHtml = `
      <div class="alt-consequence-card" data-alt-consequence-row="${reg.row}" data-alt-consequence-kind="${reg.kind}">
        <p class="alt-consequence-title"><strong>First new consequence:</strong> ${esc(label)}</p>
        <p class="alt-consequence-msg">${esc(fc.finding?.message ?? reg.message)}</p>
        ${details ? `<p class="alt-consequence-meta tabular">${esc(details)}</p>` : ''}
        <div class="alt-consequence-actions">
          ${inspectBtn}
          <button type="button" class="btn btn-small" data-action="download-alt-witness">Download witness case</button>
        </div>
      </div>
    `;
    witnessBtn = '<p class="panel-note alt-disclaimer">Witness export saves the draft vs. candidate as <code>pattern-witness-case</code> v1 — separate from applying or approving a repair.</p>';
  }

  const statusBadge = outcome.status === 'regression'
    ? '<span class="badge badge-unavailable">▲ Downstream regression</span>'
    : '<span class="badge badge-pass">✓ No new regression</span>';

  return `
    <div class="alt-replay-box ${outcome.status === 'regression' ? 'alt-replay-warn' : 'alt-replay-pass'}" data-alt-replay-status="${outcome.status}" role="status">
      <div class="alt-detail-head">
        <strong>Full-excerpt replay</strong>
        ${statusBadge}
      </div>
      <p class="alt-replay-summary tabular">
        Row counts: <strong>${esc(countsText)}</strong>
        · Row ${outcome.targetRow}: count ${esc(localChecks.count.verdict)}, mirror ${esc(localChecks.mirror.verdict)}, edge ${esc(localChecks.edge.verdict)}
      </p>
      ${consequenceHtml}
      ${shiftedHtml}
      ${preExistingHtml}
      <p class="panel-note alt-disclaimer">${esc(outcome.scope)}</p>
      ${witnessBtn}
    </div>
  `;
}
