import type { AlternativeReplayOutcome } from '../core/alternative-replay';
import { compareExpectedIncreases } from '../core/expected-increases';
import type { Verdict } from '../core/model';
import { formatToken } from '../core/parse';
import type { PlacementAlternative, PlacementAlternativesResult } from '../core/placement-alternatives';
import { renderAlternativeReplayDetailHtml, renderReplayOptionBadgeHtml } from './alternative-replay';
import { esc } from './escape';
import type { ExpectedIncreaseTarget } from './expected-state';

const VERDICT_SYMBOL: Record<Verdict, string> = {
  pass: '✓',
  fail: '✕',
  unavailable: '!',
  unchecked: '—',
};

function renderVerdictBadge(label: string, verdict: Verdict): string {
  return `<span class="badge badge-${verdict}">${VERDICT_SYMBOL[verdict]} ${esc(label)}: ${esc(verdict)}</span>`;
}

export function formatChangedPositions(removed: number[], added: number[]): string {
  const rem = removed.length ? removed.map(p => `#${p}`).join(', ') : 'none';
  const add = added.length ? added.map(p => `#${p}`).join(', ') : 'none';
  return `${rem} → ${add}`;
}

export function getSelectedAlternative(
  result: PlacementAlternativesResult | null,
  selectedIndex: number | null,
): PlacementAlternative | null {
  if (!result || result.status !== 'ready' || selectedIndex === null) return null;
  return result.alternatives[selectedIndex] ?? null;
}

function renderExpectedMatchHtml(
  alt: PlacementAlternative,
  expectedTarget: ExpectedIncreaseTarget | null,
): string {
  if (!expectedTarget || expectedTarget.needsReconfirm) return '';
  const cmp = compareExpectedIncreases(alt.checkedRow, expectedTarget.positions);
  if (cmp.status === 'unset') return '';
  if (cmp.status === 'unavailable') {
    return `
      <div class="alt-expected-match">
        <span class="badge badge-unavailable">! Expected inc: unavailable</span>
        <span>${esc(cmp.reason)}</span>
      </div>
    `;
  }
  if (cmp.status === 'match') {
    return `
      <div class="alt-expected-match" data-alt-expected-status="match">
        <span class="badge badge-pass">✓ Expected inc: match</span>
        <span>Matches declared positions (${esc(cmp.expected.join(', '))}).</span>
      </div>
    `;
  }
  const missing = cmp.missing.length ? cmp.missing.map(p => `#${p}`).join(', ') : 'none';
  const unexpected = cmp.unexpected.length
    ? cmp.unexpected.map(u => `#${u.position} (${formatToken(u.token)})`).join(', ')
    : 'none';
  return `
    <div class="alt-expected-match" data-alt-expected-status="mismatch">
      <span class="badge badge-unavailable">! Expected inc: mismatch</span>
      <span>Declared: ${esc(cmp.expected.join(', '))} · Missing: ${esc(missing)} · Unexpected: ${esc(unexpected)}</span>
    </div>
  `;
}

function renderSelectedDetailHtml(
  alt: PlacementAlternative,
  expectedTarget: ExpectedIncreaseTarget | null,
  replayOutcome: AlternativeReplayOutcome | undefined,
  consequenceFocused: boolean,
): string {
  const { checks, trace } = alt.checkedRow;
  const diffText = formatChangedPositions(alt.changedPositions.removed, alt.changedPositions.added);
  return `
    <div class="alt-detail-card" data-alt-detail="${alt.positions.join(',')}">
      <div class="alt-detail-head">
        <strong>Preview [${alt.positions[0]}, ${alt.positions[1]}]</strong>
        <span class="tabular">${trace.outputWidth} output sts</span>
      </div>
      <div class="alt-detail-verdicts">
        ${renderVerdictBadge('Count', checks.count.verdict)}
        ${renderVerdictBadge('Mirror', checks.mirror.verdict)}
        ${renderVerdictBadge('Exact-edge', checks.edge.verdict)}
      </div>
      <dl class="alt-detail-grid tabular">
        <div><dt>Written</dt><dd><code>${esc(alt.text)}</code></dd></div>
        <div><dt>Changed</dt><dd>${esc(diffText)}</dd></div>
      </dl>
      ${renderExpectedMatchHtml(alt, expectedTarget)}
      ${renderAlternativeReplayDetailHtml(replayOutcome, consequenceFocused)}
      <p class="panel-note alt-disclaimer">${replayOutcome ? 'Read-only preview — draft, Intent Tests, baseline, and undo stack unchanged; separate from applying or approving a repair.' : 'Read-only local preview — draft, baseline, and undo stack unchanged; not a safe repair or downstream check.'}</p>
    </div>
  `;
}

