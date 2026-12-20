import { EXAMPLES } from './core/examples';
import { decodePatternHash, encodePatternHash, formatPlainReport, isValidSide, parsePatternJson, serializePatternJson } from './core/io';
import type { Direction, Setup } from './core/model';
import { renderBaselineHtml } from './ui/baseline';
import { renderDiagramHtml } from './ui/diagram';
import { renderEditorHtml } from './ui/editor';
import { esc } from './ui/escape';
import { buildLabPair } from './core/rule-lab';
import { MAX_WITNESS_FILE_BYTES, buildFocusedWitnessCase, formatWitnessMarkdown, formatWitnessReport, isWitnessCaseEnvelope, parseWitnessCaseJson, serializeWitnessCase } from './core/witness-file';
import type { OpAuditFilter } from './ui/op-audit';
import { renderBaselineWitnessHtml, renderPrintCardsHtml } from './ui/print';
import { renderRepairHtml, renderVerdictsHtml } from './ui/results';
import { normalizeRuleLabState, renderRuleLabHtml } from './ui/rule-lab';
import {
  addRowState,
  applyRepairState,
  applyReplacementState,
  cancelReplacementState,
  clearBaselineState,
  clearLineageState,
  createInitialState,
  evaluateState,
  importPatternState,
  loadExampleState,
  loadLabPairState,
  moveRowState,
  openWitnessCaseState,
  pinBaselineState,
  previewReplacementState,
  redoState,
  removeRowState,
  resetExampleState,
  selectStitchState,
  setFoundationField,
  setRowField,
  startNewSwatchState,
  switchPlacementRuleState,
  traceStitchState,
  undoState,
} from './ui/state';

const CATEGORY_LABELS: Record<string, string> = {
  demo: 'Judge demos',
  repair: 'Repairs & conflicts',
  'multi-row': 'Multi-row & marker loss',
  'edge-cases': 'Controls & edge cases',
  invalid: 'Invalid inputs',
};

const JUDGE_STEPS = [
  { id: 'judge-switch-2-7', label: '1. Switch rule (2 & 7)' },
  { id: 'eight-stitch-safe-repair', label: '2. Safe repair (3 & 7)' },
  { id: 'downstream-marker-loss', label: '3. Blocked marker loss (3 rows)' },
  { id: 'conflicting-local-rules', label: '4. Conflicting rules (gap 3)' },
  { id: 'baseline-manual-edit', label: '5. Compare a manual edit' },
];

let state = createInitialState();
let balanceAuditOpen = false;
let opAuditOpen = false;
let opAuditRowIndex = 0;
let opAuditFilter: OpAuditFilter = 'shaping';
if (window.location.hash.startsWith('#pattern=')) {
  const decoded = decodePatternHash(window.location.hash);
  if (decoded && 'pattern' in decoded) {
    state = { ...importPatternState(state, decoded.pattern), past: [], future: [] };
  } else if (decoded && 'error' in decoded) {
    state = { ...state, showJsonModal: true, jsonError: decoded.error };
  }
}

const appEl = document.querySelector<HTMLDivElement>('#app');
if (!appEl) throw new Error('Missing #app root element.');

function renderPresetOptions(): string {
  const groups = new Map<string, typeof EXAMPLES>();
  for (const ex of EXAMPLES) {
    const list = groups.get(ex.category) ?? [];
    list.push(ex);
    groups.set(ex.category, list);
  }
  const customOption = state.exampleId === ''
    ? `<option value="" selected disabled>Custom edit</option>`
    : '';
  const grouped = [...groups.entries()].map(([cat, list]) => (
    `<optgroup label="${esc(CATEGORY_LABELS[cat] ?? cat)}">${list.map(ex => (
      `<option value="${ex.id}" ${ex.id === state.exampleId ? 'selected' : ''}>${esc(ex.label)}</option>`
    )).join('')}</optgroup>`
  )).join('');
  return customOption + grouped;
}

function syncActiveRowAndPreset(): void {
  for (const card of appEl!.querySelectorAll<HTMLElement>('[data-editor-row]')) {
    const idx = Number(card.dataset.editorRow);
    card.classList.toggle('active-row', idx === state.activeRowIndex);
  }
  for (const stepBtn of appEl!.querySelectorAll<HTMLButtonElement>('[data-action="jump-example"]')) {
    stepBtn.classList.toggle('active', stepBtn.dataset.exampleId === state.exampleId);
  }
  if (state.exampleId === '') {
    const select = appEl!.querySelector<HTMLSelectElement>('#example-select');
    if (select) {
      if (!select.querySelector('option[value=""]')) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Custom edit';
        opt.disabled = true;
        select.prepend(opt);
      }
      select.value = '';
    }
    const meta = appEl!.querySelector<HTMLDivElement>('.preset-meta');
    if (meta) {
      meta.innerHTML = `<span class="provenance-tag">Custom edit</span><span>Edited directly in the workspace.</span>`;
    }
  }
}

