import type { CheckName, Finding, PatternInput, Report, Side, Verdict } from '../core/model';
import { formatToken } from '../core/parse';
import type { RepairResult } from '../core/repair';
import { renderBalanceAuditHtml } from './balance';
import type { Selection } from './diagram';
import { dirLabel, esc } from './escape';
import { renderOpAuditHtml, type OpAuditFilter } from './op-audit';
import { renderReplayVisualDiff } from './replay-diagram';

const CHECK_LABELS: Record<CheckName, string> = {
  count: 'count',
  mirror: 'mirror shaping',
  edge: 'exact-edge widening',
  edgeDec: 'exact-edge narrowing',
  singleEdge: 'single-edge widening',
};

const VERDICT_SYMBOL: Record<string, string> = {
  pass: '✓ ',
  fail: '✕ ',
  unavailable: '! ',
  loss: '▲ ',
  blocked: '! ',
  unchecked: '— ',
  none: '— ',
};

function badgeHtml(verdict: Verdict | 'loss' | 'blocked' | 'none', text?: string): string {
  const label = text ?? verdict;
  const sym = VERDICT_SYMBOL[verdict] ?? '';
  return `<span class="badge badge-${verdict}">${sym}${esc(label)}</span>`;
}

export function renderFindingButton(finding: Finding, index: number, selection: Selection | null): string {
  const selected = selection?.row === finding.row && selection.findingIndex === index;
  const positions = [...(finding.positions ?? [])].sort((a, b) => a - b);
  const posText = positions.length
    ? `Physical ${positions.length === 1 ? 'stitch' : 'stitches'} ${positions.join('–')}`
    : '';
  const operation = finding.operation;
  const instText = operation
    ? `Instruction #${operation.instruction} (${operation.source.token})`
    : finding.source ? `Token ${finding.source.token}` : '';
  const meta = [posText, instText].filter(Boolean).join(' · ');
  return `
    <button type="button" class="finding-btn ${selected ? 'selected' : ''}" aria-pressed="${selected}"
      data-action="select-finding" data-row="${finding.row}" data-finding-index="${index}"
      data-positions="${positions.join(',')}" data-instruction="${operation?.instruction ?? ''}">
      ${badgeHtml(finding.kind, finding.rule)}
      <span class="finding-body">
        ${esc(finding.message)}
        ${meta ? `<span class="finding-sub">${esc(meta)}</span>` : ''}
      </span>
    </button>
  `;
}

