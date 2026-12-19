import type { Direction } from '../core/model';
import {
  LAB_CHALLENGES,
  MAX_LAB_WIDTH,
  MIN_LAB_WIDTH,
  clampLabConfig,
  evaluateRuleLab,
  type LabClass,
} from '../core/rule-lab';
import { dirLabel, dirWords, esc } from './escape';

export interface RuleLabState {
  width: number;
  gap: number;
  direction: Direction;
  selectedA: number;
  selectedB: number;
  predictions: Record<string, string>;
  revealed: Record<string, boolean>;
}

export function createInitialRuleLabState(): RuleLabState {
  return {
    width: 8,
    gap: 4,
    direction: 'ltr',
    selectedA: 2,
    selectedB: 7,
    predictions: {},
    revealed: {},
  };
}

export function normalizeRuleLabState(lab: RuleLabState): RuleLabState {
  const cfg = clampLabConfig(lab.width, lab.gap, lab.direction);
  let a = Math.min(cfg.width - 1, Math.max(1, lab.selectedA));
  let b = Math.min(cfg.width, Math.max(2, lab.selectedB));
  if (a >= b) {
    a = Math.min(2, cfg.width - 1);
    b = Math.min(cfg.width, Math.max(a + 1, cfg.width - 1));
  }
  return { ...lab, ...cfg, selectedA: a, selectedB: b };
}

const CLASS_META: Record<LabClass, { short: string; label: string }> = {
  both: { short: 'BOTH', label: 'Passes both mirror shaping and exact-edge widening' },
  'mirror-only': { short: 'MIR', label: 'Passes mirror shaping only' },
  'edge-only': { short: 'EDGE', label: 'Passes exact-edge widening only' },
  neither: { short: '—', label: 'Fails both rules' },
};

function renderChallengeHtml(lab: RuleLabState): string {
  const cards = LAB_CHALLENGES.map(ch => {
    const picked = lab.predictions[ch.id] ?? '';
    const isRevealed = Boolean(lab.revealed[ch.id]);
    const matched = picked === ch.correctValue;
    const opts = ch.options.map(opt => `
      <label class="lab-radio">
        <input
          type="radio"
          name="lab-challenge-${ch.id}"
          data-field="lab-prediction"
          data-challenge-id="${ch.id}"
          value="${opt.value}"
          ${picked === opt.value ? 'checked' : ''}
        />
        <span>${esc(opt.label)}</span>
      </label>
    `).join('');
    const answerHtml = isRevealed
      ? `<div class="lab-reveal" role="status">
          <strong>${picked ? (matched ? 'Match.' : 'Different verdict.') : 'Checker verdict:'}</strong>
          ${esc(ch.explanation())}
        </div>`
      : '';
    return `
      <div class="lab-challenge-card" data-lab-challenge="${ch.id}">
        <p class="lab-challenge-title"><strong>${esc(ch.title)}</strong></p>
        <p class="panel-note" style="margin:2px 0 6px">${esc(ch.setup)}</p>
        <p style="margin:0 0 6px; font-size:12.5px;">${esc(ch.question)}</p>
        <div class="lab-radio-group">${opts}</div>
        <div class="lab-challenge-actions">
          <button type="button" class="btn btn-small" data-action="lab-reveal" data-challenge-id="${ch.id}">Reveal verdict</button>
          <button type="button" class="btn btn-small" data-action="lab-reset-challenge" data-challenge-id="${ch.id}">Reset</button>
        </div>
        ${answerHtml}
      </div>
    `;
  }).join('');

  return `
    <section class="lab-challenges" aria-label="Predict the verdict">
      <div class="lab-challenges-head">
        <strong>Predict the verdict</strong>
        <button type="button" class="btn btn-small" data-action="lab-reset-all-challenges">Reset all</button>
      </div>
      <div class="lab-challenge-grid">${cards}</div>
    </section>
  `;
}

