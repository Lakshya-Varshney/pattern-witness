import type { CheckedRow, PatternInput, Report, Stitch } from '../core/model';
import type { RepairResult } from '../core/repair';
import { dirWords, esc } from './escape';

const PLAIN_US: Record<Stitch, string> = {
  sc: 'single crochet',
  inc: 'increase (2 sc in 1 stitch)',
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
    || Boolean(r.trace.lostBy),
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
    const gapText = row.trace.lostBy
      ? 'marker consumed by decrease'
      : row.trace.outputGap === null
        ? 'no marker'
        : `marker after stitch ${row.trace.outputGap}`;
    return `
      <li>
        <strong>Row ${row.number} (${dirWords(row.trace.direction)}):</strong>
        <code>${esc(pattern.rows[row.number - 1].text)}</code>
        — ${esc(expandPlainUs(row))}
        (${row.trace.outputWidth} sts out; ${gapText}).
      </li>
    `;
  }).join('');

  return `
    <section class="sampler-card">
      <h3>${esc(title)}</h3>
      <p><strong>${esc(subtitle)}</strong></p>
      <p>Foundation: ${esc(pattern.width)} stitches · Marker: ${markerText} · First direction: ${dirWords(pattern.direction)}</p>
      <p><em>Convention: Turning chains are uncounted in this notation.</em></p>
      <p><em>US terms: sc = ${PLAIN_US.sc}; inc = ${PLAIN_US.inc}; dec = ${PLAIN_US.dec}.</em></p>
      <ol>${listItems}</ol>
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
    return `<section class="sampler-card"><h3>Sampler card unavailable</h3><p>Fix the input error before printing instructions.</p></section>`;
  }

  const throughIndex = firstFailingIndex(report);
  const cards: string[] = [
    renderCard(
      'Original sampler',
      `Through row ${throughIndex + 1}`,
      pattern,
      report,
      throughIndex,
    ),
  ];

  if (repair?.candidate) {
    const afterThrough = Math.max(throughIndex, (repair.candidate.regressions[0]?.row ?? throughIndex + 1) - 1);
    const label = repair.canApply
      ? 'Corrected sampler (verified safe in replay)'
      : 'Candidate preview (BLOCKED — do not apply)';
    cards.push(
      renderCard(
        label,
        `Move increase from physical ${repair.candidate.move.fromPosition} to ${repair.candidate.move.toPosition}`,
        repair.candidate.proposedPattern,
        repair.candidate.afterReport,
        Math.min(afterThrough, repair.candidate.afterReport.rows.length - 1),
        repair.reason,
      ),
    );
  }

  return `<div class="sampler-grid">${cards.join('')}</div>`;
}