export function renderVerdictsHtml(
  pattern: PatternInput,
  report: Report,
  selection: Selection | null,
  copyNotice = '',
  auditOptions?: { balanceOpen: boolean; opOpen: boolean; opRowIndex: number; opFilter: OpAuditFilter; includeAudits?: boolean },
): string {
  let stoppedHtml = '';
  if (report.stopped) {
    const s = report.stopped;
    const locParts = [];
    if (s.row > 0) locParts.push(`Row ${s.row}`);
    else locParts.push('Foundation setup');
    if (s.source) locParts.push(`token “${esc(formatToken(s.source.token))}” at chars ${s.source.start + 1}–${s.source.end}`);
    if (s.positions?.length) locParts.push(`physical stitches ${s.positions.join(', ')}`);
    stoppedHtml = `
      <div class="stopped-banner" role="alert">
        <strong>Tracing stopped — ${locParts.join(' · ')}</strong>
        ${esc(s.message)}
        ${s.source ? ` <span class="stopped-token">${esc(formatToken(s.source.token))}</span>` : ''}
      </div>
    `;
  }

  const rowsHtml = report.rows.map(row => {
    const findingsHtml = row.findings.length
      ? `
        <div class="findings-list">
          ${row.findings.map((finding, index) => renderFindingButton(finding, index, selection)).join('')}
        </div>
      `
      : '';

    const rowInput = pattern.rows[row.number - 1];
    const quickSwitch = rowInput?.mirror && !rowInput.edge
      ? `<button type="button" class="btn btn-small" data-action="switch-rule" data-index="${row.number - 1}" data-to="edge">Switch to exact-edge</button>`
      : rowInput?.edge && !rowInput.mirror
        ? `<button type="button" class="btn btn-small" data-action="switch-rule" data-index="${row.number - 1}" data-to="mirror">Switch to mirror</button>`
        : '';

    return `
      <div class="row-verdict-box" data-verdict-row="${row.number}">
        <div class="row-verdict-head">
          <div>
            <strong>Row ${row.number}</strong>
            <span class="dir-pill">${dirLabel(row.trace.direction)}</span>
            <span class="panel-note" style="margin-left:6px">
              <code>${esc(rowInput?.text ?? '')}</code>
            </span>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            ${quickSwitch}
            <span class="panel-note" style="margin:0">${row.trace.outputWidth} output sts</span>
          </div>
        </div>
        <div class="check-pills">
          <div class="check-pill" data-check="count" data-row="${row.number}">
            <div class="check-pill-top">
              <span>Count</span>
              ${badgeHtml(row.checks.count.verdict)}
            </div>
            <p class="check-pill-msg">${esc(row.checks.count.message)}</p>
          </div>
          <div class="check-pill" data-check="mirror" data-row="${row.number}">
            <div class="check-pill-top">
              <span>Mirror shaping</span>
              ${badgeHtml(row.checks.mirror.verdict)}
            </div>
            <p class="check-pill-msg">${esc(row.checks.mirror.message)}</p>
          </div>
          <div class="check-pill" data-check="edge" data-row="${row.number}">
            <div class="check-pill-top">
              <span>Exact-edge</span>
              ${badgeHtml(row.checks.edge.verdict)}
            </div>
            <p class="check-pill-msg">${esc(row.checks.edge.message)}</p>
          </div>
          ${row.checks.edgeDec.verdict !== 'unchecked' ? `
          <div class="check-pill" data-check="edgeDec" data-row="${row.number}">
            <div class="check-pill-top">
              <span>Edge decrease</span>
              ${badgeHtml(row.checks.edgeDec.verdict)}
            </div>
            <p class="check-pill-msg">${esc(row.checks.edgeDec.message)}</p>
          </div>` : ''}
          ${row.checks.singleEdge.verdict !== 'unchecked' ? `
          <div class="check-pill" data-check="singleEdge" data-row="${row.number}">
            <div class="check-pill-top">
              <span>Single edge</span>
              ${badgeHtml(row.checks.singleEdge.verdict)}
            </div>
            <p class="check-pill-msg">${esc(row.checks.singleEdge.message)}</p>
          </div>` : ''}
        </div>
        ${findingsHtml}
      </div>
    `;
  }).join('');

  return `
    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Checks &amp; findings</h2>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <span class="panel-note" style="margin:0">Click a finding to highlight its stitch</span>
          <button type="button" class="btn btn-small" data-action="copy-report">${copyNotice ? esc(copyNotice) : 'Copy report'}</button>
        </div>
      </div>
      ${stoppedHtml}
      <div class="verdict-summary-grid">${rowsHtml}</div>
      ${auditOptions?.includeAudits === false ? '' : renderBalanceAuditHtml(report.rows, auditOptions?.balanceOpen ?? false)}
      ${auditOptions?.includeAudits === false ? '' : renderOpAuditHtml(pattern, report.rows, auditOptions?.opRowIndex ?? 0, auditOptions?.opFilter ?? 'shaping', auditOptions?.opOpen ?? false)}
      <div class="scope-footnote">
        <strong>Claim scope:</strong> Verdicts apply strictly to the declared rule(s) on this entered excerpt with uncounted turning chains. Passing a rule does not certify the whole crochet pattern.
      </div>
    </div>
  `;
}