export function renderRuleLabHtml(rawLab: RuleLabState): string {
  const lab = normalizeRuleLabState(rawLab);
  const grid = evaluateRuleLab(lab.width, lab.gap, lab.direction);
  const byKey = new Map(grid.pairs.map(p => [`${p.a},${p.b}`, p]));
  const selected = byKey.get(`${lab.selectedA},${lab.selectedB}`) ?? grid.pairs[0];

  const widthOptions = Array.from({ length: MAX_LAB_WIDTH - MIN_LAB_WIDTH + 1 }, (_, idx) => {
    const w = MIN_LAB_WIDTH + idx;
    return `<option value="${w}" ${w === lab.width ? 'selected' : ''}>${w}</option>`;
  }).join('');
  const gapOptions = Array.from({ length: lab.width - 1 }, (_, idx) => {
    const g = idx + 1;
    return `<option value="${g}" ${g === lab.gap ? 'selected' : ''}>After ${g}</option>`;
  }).join('');

  const headerCells = Array.from({ length: lab.width - 1 }, (_, idx) => {
    const b = idx + 2;
    return `<th scope="col">${b}</th>`;
  }).join('');

  const bodyRows = Array.from({ length: lab.width - 1 }, (_, rIdx) => {
    const a = rIdx + 1;
    const cells = Array.from({ length: lab.width - 1 }, (_, cIdx) => {
      const b = cIdx + 2;
      if (b <= a) return '<td class="lab-empty" aria-hidden="true"></td>';
      const pair = byKey.get(`${a},${b}`)!;
      const meta = CLASS_META[pair.classification];
      const isSelected = a === selected.a && b === selected.b;
      return `<td>
        <button
          type="button"
          class="lab-cell lab-${pair.classification} ${isSelected ? 'selected' : ''}"
          data-action="lab-select-pair"
          data-a="${a}"
          data-b="${b}"
          aria-pressed="${isSelected}"
          aria-label="Positions ${a} and ${b}: ${meta.label}"
          title="Positions ${a} & ${b}: ${esc(pair.text)} — ${meta.label}"
        >${meta.short}</button>
      </td>`;
    }).join('');
    return `<tr><th scope="row">${a}</th>${cells}</tr>`;
  }).join('');

  const stripCells = Array.from({ length: lab.width }, (_, idx) => {
    const pos = idx + 1;
    const isInc = pos === selected.a || pos === selected.b;
    const cell = `<span class="lab-pos ${isInc ? 'is-inc' : ''}" data-lab-pos="${pos}"><b>${pos}</b>${isInc ? 'inc' : 'sc'}</span>`;
    return pos === lab.gap
      ? `${cell}<span class="lab-gap" aria-label="Marker after stitch ${lab.gap}">|</span>`
      : cell;
  }).join('');

  const selectedRow = selected.report.rows[0];
  const conflictNote = grid.totals.both === 0
    ? `<p class="lab-conflict-note" role="status"><strong>Conflict in this setup:</strong> Under two <code>inc</code> operations and <code>sc</code> elsewhere at width ${grid.width} with gap ${grid.gap}, no pair passes both rules together. Stitch 1 reflects to ${2 * grid.gap + 1 - 1}, while exact edges require 1 and ${grid.width}.</p>`
    : '';

  return `
    <div class="lab-body">
      <p class="panel-note" style="margin:0 0 10px">
        Scoped to <strong>two <code>inc</code> operations and <code>sc</code> elsewhere</strong>. Exploring here does not touch your working draft, pinned baseline, or undo history.
      </p>
      <div class="lab-controls">
        <label for="lab-width-select">Width</label>
        <select id="lab-width-select" data-field="lab-width">${widthOptions}</select>
        <label for="lab-gap-select">Marker gap</label>
        <select id="lab-gap-select" data-field="lab-gap">${gapOptions}</select>
        <label for="lab-dir-select">Direction</label>
        <select id="lab-dir-select" data-field="lab-direction">
          <option value="ltr" ${lab.direction === 'ltr' ? 'selected' : ''}>L → R (left to right)</option>
          <option value="rtl" ${lab.direction === 'rtl' ? 'selected' : ''}>R → L (right to left)</option>
        </select>
      </div>

      <div class="lab-totals" data-lab-totals>
        <span><strong>${grid.totals.pairs}</strong> pairs (all ${grid.width + 2} out)</span>
        <span>Mirror shaping pass: <strong>${grid.totals.mirrorPass}</strong></span>
        <span>Exact-edge widening pass: <strong>${grid.totals.edgePass}</strong></span>
        <span>Both: <strong>${grid.totals.both}</strong></span>
        <span>Neither: <strong>${grid.totals.neither}</strong></span>
      </div>
      ${conflictNote}

      <div class="lab-grid-wrap">
        <table class="lab-grid" aria-label="Rule Lab placement pair grid">
          <thead><tr><th scope="col">a \\ b</th>${headerCells}</tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
      <div class="lab-legend">
        <span><span class="lab-swatch lab-both">BOTH</span> Mirror &amp; exact-edge</span>
        <span><span class="lab-swatch lab-mirror-only">MIR</span> Mirror only</span>
        <span><span class="lab-swatch lab-edge-only">EDGE</span> Exact-edge only</span>
        <span><span class="lab-swatch lab-neither">—</span> Neither</span>
      </div>

      <section class="lab-detail" data-lab-detail aria-label="Selected pair details">
        <div class="lab-detail-head">
          <div>
            <strong>Physical positions ${selected.a} and ${selected.b}</strong>
            <span class="dir-pill">${dirLabel(lab.direction)}</span>
            <span class="lab-class-tag">${CLASS_META[selected.classification].short}</span>
          </div>
          <button type="button" class="btn btn-small" data-action="lab-load-editor">Load into editor</button>
        </div>
        <p style="margin:6px 0; font-size:13px;">
          Written row (${dirWords(lab.direction)}): <code data-lab-row-text>${esc(selected.text)}</code> · Output: <strong>${selected.outputWidth} stitches</strong>
        </p>
        <div class="lab-strip" role="group" aria-label="Physical stitch positions">${stripCells}</div>
        <ul class="replay-list">
          <li><strong>Mirror shaping (${selectedRow.checks.mirror.verdict}):</strong> ${esc(selectedRow.checks.mirror.message)}</li>
          <li><strong>Exact-edge widening (${selectedRow.checks.edge.verdict}):</strong> ${esc(selectedRow.checks.edge.message)}</li>
        </ul>
      </section>

      ${renderChallengeHtml(lab)}
    </div>
  `;
}