function renderModals(
  report: ReturnType<typeof evaluateState>['report'],
  repair: ReturnType<typeof evaluateState>['repair'],
  comparison: ReturnType<typeof evaluateState>['comparison'],
): void {
  const modalSlot = appEl!.querySelector<HTMLDivElement>('#modal-slot');
  if (!modalSlot) return;

  if (state.showPrintModal) {
    modalSlot.innerHTML = `
      <div class="print-modal-backdrop" data-action="close-modal-backdrop">
        <div class="print-modal" role="dialog" aria-modal="true" aria-label="Printable sampler card">
          <div class="panel-header">
            <h2 class="panel-title">Printable sampler card</h2>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn btn-primary btn-small" data-action="trigger-print">Print card</button>
              <button type="button" class="btn btn-small" data-action="close-print">Close</button>
            </div>
          </div>
          ${renderPrintCardsHtml(state.pattern, report, repair)}
        </div>
      </div>
    `;
    return;
  }

  if (state.showWitnessModal) {
    const printable = comparison?.status === 'compared';
    modalSlot.innerHTML = `
      <div class="print-modal-backdrop" data-action="close-modal-backdrop">
        <div class="print-modal print-modal-wide" role="dialog" aria-modal="true" aria-label="Printable comparison witness">
          <div class="panel-header">
            <h2 class="panel-title">Printable comparison witness</h2>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn btn-primary btn-small" data-action="trigger-print" ${printable ? '' : 'disabled'}>Print page</button>
              <button type="button" class="btn btn-small" data-action="close-witness">Close</button>
            </div>
          </div>
          ${renderBaselineWitnessHtml(state.baseline, state.pattern, report, comparison)}
        </div>
      </div>
    `;
    return;
  }

  if (state.showRuleLabModal) {
    modalSlot.innerHTML = `
      <div class="print-modal-backdrop" data-action="close-modal-backdrop">
        <div class="print-modal print-modal-wide" role="dialog" aria-modal="true" aria-label="Rule Lab">
          <div class="panel-header">
            <h2 class="panel-title">Rule Lab</h2>
            <button type="button" class="btn btn-small" data-action="close-rule-lab">Close</button>
          </div>
          ${renderRuleLabHtml(state.ruleLab)}
        </div>
      </div>
    `;
    return;
  }

  if (state.showJsonModal) {
    const errHtml = state.jsonError ? `<div class="json-error" role="alert">${esc(state.jsonError)}</div>` : '';
    modalSlot.innerHTML = `
      <div class="print-modal-backdrop" data-action="close-modal-backdrop">
        <div class="print-modal" role="dialog" aria-modal="true" aria-label="Import or export pattern JSON">
          <div class="panel-header">
            <h2 class="panel-title">Import / export JSON</h2>
            <button type="button" class="btn btn-small" data-action="close-json">Close</button>
          </div>
          <p class="panel-note" style="margin:0">Paste any JSON pattern (including malformed or large inputs up to 100 rows / 256 KB) to validate and trace it.</p>
          ${errHtml}
          <textarea id="json-pattern-input" class="json-textarea" aria-label="Pattern JSON">${esc(serializePatternJson(state.pattern))}</textarea>
          <div style="display:flex; flex-wrap:wrap; gap:8px; justify-content:space-between; align-items:center;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-small" data-action="import-json">Load JSON</button>
              <label class="btn btn-small" style="cursor:pointer;">
                Load .json file
                <input type="file" accept=".json,application/json" data-field="json-file" style="display:none;" />
              </label>
              <button type="button" class="btn btn-small" data-action="download-json">Download .json</button>
              <button type="button" class="btn btn-small" data-action="copy-json">Copy JSON</button>
              <button type="button" class="btn btn-small" data-action="copy-share-link">Copy workspace link</button>
            </div>
          <span class="panel-note" role="status" data-share-status style="margin:0"></span>
          </div>
        </div>
      </div>
    `;
    return;
  }

  modalSlot.innerHTML = '';
}

function syncHistoryButtons(): void {
  const undoBtn = appEl!.querySelector<HTMLButtonElement>('[data-action="undo"]');
  const redoBtn = appEl!.querySelector<HTMLButtonElement>('[data-action="redo"]');
  if (undoBtn) undoBtn.disabled = state.past.length === 0;
  if (redoBtn) redoBtn.disabled = state.future.length === 0;
}

