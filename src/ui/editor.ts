import { MAX_ROWS, MAX_STITCHES, rowDirection, type CheckedRow, type PatternInput, type Report } from '../core/model';
import { dirLabel, esc } from './escape';

function rowBadge(checked: CheckedRow | undefined, stoppedRow: number | undefined, rowNumber: number): { cls: string; text: string } {
  if (!checked) {
    return stoppedRow === rowNumber
      ? { cls: 'badge-fail', text: '✕ STOP' }
      : { cls: 'badge-unchecked', text: '— WAIT' };
  }
  if (checked.trace.lostGaps.length > 0 && checked.checks.mirror.verdict === 'unavailable') {
    return { cls: 'badge-unavailable', text: '! LOSS' };
  }
  const verdicts = [
    checked.checks.count.verdict,
    checked.checks.mirror.verdict,
    checked.checks.edge.verdict,
    checked.checks.edgeDec.verdict,
    checked.checks.singleEdge.verdict,
  ];
  if (verdicts.includes('fail')) return { cls: 'badge-fail', text: '✕ FAIL' };
  if (verdicts.includes('unavailable')) return { cls: 'badge-unavailable', text: '! UNAVAIL' };
  if (verdicts.includes('pass')) return { cls: 'badge-pass', text: '✓ PASS' };
  return { cls: 'badge-unchecked', text: '— OK' };
}

export function renderRowNavListHtml(pattern: PatternInput, activeRowIndex: number, report?: Report): string {
  const stoppedRow = report?.stopped?.row;
  return pattern.rows.map((_row, index) => {
    const rowNumber = index + 1;
    const dir = rowDirection(pattern.direction, index);
    const checked = report?.rows[index];
    const isActive = index === activeRowIndex;
    const countText = checked ? `${checked.trace.inputWidth}→${checked.trace.outputWidth}` : '—';
    const badge = rowBadge(checked, stoppedRow, rowNumber);
    return `
      <button
        type="button"
        class="row-nav-item ${isActive ? 'active' : ''}"
        aria-current="${isActive ? 'true' : 'false'}"
        data-action="select-row"
        data-index="${index}"
      >
        <span class="row-nav-main">
          <strong>R${rowNumber}</strong>
          <span class="row-nav-dir">${dir === 'ltr' ? 'L→R' : 'R→L'}</span>
          <span class="row-nav-count tabular">${countText}</span>
        </span>
        <span class="badge ${badge.cls} row-nav-badge">${badge.text}</span>
      </button>
    `;
  }).join('');
}

