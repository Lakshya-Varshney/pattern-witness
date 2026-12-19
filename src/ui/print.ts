import type { BaselineComparison, BaselineSnapshot } from '../core/baseline';
import type { CheckedRow, PatternInput, Report, RowInput, Stitch } from '../core/model';
import { formatToken } from '../core/parse';
import type { RepairResult } from '../core/repair';
import { CHECK_LABELS } from '../core/repair-diff';
import { dirWords, esc } from './escape';

const PLAIN_US: Record<Stitch, string> = {
  sc: 'single crochet',
  inc: 'increase (2 sc in 1 stitch)',
  inc3: '3-stitch increase (3 sc in 1 stitch)',
  dec: 'decrease (sc2tog)',
};

function expandPlainUs(row: CheckedRow): string {
  const ops = row.trace.operations;
  const parts: string[] = [];
  let i = 0;
  while (i < ops.length) {
    const stitch = ops[i].stitch;
    let count = 1;
    while (i + count < ops.length && ops[i + count].stitch === stitch) count++;
    if (stitch === 'sc') {
      parts.push(count === 1 ? 'sc 1' : `sc ${count}`);
    } else if (stitch === 'inc') {
      parts.push(count === 1 ? 'inc 1' : `inc in next ${count} sts`);
    } else if (stitch === 'inc3') {
      parts.push(count === 1 ? 'inc3 (3 sc in 1 st)' : `inc3 in next ${count} sts`);
    } else {
      parts.push(count === 1 ? 'dec 1 (sc2tog)' : `dec ${count} times`);
    }
    i += count;
  }
  return parts.join(', ');
}

function firstFailingIndex(report: Report): number {
  const idx = report.rows.findIndex(r =>
    r.checks.count.verdict === 'fail'
    || r.checks.mirror.verdict === 'fail'
    || r.checks.edge.verdict === 'fail'
    || r.checks.edgeDec.verdict === 'fail'
    || r.checks.singleEdge.verdict === 'fail'
    || r.checks.mirror.verdict === 'unavailable'
    || r.trace.lostGaps.length > 0,
  );
  return idx === -1 ? report.rows.length - 1 : idx;
}

function renderCard(
  title: string,
  subtitle: string,
  pattern: PatternInput,
  report: Report,
  throughIndex: number,
  note?: string,
): string {
  const markerText = pattern.marker.trim() ? `after stitch ${esc(pattern.marker.trim())}` : 'none';
  const listItems = report.rows.slice(0, throughIndex + 1).map(row => {
    const input = pattern.rows[row.number - 1];
    const replaceNote = input?.replacement.trim()
      ? `Place replacement marker after stitch ${esc(input.replacement.trim())} before working. `
      : '';
    const turningNote = input?.setup === 'uncounted' ? 'Work the uncounted turning chain. ' : '';
    const gapText = row.trace.lostGaps.length > 0 && row.trace.outputGaps.length === 0
      ? 'marker consumed by decrease'
      : row.trace.outputGaps.length === 0
        ? 'no marker'
        : `marker after stitch ${row.trace.outputGaps.join(', ')}${row.trace.lostGaps.length ? ` (lost: ${row.trace.lostGaps.map(l => l.gap).join(', ')})` : ''}`;
    const mirrorWarn = row.checks.mirror.verdict === 'unavailable'
      ? ` Mirror check unavailable (${esc(row.checks.mirror.message)})`
      : '';
    return `
      <li>
        <strong>Row ${row.number} (${dirWords(row.trace.direction)}):</strong>
        ${replaceNote}${turningNote}<code>${esc(input?.text ?? '')}</code>
        — ${esc(expandPlainUs(row))}
        (${row.trace.outputWidth} sts out; ${gapText}).${mirrorWarn}
      </li>
    `;
  }).join('');

  const stoppedNotice = report.stopped
    ? `<p style="margin-top:10px; color:#8f1d1d;"><strong>Tracing stopped at Row ${report.stopped.row}:</strong> ${esc(report.stopped.message)}${report.stopped.source ? ` (token <code>${esc(formatToken(report.stopped.source.token))}</code>)` : ''}</p>`
    : '';

  return `
    <section class="sampler-card">
      <h3>${esc(title)}</h3>
      <p><strong>${esc(subtitle)}</strong></p>
      <p>Foundation: ${esc(pattern.width)} stitches · Marker: ${markerText} · First direction: ${dirWords(pattern.direction)}</p>
      <p><em>Convention: Turning chains are uncounted in this notation.</em></p>
      <p><em>US terms: sc = ${PLAIN_US.sc}; inc = ${PLAIN_US.inc}; inc3 = ${PLAIN_US.inc3}; dec = ${PLAIN_US.dec}.</em></p>
      <ol>${listItems}</ol>
      ${stoppedNotice}
      ${note ? `<p style="margin-top:10px"><strong>Note:</strong> ${esc(note)}</p>` : ''}
    </section>
  `;
}