export function renderRepairHtml(
  report: Report,
  repairRowIndex: number,
  preserve: Side,
  repair: RepairResult | null,
): string {
  const rowOptions = report.rows.map(r => (
    `<option value="${r.number - 1}" ${r.number - 1 === repairRowIndex ? 'selected' : ''}>Row ${r.number}</option>`
  )).join('');

  let bodyHtml = '';
  if (!report.rows.length) {
    bodyHtml = `<p class="panel-note">Repair replay runs after at least one valid row is traced.</p>`;
  } else if (repair) {
    const targetLoss = repair.candidate?.regressions.some(reg => reg.row === repair.row && reg.kind === 'loss');
    const statusBadge =
      repair.status === 'safe' ? badgeHtml('pass', 'Safe to apply')
      : repair.status === 'blocked' ? badgeHtml('blocked', targetLoss ? 'Blocked — marker loss on edited row' : 'Blocked — downstream regression')
      : repair.status === 'already-passing' ? badgeHtml('pass', 'Already passing')
      : repair.status === 'unavailable' ? badgeHtml('unavailable', 'Unavailable')
      : badgeHtml('none', 'No single-move fix');

    let detailHtml = '';
    if (repair.candidate) {
      const c = repair.candidate;
      const markerItems = c.markerChanges.map(mc => {
        const range = mc.label ? esc(mc.label) : `${mc.before ?? 'none'}</code> → <code>${mc.after ?? 'none'}`;
        return `<li>Row ${mc.row} ${mc.field === 'inputGap' ? 'input gap' : 'output gap'}: <code>${range}</code></li>`;
      });
      const checkItems = c.checkChanges.map(cc => {
        const tag = cc.regressed ? ' <strong>(regression)</strong>' : '';
        return `<li>Row ${cc.row} ${CHECK_LABELS[cc.rule]}: <code>${cc.before}</code> → <code>${cc.after}</code>${tag}</li>`;
      });
      const regressionItems = c.regressions.map(reg => (
        `<li><strong>Row ${reg.row} (${reg.rule}):</strong> ${esc(reg.message)}</li>`
      ));
      const newFindingsNote = c.newDownstreamFindings.length
        ? `<p class="panel-note">New downstream findings introduced by replay: <strong>${c.newDownstreamFindings.length}</strong>.</p>`
        : '';
      const unchangedNote = c.unchangedFindings.length
        ? `<p class="panel-note">Unchanged existing findings remaining visible: ${c.unchangedFindings.length}.</p>`
        : '';

      const moveDesc = c.move.kind === 'dec'
        ? `move dec #${c.move.fromPosition}–${c.move.fromPosition + 1} → #${c.move.toPosition}–${c.move.toPosition + 1}`
        : `move inc #${c.move.fromPosition} → #${c.move.toPosition}`;
      detailHtml = `
        <div class="repair-diff-grid">
          <div class="code-compare">
            <small>Original row ${c.row}</small>
            ${esc(c.originalText)}
          </div>
          <div class="code-compare">
            <small>Proposed row ${c.row} (${moveDesc})</small>
            ${esc(c.proposedText)}
          </div>
        </div>
        ${renderReplayVisualDiff(c)}
        ${regressionItems.length ? `<div><strong>Replay consequences:</strong><ul class="replay-list">${regressionItems.join('')}</ul></div>` : ''}
        ${markerItems.length ? `<div style="margin-top:8px"><strong>Marker shifts across replay:</strong><ul class="replay-list">${markerItems.join('')}</ul></div>` : ''}
        ${checkItems.length ? `<div style="margin-top:8px"><strong>Verdict changes across replay:</strong><ul class="replay-list">${checkItems.join('')}</ul></div>` : ''}
        ${newFindingsNote}
        ${unchangedNote}
        <div style="margin-top:12px; display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
          <button
            type="button"
            class="btn ${repair.canApply ? 'btn-safe' : ''}"
            data-action="apply-repair"
            ${repair.canApply ? '' : 'disabled'}
          >${repair.canApply ? 'Apply verified repair' : 'Apply blocked'}</button>
          <span class="panel-note" style="margin:0">
            ${repair.canApply
              ? 'Applying updates row text explicitly and re-runs all checks.'
              : 'Resolve the replay findings before applying.'}
          </span>
        </div>
      `;
    } else if (repair.partialFixes.length) {
      const partialHeading = repair.partialFixes.length >= 2
        ? 'Conflicting single-rule moves (not applied):'
        : 'Partial single-rule move (not applied):';
      const PARTIAL_LABELS: Record<string, string> = {
        mirror: 'Mirror shaping',
        edge: 'Exact-edge widening',
        edgeDec: 'Exact-edge narrowing',
        singleEdge: 'Single-edge widening',
      };
      const partialList = repair.partialFixes.map(pf => (
        `<li><strong>${esc(PARTIAL_LABELS[pf.rule] ?? pf.rule)} alone:</strong> move inc #${pf.fromPosition} → #${pf.toPosition} (<code>${esc(pf.proposedText)}</code>)</li>`
      )).join('');
      detailHtml = `<div style="margin-top:8px"><strong>${partialHeading}</strong><ul class="replay-list">${partialList}</ul></div>`;
    }

    const swapAuditHtml = repair.pairsScanned > 0
      ? `
        <details class="swaps-details">
          <summary>Audit log: ${repair.pairsScanned} candidate swap ${repair.pairsScanned === 1 ? 'pair' : 'pairs'} scanned · ${repair.evaluatedSwaps.length} replayed</summary>
          ${repair.evaluatedSwaps.length
            ? `<table class="swaps-table">
                <thead><tr><th>Swap</th><th>Proposed row</th><th>Verdict</th><th>Replay result</th></tr></thead>
                <tbody>
                  ${repair.evaluatedSwaps.map(s => `
                    <tr>
                      <td><code>${s.kind === 'dec' ? `dec #${s.fromPosition}–${s.fromPosition + 1} → #${s.toPosition}–${s.toPosition + 1}` : `#${s.fromPosition} → #${s.toPosition}`}</code></td>
                      <td><code>${esc(s.proposedText)}</code></td>
                      <td>${badgeHtml(s.status === 'safe' ? 'pass' : 'blocked', s.status)}</td>
                      <td>${esc(s.summary)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>`
            : `<p class="panel-note" style="margin:6px 0 0">Every candidate pair failed local checks in O(W), so no downstream replay was needed.</p>`}
        </details>
      `
      : '';

    bodyHtml = `
      <div class="repair-box ${repair.status}" data-repair-status="${repair.status}">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; align-items:center; margin-bottom:6px;">
          <strong>Row ${repair.row} repair replay</strong>
          ${statusBadge}
        </div>
        <p style="margin:0; font-size:13px;">${esc(repair.reason)}</p>
        ${detailHtml}
        ${swapAuditHtml}
      </div>
    `;
  }

  const stoppedRowNote = report.stopped && report.stopped.row > 0 && report.rows.length > 0
    ? `<p class="panel-note">Rows from row ${report.stopped.row} onward are unavailable for repair until tracing succeeds.</p>`
    : '';

  return `
    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Repair replay</h2>
        <span class="panel-note" style="margin:0">Single-increase or single-decrease move replayed from foundation</span>
      </div>
      <div class="repair-controls">
        <label for="repair-row-select"><strong>Target row</strong></label>
        <select id="repair-row-select" data-field="repair-row" ${report.rows.length ? '' : 'disabled'}>${rowOptions}</select>
        <label for="repair-preserve-select"><strong>Preserve side</strong></label>
        <select id="repair-preserve-select" data-field="repair-preserve">
          <option value="left" ${preserve === 'left' ? 'selected' : ''}>Left side</option>
          <option value="right" ${preserve === 'right' ? 'selected' : ''}>Right side</option>
        </select>
      </div>
      ${stoppedRowNote}
      ${bodyHtml}
    </div>
  `;
}
