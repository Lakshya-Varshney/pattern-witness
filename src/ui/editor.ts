import { MAX_ROWS, MAX_STITCHES, rowDirection, type PatternInput } from '../core/model';
import { dirLabel, esc } from './escape';

export function renderEditorHtml(pattern: PatternInput, activeRowIndex: number): string {
  const rowsHtml = pattern.rows.map((row, index) => {
    const rowNumber = index + 1;
    const dir = rowDirection(pattern.direction, index);
    const activeClass = index === activeRowIndex ? 'active-row' : '';
    const moveUpDisabled = index === 0 ? 'disabled' : '';
    const moveDownDisabled = index === pattern.rows.length - 1 ? 'disabled' : '';
    const removeDisabled = pattern.rows.length <= 1 ? 'disabled' : '';

    return `
      <div class="row-card ${activeClass}" data-editor-row="${index}">
        <div class="row-card-head">
          <div class="row-card-title">
            <span>Row ${rowNumber}</span>
            <span class="dir-pill">${dirLabel(dir)}</span>
          </div>
          <div>
            <button type="button" class="btn btn-small btn-ghost" data-action="move-row-up" data-index="${index}" ${moveUpDisabled} title="Move row up">↑</button>
            <button type="button" class="btn btn-small btn-ghost" data-action="move-row-down" data-index="${index}" ${moveDownDisabled} title="Move row down">↓</button>
            <button type="button" class="btn btn-small btn-ghost" data-action="remove-row" data-index="${index}" ${removeDisabled} title="Remove row">✕</button>
          </div>
        </div>
        <div class="field">
          <label for="row-text-${index}">Instructions in working order (${dirLabel(dir)})</label>
          <input
            id="row-text-${index}"
            type="text"
            class="mono"
            data-field="row-text"
            data-index="${index}"
            value="${esc(row.text)}"
            placeholder="e.g. 2sc inc 2sc inc 2sc"
            autocomplete="off"
            spellcheck="false"
          />
        </div>
        <div class="row-card-options">
          <div class="field">
            <label for="row-expected-${index}">Expected out</label>
            <input
              id="row-expected-${index}"
              type="text"
              class="mono"
              data-field="row-expected"
              data-index="${index}"
              value="${esc(row.expected)}"
              placeholder="optional"
            />
          </div>
          <div class="field">
            <label for="row-replace-${index}">New marker</label>
            <input
              id="row-replace-${index}"
              type="text"
              class="mono"
              data-field="row-replacement"
              data-index="${index}"
              value="${esc(row.replacement)}"
              placeholder="optional"
            />
          </div>
          <div class="field">
            <label for="row-setup-${index}">Turning chain</label>
            <select id="row-setup-${index}" data-field="row-setup" data-index="${index}">
              <option value="uncounted" ${row.setup === 'uncounted' ? 'selected' : ''}>Uncounted</option>
              <option value="none" ${row.setup === 'none' ? 'selected' : ''}>None specified</option>
              <option value="counted" ${row.setup === 'counted' ? 'selected' : ''}>Counted (unsupported)</option>
              <option value="unknown" ${row.setup === 'unknown' ? 'selected' : ''}>Unknown (unsupported)</option>
            </select>
          </div>
        </div>
        <div class="rule-toggles">
          <label class="toggle-chip ${row.mirror ? 'active' : ''}">
            <input type="checkbox" data-field="row-mirror" data-index="${index}" ${row.mirror ? 'checked' : ''} />
            Mirror shaping
          </label>
          <label class="toggle-chip ${row.edge ? 'active' : ''}">
            <input type="checkbox" data-field="row-edge" data-index="${index}" ${row.edge ? 'checked' : ''} />
            Exact-edge widening
          </label>
          <label class="toggle-chip ${row.edgeDec ? 'active' : ''}">
            <input type="checkbox" data-field="row-edgeDec" data-index="${index}" ${row.edgeDec ? 'checked' : ''} />
            Exact-edge narrowing
          </label>
          <label class="field" style="margin:0; display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; color:var(--ink-muted);">
            <span>Single edge</span>
            <select data-field="row-singleEdge" data-index="${index}" style="width:auto; padding:4px 6px; font-size:12px;">
              <option value="none" ${(row.singleEdge ?? 'none') === 'none' ? 'selected' : ''}>Off</option>
              <option value="left" ${row.singleEdge === 'left' ? 'selected' : ''}>Left only</option>
              <option value="right" ${row.singleEdge === 'right' ? 'selected' : ''}>Right only</option>
            </select>
          </label>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Pattern setup &amp; rows</h2>
        <button type="button" class="btn btn-small" data-action="add-row" ${pattern.rows.length >= MAX_ROWS ? 'disabled' : ''}>+ Add row</button>
      </div>
      <div class="foundation-grid">
        <div class="field">
          <label for="foundation-width">Foundation width</label>
          <input id="foundation-width" type="text" class="mono" data-field="width" value="${esc(pattern.width)}" placeholder="1–${MAX_STITCHES}" />
        </div>
        <div class="field">
          <label for="foundation-marker">Marker(s) after stitch</label>
          <input id="foundation-marker" type="text" class="mono" data-field="marker" value="${esc(pattern.marker)}" placeholder="e.g. 4 or 2, 6" />
        </div>
        <div class="field">
          <label for="foundation-direction">First direction</label>
          <select id="foundation-direction" data-field="direction">
            <option value="ltr" ${pattern.direction === 'ltr' ? 'selected' : ''}>Left → Right</option>
            <option value="rtl" ${pattern.direction === 'rtl' ? 'selected' : ''}>Right → Left</option>
          </select>
        </div>
      </div>
      <label class="checkbox-line">
        <input type="checkbox" data-field="confirmTurning" ${pattern.confirmTurning ? 'checked' : ''} />
        <span>I confirm that turning chains are <strong>uncounted</strong> in this excerpt (do not consume a stitch).</span>
      </label>
      <p class="panel-note">Supported operations: <code>sc</code> (1→1), <code>inc</code> (1→2), <code>inc3</code> (1→3), <code>dec</code> (2→1) with positive repeats like <code>2sc</code>. Limits: ${MAX_ROWS} rows, ${MAX_STITCHES} stitches per row.</p>
      <div class="rows-list">${rowsHtml}</div>
    </div>
  `;
}