export function renderAlternativesPanelHtml(
  rowNumber: number,
  result: PlacementAlternativesResult | null,
  selectedIndex: number | null,
  expectedTarget: ExpectedIncreaseTarget | null,
  replays: AlternativeReplayOutcome[] | null = null,
  consequenceFocused = false,
): string {
  const closeBtn = result
    ? '<button type="button" class="btn btn-small" data-action="close-alternatives">Close</button>'
    : '';

  let bodyHtml = '';
  if (result) {
    const scopeHtml = `<p class="panel-note alt-scope">${esc(result.scope)}</p>`;
    if (result.status === 'unsupported') {
      bodyHtml = `
        ${scopeHtml}
        <div class="alt-status-box alt-unsupported" role="status" data-alternatives-status="unsupported">
          <span class="badge badge-unavailable">! Unsupported</span>
          <p>${esc(result.reason)}</p>
        </div>
      `;
    } else if (result.alternatives.length === 0) {
      bodyHtml = `
        ${scopeHtml}
        <div class="alt-status-box alt-empty" role="status" data-alternatives-status="empty">
          <span class="badge badge-unchecked">— 0 alternatives</span>
          <p>0 other passing placements found (${result.evaluatedPairs} pairs evaluated, excluding [${result.originalPositions.join(', ')}]).</p>
        </div>
      `;
    } else {
      const selectedAlt = getSelectedAlternative(result, selectedIndex);
      const selectedReplay = selectedIndex !== null && replays ? replays[selectedIndex] : undefined;
      const itemsHtml = result.alternatives.map((alt, idx) => {
        const active = selectedIndex === idx;
        const diff = formatChangedPositions(alt.changedPositions.removed, alt.changedPositions.added);
        const replayBadge = renderReplayOptionBadgeHtml(replays?.[idx]);
        return `
          <button
            type="button"
            class="alt-option-btn ${active ? 'active' : ''}"
            aria-pressed="${active}"
            data-action="select-alternative"
            data-alt-index="${idx}"
            data-positions="${alt.positions.join(',')}"
          >
            <span class="alt-option-top">
              <strong class="tabular">[${alt.positions[0]}, ${alt.positions[1]}]</strong>
              <span class="alt-option-count tabular">${alt.outputWidth} output sts</span>
            </span>
            <code class="alt-option-code">${esc(alt.text)}</code>
            <span class="alt-option-diff tabular">Changed: ${esc(diff)}</span>
            ${replayBadge ? `<span class="alt-option-badges">${replayBadge}</span>` : ''}
          </button>
        `;
      }).join('');

      const replayBtn = `<button type="button" class="btn btn-small ${replays ? '' : 'btn-primary'}" data-action="replay-alternatives">${replays ? 'Re-run excerpt replay' : `Replay all (${result.alternatives.length}) through excerpt`}</button>`;
      bodyHtml = `
        ${scopeHtml}
        <p class="alt-count-note" role="status" data-alternatives-status="ready">
          <strong>${result.alternatives.length}</strong> other passing ${result.alternatives.length === 1 ? 'placement' : 'placements'}
          (${result.evaluatedPairs} of ${result.totalPairs} pairs evaluated; excluding [${result.originalPositions.join(', ')}]).
        </p>
        <div class="alt-replay-bar">${replayBtn}</div>
        <div class="alt-list" role="group" aria-label="Passing alternative placements for Row ${result.row}">
          ${itemsHtml}
        </div>
        ${selectedAlt ? renderSelectedDetailHtml(selectedAlt, expectedTarget, selectedReplay, consequenceFocused) : ''}
      `;
    }
  }

  return `
    <section class="panel alternatives-panel" aria-label="Alternative placements">
      <div class="panel-header" style="margin-bottom:6px">
        <h3 class="expected-inc-title">Alternative placements · Row ${rowNumber}</h3>
        <div style="display:flex; gap:6px; align-items:center;">
          <span class="expected-scope-tag">Read-only</span>
          ${closeBtn}
        </div>
      </div>
      <p class="panel-note" style="margin:0 0 8px">Search other two-increase placements on this row without changing your draft, baseline, or undo stack.</p>
      <div class="alt-actions">
        <button type="button" class="btn btn-small" data-action="find-alternatives">Find another passing placement</button>
      </div>
      ${bodyHtml}
    </section>
  `;
}
