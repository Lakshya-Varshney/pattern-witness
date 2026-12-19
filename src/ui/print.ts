import type { CheckedRow, PatternInput, Report, Stitch } from '../core/model';
import { formatToken } from '../core/parse';
import type { RepairResult } from '../core/repair';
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