function renderOutputsOnly(): void {
  const { report, repair, effectiveRepairIndex, comparison, lineage, journeys, replacementPreview } = evaluateState(state);
  const baselineSlot = appEl!.querySelector<HTMLDivElement>('#baseline-slot');
  const verdictSlot = appEl!.querySelector<HTMLDivElement>('#verdicts-slot');
  const diagramSlot = appEl!.querySelector<HTMLDivElement>('#diagram-slot');
  const repairSlot = appEl!.querySelector<HTMLDivElement>('#repair-slot');
  const printSlot = appEl!.querySelector<HTMLDivElement>('#print-area');

  if (baselineSlot) {
    baselineSlot.innerHTML = renderBaselineHtml(comparison, !report.stopped, state.selection, state.baselineNotice, state.pattern.rows.length);
  }
  if (verdictSlot) {
    verdictSlot.innerHTML = renderVerdictsHtml(state.pattern, report, state.selection, state.copyNotice, {
      balanceOpen: balanceAuditOpen,
      opOpen: opAuditOpen,
      opRowIndex: opAuditRowIndex,
      opFilter: opAuditFilter,
    });
  }
  if (diagramSlot) {
    diagramSlot.innerHTML = renderDiagramHtml(
      state.pattern,
      report.rows,
      state.selection,
      repair,
      state.lineageTarget,
      lineage,
      state.lineageNotice,
      journeys,
      state.selectedMarkerId,
      state.replacementTarget,
      replacementPreview,
    );
  }
  if (repairSlot) repairSlot.innerHTML = renderRepairHtml(report, effectiveRepairIndex, state.preserve, repair);
  if (printSlot) {
    printSlot.innerHTML = state.showWitnessModal
      ? renderBaselineWitnessHtml(state.baseline, state.pattern, report, comparison)
      : renderPrintCardsHtml(state.pattern, report, repair);
  }
  syncActiveRowAndPreset();
  syncHistoryButtons();
  renderModals(report, repair, comparison);
}

function renderFull(): void {
  const currentExample = EXAMPLES.find(e => e.id === state.exampleId);
  const metaHtml = currentExample
    ? `
      <span class="provenance-tag ${currentExample.provenance.startsWith('Published') ? 'sourced' : ''}">${esc(currentExample.provenance)}</span>
      <span>${esc(currentExample.summary)}</span>
    `
    : `<span class="provenance-tag">Custom edit</span><span>Edited directly in the workspace.</span>`;

  const judgeStepsHtml = JUDGE_STEPS.map(step => (
    `<button type="button" class="judge-step ${step.id === state.exampleId ? 'active' : ''}" data-action="jump-example" data-example-id="${step.id}">${esc(step.label)}</button>`
  )).join('');

  appEl!.innerHTML = `
    <div class="app-shell">
      <header class="masthead">
        <div class="brand">
          <h1>Pattern Witness</h1>
          <p class="subtitle">Check where flat single-crochet rows widen around a stitch marker or at both edges — without trusting row counts alone.</p>
        </div>
        <div class="masthead-actions">
          <button type="button" class="btn btn-small" data-action="undo" ${state.past.length ? '' : 'disabled'} title="Undo last change">Undo</button>
          <button type="button" class="btn btn-small" data-action="redo" ${state.future.length ? '' : 'disabled'} title="Redo change">Redo</button>
          <button type="button" class="btn" data-action="new-swatch">New swatch</button>
          <button type="button" class="btn" data-action="open-rule-lab">Rule Lab</button>
          <button type="button" class="btn" data-action="open-json">Import / export JSON</button>
          <button type="button" class="btn" data-action="open-print">Print sampler card</button>
          <button type="button" class="btn" data-action="reset-example">Reset example</button>
        </div>
      </header>

      <section class="preset-bar" aria-label="Sample patterns">
        <label for="example-select">Example</label>
        <select id="example-select" data-field="example">${renderPresetOptions()}</select>
        <div class="preset-meta">${metaHtml}</div>
      </section>

      <nav class="judge-bar" aria-label="60-second judge tour">
        <span class="judge-bar-label">60s judge tour</span>
        ${judgeStepsHtml}
      </nav>

      <main class="workspace-grid">
        <section id="editor-slot">${renderEditorHtml(state.pattern, state.activeRowIndex)}</section>
        <section>
          <div id="baseline-slot"></div>
          <div id="verdicts-slot"></div>
          <div id="diagram-slot"></div>
          <div id="repair-slot"></div>
        </section>
      </main>

      <div id="print-area" class="print-preview-area"></div>
      <div id="modal-slot"></div>
    </div>
  `;

  renderOutputsOnly();
}

function closeActiveModal(): void {
  if (state.showPrintModal) {
    state = { ...state, showPrintModal: false };
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="open-print"]')?.focus();
  } else if (state.showWitnessModal) {
    state = { ...state, showWitnessModal: false };
    renderOutputsOnly();
    const trigger = appEl!.querySelector<HTMLButtonElement>('[data-action="open-witness"]:not(:disabled)');
    (trigger ?? appEl!.querySelector<HTMLElement>('#baseline-slot .panel-title'))?.focus();
  } else if (state.showRuleLabModal) {
    state = { ...state, showRuleLabModal: false };
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="open-rule-lab"]')?.focus();
  } else if (state.showJsonModal) {
    state = { ...state, showJsonModal: false, jsonError: '' };
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="open-json"]')?.focus();
  }
}

appEl.addEventListener('input', event => {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  const field = target.dataset.field;
  if (!field) return;

  if (field === 'width' || field === 'marker') {
    state = setFoundationField(state, field, target.value);
    renderOutputsOnly();
  } else if (field === 'row-text') {
    state = setRowField(state, Number(target.dataset.index), 'text', target.value);
    renderOutputsOnly();
  } else if (field === 'row-expected') {
    state = setRowField(state, Number(target.dataset.index), 'expected', target.value);
    renderOutputsOnly();
  } else if (field === 'row-replacement') {
    state = setRowField(state, Number(target.dataset.index), 'replacement', target.value);
    renderOutputsOnly();
  } else if (field === 'replacement-gap') {
    invalidateReplacementPreview(target);
  }
});