export function renderPrintCardsHtml(
  pattern: PatternInput,
  report: Report,
  repair: RepairResult | null,
): string {
  if (!report.rows.length) {
    const reason = report.stopped ? ` ${esc(report.stopped.message)}` : '';
    return `<section class="sampler-card"><h3>Sampler card unavailable</h3><p>Fix the input error before printing instructions.${reason}</p></section>`;
  }

  let throughIndex = firstFailingIndex(report);
  const candidate = repair?.candidate;
  if (candidate) {
    const affectedRow = candidate.regressions[0]?.row ?? candidate.row;
    throughIndex = Math.max(throughIndex, Math.min(affectedRow - 1, report.rows.length - 1));
  }

  const cards: string[] = [
    renderCard(
      'Original sampler',
      `Through row ${throughIndex + 1}`,
      pattern,
      report,
      throughIndex,
    ),
  ];

  if (repair && candidate) {
    const label = repair.canApply
      ? 'Corrected sampler (verified safe in replay)'
      : 'Candidate preview (BLOCKED — do not apply)';
    const afterThrough = Math.min(throughIndex, candidate.afterReport.rows.length - 1);
    const { kind, fromPosition, toPosition } = candidate.move;
    const moveLabel = kind === 'dec'
      ? `Move decrease from physical ${fromPosition}–${fromPosition + 1} to ${toPosition}–${toPosition + 1}`
      : `Move increase from physical ${fromPosition} to ${toPosition}`;
    cards.push(
      renderCard(
        label,
        moveLabel,
        candidate.proposedPattern,
        candidate.afterReport,
        afterThrough,
        repair.reason,
      ),
    );
  }

  return `<div class="sampler-grid">${cards.join('')}</div>`;
}

function describeDeclaredRules(row: RowInput): string {
  const rules: string[] = [];
  rules.push(row.expected.trim() ? `count ${row.expected.trim()}` : 'count unchecked');
  if (row.mirror) rules.push('mirror shaping');
  if (row.edge) rules.push('exact-edge widening');
  if (row.edgeDec) rules.push('exact-edge narrowing');
  if (row.singleEdge === 'left' || row.singleEdge === 'right') {
    rules.push(`single-edge widening (${row.singleEdge})`);
  }
  return rules.join(', ');
}

function formatGaps(gaps: number[]): string {
  return gaps.length ? `gap ${gaps.join(', ')}` : 'none';
}

function formatFindingPositions(positions?: number[]): string {
  if (!positions?.length) return '';
  const sorted = [...positions].sort((a, b) => a - b);
  return `Physical ${sorted.length === 1 ? 'stitch' : 'stitches'} ${sorted.join('–')}`;
}