export function renderEditorHtml(pattern: PatternInput, activeRowIndex: number, report?: Report): string {
  const safeIndex = Math.min(Math.max(0, activeRowIndex), Math.max(0, pattern.rows.length - 1));
  const row = pattern.rows[safeIndex];
  const rowNumber = safeIndex + 1;
  const dir = rowDirection(pattern.direction, safeIndex);
  const moveUpDisabled = safeIndex === 0 ? 'disabled' : '';
  const moveDownDisabled = safeIndex === pattern.rows.length - 1 ? 'disabled' : '';
  const removeDisabled = pattern.rows.length <= 1 ? 'disabled' : '';

  const activeRowHtml = row ? `
    <div class="row-card active-row" data-editor-row="${safeIndex}">
      <div class="row-card-head">
        <div class="row-card-title">
          <span>Row ${rowNumber}</span>
          <span class="dir-pill">${dirLabel(dir)}</span>
        </div>
        <div class="row-card-btns">
          <button type="button" class="btn btn-small btn-ghost" data-action="move-row-up" data-index="${safeIndex}" ${moveUpDisabled} aria-label="Move row ${rowNumber} up" title="Move row up">↑</button>
          <button type="button" class="btn btn-small btn-ghost" data-action="move-row-down" data-index="${safeIndex}" ${moveDownDisabled} aria-label="Move row ${rowNumber} down" title="Move row down">↓</button>
          <button type="button" class="btn btn-small btn-ghost" data-action="remove-row" data-index="${safeIndex}" ${removeDisabled} aria-label="Remove row ${rowNumber}" title="Remove row">✕</button>
        </div>
      </div>
      <div class="field">
        <label for="row-text-${safeIndex}">Instructions (${dirLabel(dir)})</label>
        <input
          id="row-text-${safeIndex}"
          type="text"
          class="mono"
          data-field="row-text"
          data-index="${safeIndex}"
          value="${esc(row.text)}"
          placeholder="e.g. 2sc inc 2sc inc 2sc…"
          autocomplete="off"
          spellcheck="false"
        />
      </div>
      <div class="row-card-options">
        <div class="field">
          <label for="row-expected-${safeIndex}">Expected out</label>
          <input
            id="row-expected-${safeIndex}"
            type="text"
            class="mono"
            data-field="row-expected"
            data-index="${safeIndex}"
            value="${esc(row.expected)}"
            placeholder="optional…"
            autocomplete="off"
          />
        </div>
        <div class="field">
          <label for="row-replace-${safeIndex}">New marker</label>
          <input
            id="row-replace-${safeIndex}"
            type="text"
            class="mono"
            data-field="row-replacement"
            data-index="${safeIndex}"
            value="${esc(row.replacement)}"
            placeholder="optional…"
            autocomplete="off"
          />
        </div>
        <div class="field">
          <label for="row-setup-${safeIndex}">Turning chain</label>
          <select id="row-setup-${safeIndex}" data-field="row-setup" data-index="${safeIndex}">
            <option value="uncounted" ${row.setup === 'uncounted' ? 'selected' : ''}>Uncounted</option>
            <option value="none" ${row.setup === 'none' ? 'selected' : ''}>None</option>
            <option value="counted" ${row.setup === 'counted' ? 'selected' : ''}>Counted (unsupported)</option>
            <option value="unknown" ${row.setup === 'unknown' ? 'selected' : ''}>Unknown (unsupported)</option>
          </select>
        </div>
      </div>
      <div class="rule-toggles">
        <label class="toggle-chip ${row.mirror ? 'active' : ''}">
          <input type="checkbox" data-field="row-mirror" data-index="${safeIndex}" ${row.mirror ? 'checked' : ''} />
          Mirror shaping
        </label>
        <label class="toggle-chip ${row.edge ? 'active' : ''}">
          <input type="checkbox" data-field="row-edge" data-index="${safeIndex}" ${row.edge ? 'checked' : ''} />
          Exact-edge widening
        </label>
        <label class="toggle-chip ${row.edgeDec ? 'active' : ''}">
          <input type="checkbox" data-field="row-edgeDec" data-index="${safeIndex}" ${row.edgeDec ? 'checked' : ''} />
          Exact-edge narrowing
        </label>
        <label class="inline-select-label">
          <span>Single edge</span>
          <select id="row-single-edge-${safeIndex}" data-field="row-singleEdge" data-index="${safeIndex}">
            <option value="none" ${(row.singleEdge ?? 'none') === 'none' ? 'selected' : ''}>Off</option>
            <option value="left" ${row.singleEdge === 'left' ? 'selected' : ''}>Left only</option>
            <option value="right" ${row.singleEdge === 'right' ? 'selected' : ''}>Right only</option>
          </select>
        </label>
      </div>
    </div>
  ` : '';

  return `
    <div class="panel editor-panel">
      <div class="panel-header">
        <h2 class="panel-title">Setup &amp; rows</h2>
        <button type="button" class="btn btn-small" data-action="add-row" ${pattern.rows.length >= MAX_ROWS ? 'disabled' : ''}>+ Add row</button>
      </div>
      <div class="foundation-grid">
        <div class="field">
          <label for="foundation-width">Width</label>
          <input id="foundation-width" type="text" class="mono" data-field="width" value="${esc(pattern.width)}" placeholder="1–${MAX_STITCHES}…" autocomplete="off" />
        </div>
        <div class="field">
          <label for="foundation-marker">Marker gap</label>
          <input id="foundation-marker" type="text" class="mono" data-field="marker" value="${esc(pattern.marker)}" placeholder="e.g. 4…" autocomplete="off" />
        </div>
        <div class="field">
          <label for="foundation-direction">First dir</label>
          <select id="foundation-direction" data-field="direction">
            <option value="ltr" ${pattern.direction === 'ltr' ? 'selected' : ''}>L → R</option>
            <option value="rtl" ${pattern.direction === 'rtl' ? 'selected' : ''}>R → L</option>
          </select>
        </div>
      </div>
      <label class="checkbox-line">
        <input type="checkbox" data-field="confirmTurning" ${pattern.confirmTurning ? 'checked' : ''} />
        <span>Turning chains are <strong>uncounted</strong> in this excerpt.</span>
      </label>

      <div class="row-nav-section">
        <div class="row-nav-head">
          <span class="row-nav-label">Rows (${pattern.rows.length})</span>
          <span class="panel-note" style="margin:0">Click to inspect</span>
        </div>
        <div id="row-nav-list" class="row-nav-list" role="navigation" aria-label="Pattern rows">
          ${renderRowNavListHtml(pattern, safeIndex, report)}
        </div>
      </div>

      ${activeRowHtml}

      <p class="panel-note">Ops: <code>sc</code>, <code>inc</code>, <code>inc3</code>, <code>dec</code> with repeats like <code>2sc</code>. Limits: ${MAX_ROWS} rows, ${MAX_STITCHES} sts.</p>
    </div>
  `;
}