appEl.addEventListener('change', event => {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  const field = target.dataset.field;
  if (!field) return;

  if (field === 'example') {
    state = loadExampleState(state, target.value);
    renderFull();
  } else if (field === 'direction') {
    state = setFoundationField(state, 'direction', target.value as Direction);
    renderFull();
  } else if (field === 'confirmTurning') {
    state = setFoundationField(state, 'confirmTurning', (target as HTMLInputElement).checked);
    renderOutputsOnly();
  } else if (field === 'row-setup') {
    state = setRowField(state, Number(target.dataset.index), 'setup', target.value as Setup);
    renderOutputsOnly();
  } else if (field === 'row-mirror') {
    const idx = Number(target.dataset.index);
    const checked = (target as HTMLInputElement).checked;
    state = setRowField(state, idx, 'mirror', checked);
    target.closest('.toggle-chip')?.classList.toggle('active', checked);
    renderOutputsOnly();
  } else if (field === 'row-edge') {
    const idx = Number(target.dataset.index);
    const checked = (target as HTMLInputElement).checked;
    state = setRowField(state, idx, 'edge', checked);
    target.closest('.toggle-chip')?.classList.toggle('active', checked);
    renderOutputsOnly();
  } else if (field === 'row-edgeDec') {
    const idx = Number(target.dataset.index);
    const checked = (target as HTMLInputElement).checked;
    state = setRowField(state, idx, 'edgeDec', checked);
    target.closest('.toggle-chip')?.classList.toggle('active', checked);
    renderOutputsOnly();
  } else if (field === 'row-singleEdge') {
    state = setRowField(state, Number(target.dataset.index), 'singleEdge', target.value);
    renderOutputsOnly();
  } else if (field === 'repair-row') {
    state = { ...state, repairRowIndex: Number(target.value) };
    renderOutputsOnly();
  } else if (field === 'repair-preserve' && isValidSide(target.value)) {
    state = { ...state, preserve: target.value };
    renderOutputsOnly();
  } else if (field === 'lineage-row') {
    syncLineageOutputRange();
  } else if (field === 'marker-journey') {
    state = { ...state, selectedMarkerId: target.value };
    renderOutputsOnly();
    appEl!.querySelector<HTMLSelectElement>('#marker-journey-select')?.focus({ preventScroll: true });
  } else if (field === 'op-audit-row') {
    opAuditRowIndex = Number(target.value);
    opAuditOpen = true;
    renderOutputsOnly();
    appEl!.querySelector<HTMLSelectElement>('#op-audit-row')?.focus({ preventScroll: true });
  } else if (field === 'op-audit-filter') {
    opAuditFilter = target.value === 'all' ? 'all' : 'shaping';
    opAuditOpen = true;
    renderOutputsOnly();
    appEl!.querySelector<HTMLSelectElement>('#op-audit-filter')?.focus({ preventScroll: true });
  } else if (field === 'replacement-row') {
    const rowSelect = appEl!.querySelector<HTMLSelectElement>('#replacement-row-select');
    const gapInput = appEl!.querySelector<HTMLInputElement>('#replacement-gap-input');
    const width = Number(rowSelect?.selectedOptions[0]?.dataset.inputWidth ?? 0);
    if (gapInput && width) {
      gapInput.placeholder = width < 2 ? 'none' : `1–${width - 1}`;
      invalidateReplacementPreview(gapInput);
    }
  } else if (field === 'lab-width' || field === 'lab-gap' || field === 'lab-direction') {
    const nextLab = normalizeRuleLabState({
      ...state.ruleLab,
      width: field === 'lab-width' ? Number(target.value) : state.ruleLab.width,
      gap: field === 'lab-gap' ? Number(target.value) : state.ruleLab.gap,
      direction: field === 'lab-direction' ? target.value as Direction : state.ruleLab.direction,
    });
    state = { ...state, ruleLab: nextLab };
    const ev = evaluateState(state);
    renderModals(ev.report, ev.repair, ev.comparison);
    appEl!.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus({ preventScroll: true });
  } else if (field === 'lab-prediction' && target.dataset.challengeId) {
    const cid = target.dataset.challengeId;
    state = { ...state, ruleLab: { ...state.ruleLab, predictions: { ...state.ruleLab.predictions, [cid]: target.value } } };
    const ev = evaluateState(state);
    renderModals(ev.report, ev.repair, ev.comparison);
    appEl!.querySelector<HTMLInputElement>(`[data-field="lab-prediction"][data-challenge-id="${cid}"][value="${target.value}"]`)?.focus({ preventScroll: true });
  } else if (field === 'witness-file') {
    const file = (target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > MAX_WITNESS_FILE_BYTES) {
      state = { ...state, baselineNotice: 'Selected witness file exceeds the 256 KiB import limit.' };
      renderOutputsOnly();
      return;
    }
    file.text().then(text => {
      const parsed = parseWitnessCaseJson(text);
      if ('error' in parsed) {
        state = { ...state, baselineNotice: parsed.error };
        renderOutputsOnly();
        return;
      }
      state = openWitnessCaseState(state, parsed.baseline, parsed.draft);
      renderFull();
      appEl!.querySelector<HTMLButtonElement>('[data-action="open-witness"]')?.focus({ preventScroll: true });
    }).catch(() => {
      state = { ...state, baselineNotice: 'Could not read the selected witness file.' };
      renderOutputsOnly();
    });
  } else if (field === 'json-file') {
    const file = (target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 262_144) {
      state = { ...state, jsonError: 'Selected file exceeds the 256 KB import limit.' };
      const { report, repair, comparison } = evaluateState(state);
      renderModals(report, repair, comparison);
      return;
    }
    file.text().then(text => {
      if (isWitnessCaseEnvelope(text)) {
        const witness = parseWitnessCaseJson(text);
        if ('error' in witness) {
          state = { ...state, jsonError: witness.error };
          const { report, repair, comparison } = evaluateState(state);
          renderModals(report, repair, comparison);
          const area = appEl!.querySelector<HTMLTextAreaElement>('#json-pattern-input');
          if (area) area.value = text;
          return;
        }
        state = openWitnessCaseState(state, witness.baseline, witness.draft);
        renderFull();
        appEl!.querySelector<HTMLButtonElement>('[data-action="open-witness"]')?.focus({ preventScroll: true });
        return;
      }
      const parsed = parsePatternJson(text);
      if ('error' in parsed) {
        state = { ...state, jsonError: parsed.error };
        const { report, repair, comparison } = evaluateState(state);
        renderModals(report, repair, comparison);
        const area = appEl!.querySelector<HTMLTextAreaElement>('#json-pattern-input');
        if (area) area.value = text;
        return;
      }
      state = importPatternState(state, parsed.pattern);
      renderFull();
    }).catch(() => {
      state = { ...state, jsonError: 'Could not read the selected file.' };
      const { report, repair, comparison } = evaluateState(state);
      renderModals(report, repair, comparison);
    });
  }
});