export function renderBaselineWitnessHtml(
  baseline: BaselineSnapshot | null,
  draft: PatternInput,
  draftReport: Report,
  comparison: BaselineComparison | null,
): string {
  if (!baseline || !comparison) {
    return `<section class="sampler-card witness-card"><h3>Comparison witness unavailable</h3><p>Pin a traceable baseline before printing a comparison witness.</p></section>`;
  }
  if (comparison.status === 'paused') {
    const why = comparison.reason === 'structure'
      ? 'The row structure changed.'
      : 'The foundation, row settings, or declared rules changed.';
    return `<section class="sampler-card witness-card"><h3>Comparison witness unavailable</h3><p><strong>Comparison paused.</strong> ${why} No completed comparison verdict can be printed.</p></section>`;
  }
  if (comparison.status === 'stopped') {
    const { finding } = comparison;
    const loc = finding.row > 0 ? `Row ${finding.row}` : 'Foundation setup';
    const token = finding.source ? ` (token <code>${esc(formatToken(finding.source.token))}</code>)` : '';
    return `<section class="sampler-card witness-card"><h3>Comparison witness unavailable</h3><p><strong>Draft trace stopped at ${loc}.</strong> ${esc(finding.message)}${token} No completed comparison verdict can be printed.</p></section>`;
  }

  const markerText = draft.marker.trim() ? `after stitch ${esc(draft.marker.trim())}` : 'none';
  const countList = draftReport.rows.map(row => row.trace.outputWidth).join(', ');
  const countLine = comparison.allCountsMatch
    ? `All output counts match the baseline (${countList}).`
    : 'Output counts changed from the baseline.';
  const first = comparison.firstRegression;
  const firstFinding = comparison.firstFinding?.finding;

  let consequenceHtml = `<div class="witness-consequence"><strong>First new consequence:</strong> None. No new failures, unavailable checks, trace stops, or marker losses were introduced under the declared rules.</div>`;
  if (first) {
    const kindLabels = {
      stopped: 'Tracing stopped',
      loss: 'Marker consumed',
      fail: 'Declared check failed',
      unavailable: 'Declared check unavailable',
    } as const;
    const ruleLabel = first.rule in CHECK_LABELS
      ? CHECK_LABELS[first.rule as keyof typeof CHECK_LABELS]
      : first.rule;
    const op = firstFinding?.operation;
    const opText = op
      ? `Written instruction #${op.instruction} (${formatToken(op.source.token)}${op.repeatCount > 1 ? `, #${op.repeatIndex} of ${op.repeatCount}` : ''})`
      : firstFinding?.source
        ? `Token ${formatToken(firstFinding.source.token)}`
        : '';
    const posText = formatFindingPositions(firstFinding?.positions ?? first.positions);
    const meta = [opText, posText].filter(Boolean).join(' · ');
    consequenceHtml = `
      <div class="witness-consequence">
        <p><strong>First new consequence — Row ${first.row} · ${esc(kindLabels[first.kind])} (${esc(ruleLabel)})</strong></p>
        <p>${esc(firstFinding?.message ?? first.message)}</p>
        ${meta ? `<p><strong>Location:</strong> ${esc(meta)}</p>` : ''}
      </div>
    `;
  }

  const rowChangesByNum = new Map(comparison.rows.map(row => [row.number, row]));
  const tableRows = draftReport.rows.map((afterRow, index) => {
    const beforeRow = baseline.report.rows[index];
    const baseInput = baseline.pattern.rows[index];
    const draftInput = draft.rows[index];
    const changed = rowChangesByNum.get(afterRow.number);
    const edited = baseInput.text !== draftInput.text;
    const replaceNote = draftInput.replacement.trim()
      ? `<div class="witness-meta">Replacement marker: after stitch ${esc(draftInput.replacement.trim())}</div>`
      : '';
    const beforeIn = formatGaps(beforeRow.trace.inputGaps);
    const afterIn = formatGaps(afterRow.trace.inputGaps);
    const beforeOut = formatGaps(beforeRow.trace.outputGaps);
    const afterOut = formatGaps(afterRow.trace.outputGaps);
    const lostNote = afterRow.trace.lostGaps.length
      ? ` <span class="witness-tag">LOST ${afterRow.trace.lostGaps.map(l => l.gap).join(', ')}</span>`
      : '';
    const verdictItems = changed?.checkChanges.map(cc => (
      `<div>${esc(CHECK_LABELS[cc.rule])}: ${esc(cc.before)} → <strong>${esc(cc.after)}</strong></div>`
    )).join('') || '<div>No verdict change</div>';
    const placementNote = changed?.placementDiff
      ? `<div class="witness-meta"><strong>Placement review:</strong> baseline [${changed.placementDiff.removed.map(it => `${esc(it.stitch)}@${it.positions.join('–')}`).join(', ') || 'none'}] → draft [${changed.placementDiff.added.map(it => `${esc(it.stitch)}@${it.positions.join('–')}`).join(', ') || 'none'}]</div>`
      : '';
    const countCell = beforeRow.trace.outputWidth === afterRow.trace.outputWidth
      ? `${beforeRow.trace.outputWidth} → ${afterRow.trace.outputWidth} (same)`
      : `<strong>${beforeRow.trace.outputWidth} → ${afterRow.trace.outputWidth}</strong>`;
    const inMarker = beforeIn === afterIn ? `In: ${afterIn}` : `In: <strong>${beforeIn} → ${afterIn}</strong>`;
    const outMarker = beforeOut === afterOut ? `Out: ${afterOut}` : `Out: <strong>${beforeOut} → ${afterOut}</strong>`;

    return `
      <tr class="${edited ? 'witness-row-edited' : ''}">
        <td>
          <strong>Row ${afterRow.number}</strong>
          <div class="witness-meta">${dirWords(afterRow.trace.direction)}</div>
          <span class="witness-tag">${edited ? 'EDITED' : 'UNCHANGED'}</span>
        </td>
        <td>
          <div><span class="witness-meta">Pinned:</span> <code>${esc(baseInput.text)}</code></div>
          <div><span class="witness-meta">Edited:</span> <code>${esc(draftInput.text)}</code></div>
          <div class="witness-meta">Rules: ${esc(describeDeclaredRules(draftInput))}</div>
          ${replaceNote}
        </td>
        <td>${countCell}</td>
        <td><div>${inMarker}</div><div>${outMarker}${lostNote}</div></td>
        <td>${verdictItems}${placementNote}</td>
      </tr>
    `;
  }).join('');

  return `
    <section class="sampler-card witness-card">
      <header class="witness-head">
        <h3>Baseline comparison witness</h3>
        <p class="witness-verdict"><strong>${esc(countLine)}</strong> ${first ? `First new consequence in row ${first.row}.` : 'No new consequences.'}</p>
        <p>Foundation: ${esc(draft.width)} stitches · Starting marker: ${markerText} · First direction: ${dirWords(draft.direction)}</p>
        <p class="witness-meta">Turning chains are uncounted in this notation. Physical positions count from the left edge; written order alternates each row.</p>
        <p class="witness-meta">US terms: sc = ${PLAIN_US.sc}; inc = ${PLAIN_US.inc}; inc3 = ${PLAIN_US.inc3}; dec = ${PLAIN_US.dec}.</p>
      </header>
      ${consequenceHtml}
      <div class="witness-table-wrap">
        <table class="witness-table">
          <thead>
            <tr>
              <th>Row</th>
              <th>Pinned &amp; edited instructions</th>
              <th>Count out</th>
              <th>Marker trace</th>
              <th>Rule verdict change</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      <p class="witness-scope"><strong>Claim scope:</strong> This witness applies strictly to the entered excerpt, its declared rules, and uncounted turning chains. Passing a declared rule does not certify the whole crochet pattern.</p>
    </section>
  `;
}