function syncLineageOutputRange(): void {
  const rowSelect = appEl!.querySelector<HTMLSelectElement>('#lineage-row-select');
  const outputInput = appEl!.querySelector<HTMLInputElement>('#lineage-output-input');
  const max = rowSelect?.selectedOptions[0]?.dataset.outputWidth;
  if (!outputInput || !max) return;
  outputInput.max = max;
  outputInput.placeholder = `1–${max}`;
}

function runLineageTrace(): void {
  const row = appEl!.querySelector<HTMLSelectElement>('#lineage-row-select')?.value;
  const output = appEl!.querySelector<HTMLInputElement>('#lineage-output-input')?.value;
  if (!row || output === undefined) return;
  state = traceStitchState(state, Number(row), output);
  renderOutputsOnly();
  if (state.lineageTarget) {
    appEl!.querySelector<HTMLButtonElement>('[data-action="clear-trace"]')?.focus({ preventScroll: true });
    return;
  }
  const rowSelect = appEl!.querySelector<HTMLSelectElement>('#lineage-row-select');
  const outputInput = appEl!.querySelector<HTMLInputElement>('#lineage-output-input');
  if (!rowSelect || !outputInput) return;
  rowSelect.value = row;
  syncLineageOutputRange();
  outputInput.value = output;
  outputInput.focus({ preventScroll: true });
}

function invalidateReplacementPreview(gapInput: HTMLElement): void {
  if (!state.replacementTarget) return;
  state = cancelReplacementState(state);
  appEl!.querySelector('[data-replacement-preview], #replacement-notice')?.remove();
  gapInput.removeAttribute('aria-invalid');
  gapInput.removeAttribute('aria-describedby');
}

function runReplacementPreview(): void {
  const rowSelect = appEl!.querySelector<HTMLSelectElement>('#replacement-row-select');
  const gapInput = appEl!.querySelector<HTMLInputElement>('#replacement-gap-input');
  if (!rowSelect || !gapInput) return;
  state = previewReplacementState(state, Number(rowSelect.value), gapInput.value);
  renderOutputsOnly();
  const focusTarget = appEl!.querySelector<HTMLButtonElement>('[data-action="apply-replacement"]:not(:disabled)')
    ?? appEl!.querySelector<HTMLInputElement>('#replacement-gap-input');
  focusTarget?.focus({ preventScroll: true });
}

appEl.addEventListener('keydown', event => {
  const target = event.target as HTMLElement;
  if (event.key === 'Enter' && target.id === 'lineage-output-input') {
    event.preventDefault();
    runLineageTrace();
  } else if (event.key === 'Enter' && target.id === 'replacement-gap-input') {
    event.preventDefault();
    runReplacementPreview();
  }
});

appEl.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!button) return;
  const action = button.dataset.action;

  if (action === 'undo') {
    state = undoState(state);
    renderFull();
  } else if (action === 'redo') {
    state = redoState(state);
    renderFull();
  } else if (action === 'jump-example' && button.dataset.exampleId) {
    state = loadExampleState(state, button.dataset.exampleId);
    renderFull();
  } else if (action === 'switch-rule') {
    const idx = Number(button.dataset.index);
    const to = button.dataset.to;
    if (to !== 'edge' && to !== 'mirror') return;
    state = switchPlacementRuleState(state, idx, to);
    renderFull();
    appEl!.querySelector<HTMLButtonElement>(`[data-action="switch-rule"][data-index="${idx}"]`)?.focus({ preventScroll: true });
  } else if (action === 'add-row') {
    state = addRowState(state);
    renderFull();
  } else if (action === 'remove-row') {
    state = removeRowState(state, Number(button.dataset.index));
    renderFull();
  } else if (action === 'move-row-up') {
    state = moveRowState(state, Number(button.dataset.index), -1);
    renderFull();
  } else if (action === 'move-row-down') {
    state = moveRowState(state, Number(button.dataset.index), 1);
    renderFull();
  } else if (action === 'pin-baseline' || action === 'clear-baseline') {
    state = action === 'pin-baseline' ? pinBaselineState(state) : clearBaselineState(state);
    renderOutputsOnly();
    const nextButton = state.baseline ? 'clear-baseline' : 'pin-baseline';
    const next = appEl!.querySelector<HTMLButtonElement>(`[data-action="${nextButton}"]:not(:disabled)`);
    (next ?? appEl!.querySelector<HTMLElement>('#baseline-slot .panel-title'))?.focus({ preventScroll: true });
  } else if (action === 'select-finding') {
    const slot = button.closest('#baseline-slot') ? '#baseline-slot' : '#verdicts-slot';
    const row = Number(button.dataset.row);
    const fi = Number(button.dataset.findingIndex);
    const positions = button.dataset.positions
      ? button.dataset.positions.split(',').map(Number).filter(n => !Number.isNaN(n))
      : [];
    const instruction = button.dataset.instruction ? Number(button.dataset.instruction) : undefined;
    state = selectStitchState(state, { row, positions, instruction, findingIndex: fi, source: 'finding' });
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>(`${slot} [data-action="select-finding"][data-row="${row}"][data-finding-index="${fi}"]`)?.focus({ preventScroll: true });
    const cell = appEl!.querySelector<HTMLElement>(`[data-diagram-row="${row}"] .fabric-cell.highlighted`);
    const strip = cell?.closest<HTMLElement>('.diagram-scroll');
    if (cell && strip) {
      const left = cell.getBoundingClientRect().left - strip.getBoundingClientRect().left;
      if (left < 0 || left + cell.offsetWidth > strip.clientWidth) {
        strip.scrollLeft += left - (strip.clientWidth - cell.offsetWidth) / 2;
      }
    }
  } else if (action === 'select-cell' || action === 'select-token') {
    const row = Number(button.dataset.row);
    const instruction = Number(button.dataset.instruction);
    const positions = button.dataset.positions
      ? button.dataset.positions.split(',').map(Number).filter(n => !Number.isNaN(n))
      : [];
    state = selectStitchState(state, { row, positions, instruction, source: action === 'select-cell' ? 'diagram' : 'token' });
    renderOutputsOnly();
    if (button.classList.contains('lineage-step-btn')) {
      appEl!.querySelector<HTMLElement>(`.lineage-step-btn[data-row="${row}"][data-instruction="${instruction}"]`)
        ?.focus({ preventScroll: true });
    } else if (button.classList.contains('placement-chip-btn')) {
      const panel = button.closest('[data-op-audit]') ? '[data-op-audit]' : '#baseline-slot';
      appEl!.querySelector<HTMLElement>(`${panel} .placement-chip-btn[data-row="${row}"][data-instruction="${instruction}"]`)
        ?.focus({ preventScroll: true });
    }
  } else if (action === 'trace-back') {
    runLineageTrace();
  } else if (action === 'clear-trace') {
    state = clearLineageState(state);
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>('#lineage-output-input')?.focus({ preventScroll: true });
  } else if (action === 'preview-replacement') {
    runReplacementPreview();
  } else if (action === 'cancel-replacement') {
    state = cancelReplacementState(state);
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>('#replacement-gap-input')?.focus({ preventScroll: true });
  } else if (action === 'apply-replacement') {
    state = applyReplacementState(state);
    renderFull();
    appEl!.querySelector<HTMLSelectElement>('#marker-journey-select')?.focus({ preventScroll: true });
  } else if (action === 'apply-repair') {
    state = applyRepairState(state);
    renderFull();
  } else if (action === 'copy-report') {
    const { report, repair } = evaluateState(state);
    const text = formatPlainReport(state.pattern, report, repair);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => { state = { ...state, copyNotice: 'Copied' }; renderOutputsOnly(); },
        () => { state = { ...state, copyNotice: 'Copy blocked' }; renderOutputsOnly(); },
      );
    } else {
      state = { ...state, copyNotice: 'Unavailable' };
      renderOutputsOnly();
    }
  } else if (action === 'open-print') {
    state = { ...state, showPrintModal: true, showWitnessModal: false, showRuleLabModal: false, showJsonModal: false, jsonError: '' };
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="close-print"]')?.focus();
  } else if (action === 'open-witness') {
    if (evaluateState(state).comparison?.status !== 'compared') return;
    state = { ...state, showWitnessModal: true, showPrintModal: false, showRuleLabModal: false, showJsonModal: false, jsonError: '' };
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="close-witness"]')?.focus();
  } else if (action === 'copy-witness-report' || action === 'copy-witness-md') {
    const { report, comparison } = evaluateState(state);
    if (!state.baseline || !comparison || comparison.status !== 'compared') return;
    const text = action === 'copy-witness-md'
      ? formatWitnessMarkdown(state.baseline.pattern, state.pattern, report, comparison)
      : formatWitnessReport(state.baseline.pattern, state.pattern, report, comparison);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => { button.textContent = action === 'copy-witness-md' ? 'Copied Markdown' : 'Copied summary'; },
        () => { button.textContent = 'Copy blocked'; },
      );
    } else {
      button.textContent = 'Unavailable';
    }
  } else if (action === 'normalize-row' && button.dataset.normalized) {
    const idx = Number(button.dataset.index);
    state = setRowField(state, idx, 'text', button.dataset.normalized);
    opAuditOpen = true;
    renderFull();
    appEl!.querySelector<HTMLSelectElement>('#op-audit-row')?.focus({ preventScroll: true });
  } else if (action === 'download-witness-case') {
    if (!state.baseline || evaluateState(state).comparison?.status !== 'compared') return;
    const raw = serializeWitnessCase(state.baseline.pattern, state.pattern);
    const blob = new Blob([raw], { type: 'application/json' });
    if (blob.size > MAX_WITNESS_FILE_BYTES) {
      state = { ...state, baselineNotice: 'Witness case exceeds the 256 KiB limit. You can still print the witness.' };
      renderOutputsOnly();
      appEl!.querySelector<HTMLButtonElement>('[data-action="download-witness-case"]')?.focus({ preventScroll: true });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${state.exampleId || 'pattern-witness'}-witness.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } else if (action === 'download-focused-witness') {
    if (!state.baseline) return;
    const { comparison } = evaluateState(state);
    const focused = buildFocusedWitnessCase(state.baseline.pattern, state.pattern, comparison);
    if ('error' in focused) {
      state = { ...state, baselineNotice: focused.error };
      renderOutputsOnly();
      appEl!.querySelector<HTMLButtonElement>('[data-action="download-focused-witness"]')?.focus({ preventScroll: true });
      return;
    }
    const blob = new Blob([focused.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${state.exampleId || 'pattern-witness'}-focused-r1-${focused.throughRow}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } else if (action === 'open-rule-lab') {
    state = { ...state, showRuleLabModal: true, showPrintModal: false, showWitnessModal: false, showJsonModal: false, jsonError: '' };
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="close-rule-lab"]')?.focus();
  } else if (action === 'lab-select-pair') {
    const a = Number(button.dataset.a);
    const b = Number(button.dataset.b);
    state = { ...state, ruleLab: normalizeRuleLabState({ ...state.ruleLab, selectedA: a, selectedB: b }) };
    const ev = evaluateState(state);
    renderModals(ev.report, ev.repair, ev.comparison);
    appEl!.querySelector<HTMLButtonElement>(`[data-action="lab-select-pair"][data-a="${state.ruleLab.selectedA}"][data-b="${state.ruleLab.selectedB}"]`)?.focus({ preventScroll: true });
  } else if (action === 'lab-load-editor') {
    const lab = normalizeRuleLabState(state.ruleLab);
    const pair = buildLabPair(lab.width, lab.gap, lab.direction, lab.selectedA, lab.selectedB);
    state = loadLabPairState(state, pair.pattern);
    renderFull();
    appEl!.querySelector<HTMLInputElement>('[data-field="row-text"][data-index="0"]')?.focus({ preventScroll: true });
  } else if (action === 'lab-reveal' && button.dataset.challengeId) {
    const cid = button.dataset.challengeId;
    state = { ...state, ruleLab: { ...state.ruleLab, revealed: { ...state.ruleLab.revealed, [cid]: true } } };
    const ev = evaluateState(state);
    renderModals(ev.report, ev.repair, ev.comparison);
    appEl!.querySelector<HTMLButtonElement>(`[data-action="lab-reveal"][data-challenge-id="${cid}"]`)?.focus({ preventScroll: true });
  } else if (action === 'lab-reset-challenge' && button.dataset.challengeId) {
    const cid = button.dataset.challengeId;
    const predictions = { ...state.ruleLab.predictions };
    const revealed = { ...state.ruleLab.revealed };
    delete predictions[cid];
    delete revealed[cid];
    state = { ...state, ruleLab: { ...state.ruleLab, predictions, revealed } };
    const ev = evaluateState(state);
    renderModals(ev.report, ev.repair, ev.comparison);
    appEl!.querySelector<HTMLButtonElement>(`[data-action="lab-reset-challenge"][data-challenge-id="${cid}"]`)?.focus({ preventScroll: true });
  } else if (action === 'lab-reset-all-challenges') {
    state = { ...state, ruleLab: { ...state.ruleLab, predictions: {}, revealed: {} } };
    const ev = evaluateState(state);
    renderModals(ev.report, ev.repair, ev.comparison);
    appEl!.querySelector<HTMLButtonElement>('[data-action="lab-reset-all-challenges"]')?.focus({ preventScroll: true });
  } else if (action === 'open-json') {
    state = { ...state, showJsonModal: true, showPrintModal: false, showWitnessModal: false, showRuleLabModal: false, jsonError: '' };
    renderOutputsOnly();
    appEl!.querySelector<HTMLTextAreaElement>('#json-pattern-input')?.focus();
  } else if (action === 'import-json') {
    const raw = appEl!.querySelector<HTMLTextAreaElement>('#json-pattern-input')?.value ?? '';
    if (isWitnessCaseEnvelope(raw)) {
      const witness = parseWitnessCaseJson(raw);
      if ('error' in witness) {
        state = { ...state, jsonError: witness.error };
        const { report, repair, comparison } = evaluateState(state);
        renderModals(report, repair, comparison);
        const area = appEl!.querySelector<HTMLTextAreaElement>('#json-pattern-input');
        if (area) area.value = raw;
        return;
      }
      state = openWitnessCaseState(state, witness.baseline, witness.draft);
      renderFull();
      appEl!.querySelector<HTMLButtonElement>('[data-action="open-witness"]')?.focus({ preventScroll: true });
      return;
    }
    const parsed = parsePatternJson(raw);
    if ('error' in parsed) {
      state = { ...state, jsonError: parsed.error };
      const { report, repair, comparison } = evaluateState(state);
      renderModals(report, repair, comparison);
      const area = appEl!.querySelector<HTMLTextAreaElement>('#json-pattern-input');
      if (area) area.value = raw;
      return;
    }
    state = importPatternState(state, parsed.pattern);
    renderFull();
  } else if (action === 'copy-json') {
    const raw = appEl!.querySelector<HTMLTextAreaElement>('#json-pattern-input')?.value ?? serializePatternJson(state.pattern);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(raw).then(
        () => { button.textContent = 'Copied'; },
        () => { button.textContent = 'Copy blocked'; },
      );
    } else {
      button.textContent = 'Unavailable';
    }
  } else if (action === 'download-json') {
    const raw = appEl!.querySelector<HTMLTextAreaElement>('#json-pattern-input')?.value ?? serializePatternJson(state.pattern);
    const blob = new Blob([raw], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${state.exampleId || 'pattern-witness'}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } else if (action === 'copy-share-link') {
    const result = encodePatternHash(state.pattern);
    const status = appEl!.querySelector('[data-share-status]');
    if ('error' in result) {
      if (status) status.textContent = result.error;
      return;
    }
    if (status) status.textContent = '';
    const shareHash = result.hash;
    const shareUrl = `${window.location.origin}${window.location.pathname}${shareHash}`;
    window.history.replaceState(null, '', shareHash);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(shareUrl).then(
        () => { button.textContent = 'Link copied'; },
        () => { button.textContent = 'URL updated'; },
      );
    } else {
      button.textContent = 'URL updated';
    }
  } else if (action === 'close-print' || action === 'close-witness' || action === 'close-rule-lab' || action === 'close-json') {
    closeActiveModal();
  } else if (action === 'close-modal-backdrop' && event.target === button) {
    closeActiveModal();
  } else if (action === 'trigger-print') {
    if (state.showWitnessModal && evaluateState(state).comparison?.status !== 'compared') return;
    window.print();
  } else if (action === 'reset-example') {
    state = resetExampleState(state);
    renderFull();
  } else if (action === 'new-swatch') {
    state = startNewSwatchState(state);
    renderFull();
  }
});

document.addEventListener('keydown', event => {
  const modalOpen = state.showPrintModal || state.showWitnessModal || state.showRuleLabModal || state.showJsonModal;
  if (!modalOpen && (event.ctrlKey || event.metaKey)) {
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
      const key = event.key.toLowerCase();
      if (key === 'z' && event.shiftKey) {
        event.preventDefault();
        state = redoState(state);
        renderFull();
        return;
      }
      if (key === 'z') {
        event.preventDefault();
        state = undoState(state);
        renderFull();
        return;
      }
      if (key === 'y') {
        event.preventDefault();
        state = redoState(state);
        renderFull();
        return;
      }
    }
  }
  if (!modalOpen) return;
  if (event.key === 'Escape') {
    closeActiveModal();
    return;
  }
  if (event.key === 'Tab') {
    const modal = appEl!.querySelector<HTMLElement>('.print-modal');
    if (!modal) return;
    const focusables = [...modal.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }
});

appEl.addEventListener('toggle', event => {
  const details = event.target as HTMLDetailsElement;
  if (details.hasAttribute('data-balance-audit')) balanceAuditOpen = details.open;
  if (details.hasAttribute('data-op-audit')) opAuditOpen = details.open;
}, true);

renderFull();
