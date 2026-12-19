import { checkPattern } from './core/check';
import { EXAMPLES, clonePattern } from './core/examples';
import { emptyRow, type Direction, type PatternInput, type Setup, type Side } from './core/model';
import { suggestRepair, type RepairResult } from './core/repair';
import { renderDiagramHtml, type Selection } from './ui/diagram';
import { renderEditorHtml } from './ui/editor';
import { esc } from './ui/escape';
import { renderPrintCardsHtml } from './ui/print';
import { renderRepairHtml, renderVerdictsHtml } from './ui/results';

const CATEGORY_LABELS: Record<string, string> = {
  demo: 'Judge demos',
  repair: 'Repairs & conflicts',
  'multi-row': 'Multi-row & marker loss',
  'edge-cases': 'Controls & edge cases',
  invalid: 'Invalid inputs',
};

interface AppState {
  exampleId: string;
  lastLoadedExampleId: string;
  pattern: PatternInput;
  activeRowIndex: number;
  repairRowIndex: number;
  preserve: Side;
  selection: Selection | null;
  showPrintModal: boolean;
}

const initialExample = EXAMPLES[0];
const state: AppState = {
  exampleId: initialExample.id,
  lastLoadedExampleId: initialExample.id,
  pattern: clonePattern(initialExample.pattern),
  activeRowIndex: 0,
  repairRowIndex: 0,
  preserve: 'left',
  selection: null,
  showPrintModal: false,
};

const appEl = document.querySelector<HTMLDivElement>('#app');
if (!appEl) throw new Error('Missing #app root element.');

function computeState() {
  const report = checkPattern(state.pattern);
  // Clamp locally instead of clobbering state.repairRowIndex during transient invalid edits.
  const effectiveRepairIndex = report.rows.length > 0
    ? Math.min(state.repairRowIndex, report.rows.length - 1)
    : 0;
  let repair: RepairResult | null = null;
  if (report.rows.length > 0 && report.rows[effectiveRepairIndex]) {
    repair = suggestRepair(state.pattern, effectiveRepairIndex, state.preserve);
  }
  return { report, repair, effectiveRepairIndex };
}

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

function syncActiveRowHighlight(): void {
  for (const card of appEl!.querySelectorAll<HTMLElement>('[data-editor-row]')) {
    const idx = Number(card.dataset.editorRow);
    card.classList.toggle('active-row', idx === state.activeRowIndex);
  }
}

function renderOutputsOnly(): void {
  const { report, repair, effectiveRepairIndex } = computeState();
  const verdictSlot = appEl!.querySelector<HTMLDivElement>('#verdicts-slot');
  const diagramSlot = appEl!.querySelector<HTMLDivElement>('#diagram-slot');
  const repairSlot = appEl!.querySelector<HTMLDivElement>('#repair-slot');
  const printSlot = appEl!.querySelector<HTMLDivElement>('#print-area');

  if (verdictSlot) verdictSlot.innerHTML = renderVerdictsHtml(state.pattern, report, state.selection);
  if (diagramSlot) diagramSlot.innerHTML = renderDiagramHtml(state.pattern, report.rows, state.selection, repair);
  if (repairSlot) repairSlot.innerHTML = renderRepairHtml(report, effectiveRepairIndex, state.preserve, repair);
  if (printSlot) printSlot.innerHTML = renderPrintCardsHtml(state.pattern, report, repair);
  syncActiveRowHighlight();

  const modalSlot = appEl!.querySelector<HTMLDivElement>('#print-modal-slot');
  if (modalSlot) {
    modalSlot.innerHTML = state.showPrintModal
      ? `
        <div class="print-modal-backdrop" data-action="close-print-backdrop">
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
      `
      : '';
  }
}

function renderFull(): void {
  const currentExample = EXAMPLES.find(e => e.id === state.exampleId);
  const metaHtml = currentExample
    ? `
      <span class="provenance-tag ${currentExample.provenance.startsWith('Published') ? 'sourced' : ''}">${esc(currentExample.provenance)}</span>
      <span>${esc(currentExample.summary)}</span>
    `
    : `<span class="provenance-tag">Custom edit</span><span>Edited directly in the workspace.</span>`;

  appEl!.innerHTML = `
    <div class="app-shell">
      <header class="masthead">
        <div class="brand">
          <h1>Pattern Witness</h1>
          <p class="subtitle">Check where flat single-crochet rows widen around a stitch marker or at both edges — without trusting row counts alone.</p>
        </div>
        <div class="masthead-actions">
          <button type="button" class="btn" data-action="new-swatch">New swatch</button>
          <button type="button" class="btn" data-action="open-print">Print sampler card</button>
          <button type="button" class="btn" data-action="reset-example">Reset example</button>
        </div>
      </header>

      <section class="preset-bar" aria-label="Sample patterns">
        <label for="example-select">Example</label>
        <select id="example-select" data-field="example">${renderPresetOptions()}</select>
        <div class="preset-meta">${metaHtml}</div>
      </section>

      <main class="workspace-grid">
        <section id="editor-slot">${renderEditorHtml(state.pattern, state.activeRowIndex)}</section>
        <section>
          <div id="verdicts-slot"></div>
          <div id="diagram-slot"></div>
          <div id="repair-slot"></div>
        </section>
      </main>

      <div id="print-area" class="print-preview-area"></div>
      <div id="print-modal-slot"></div>
    </div>
  `;

  renderOutputsOnly();
}

function autoPickRepairRow(): void {
  const report = checkPattern(state.pattern);
  const failingIdx = report.rows.findIndex(r =>
    r.checks.mirror.verdict === 'fail' || r.checks.edge.verdict === 'fail',
  );
  state.repairRowIndex = failingIdx === -1 ? 0 : failingIdx;
}

function loadExample(id: string): void {
  const ex = EXAMPLES.find(e => e.id === id);
  if (!ex) return;
  state.exampleId = ex.id;
  state.lastLoadedExampleId = ex.id;
  state.pattern = clonePattern(ex.pattern);
  state.activeRowIndex = 0;
  state.selection = null;
  state.preserve = 'left';
  autoPickRepairRow();
  renderFull();
}

function startNewSwatch(): void {
  state.exampleId = '';
  state.pattern = {
    width: '6',
    marker: '3',
    direction: 'ltr',
    confirmTurning: false,
    rows: [{ ...emptyRow(), text: '', setup: 'uncounted' }],
  };
  state.activeRowIndex = 0;
  state.repairRowIndex = 0;
  state.selection = null;
  state.preserve = 'left';
  renderFull();
}

function markCustom(): void {
  if (!state.exampleId) return;
  state.exampleId = '';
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

function closePrintModal(): void {
  if (!state.showPrintModal) return;
  state.showPrintModal = false;
  renderOutputsOnly();
  appEl!.querySelector<HTMLButtonElement>('[data-action="open-print"]')?.focus();
}

appEl.addEventListener('input', event => {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  const field = target.dataset.field;
  if (!field) return;

  if (field === 'width') {
    state.pattern.width = target.value;
    state.selection = null;
    markCustom();
    renderOutputsOnly();
  } else if (field === 'marker') {
    state.pattern.marker = target.value;
    state.selection = null;
    markCustom();
    renderOutputsOnly();
  } else if (field === 'row-text') {
    const idx = Number(target.dataset.index);
    state.pattern.rows[idx].text = target.value;
    state.activeRowIndex = idx;
    state.repairRowIndex = idx;
    state.selection = null;
    markCustom();
    renderOutputsOnly();
  } else if (field === 'row-expected') {
    const idx = Number(target.dataset.index);
    state.pattern.rows[idx].expected = target.value;
    state.selection = null;
    markCustom();
    renderOutputsOnly();
  } else if (field === 'row-replacement') {
    const idx = Number(target.dataset.index);
    state.pattern.rows[idx].replacement = target.value;
    state.selection = null;
    markCustom();
    renderOutputsOnly();
  }
});

appEl.addEventListener('change', event => {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  const field = target.dataset.field;
  if (!field) return;

  if (field === 'example') {
    loadExample(target.value);
  } else if (field === 'direction') {
    state.pattern.direction = target.value as Direction;
    state.selection = null;
    markCustom();
    renderFull();
  } else if (field === 'confirmTurning') {
    state.pattern.confirmTurning = (target as HTMLInputElement).checked;
    state.selection = null;
    markCustom();
    renderOutputsOnly();
  } else if (field === 'row-setup') {
    const idx = Number(target.dataset.index);
    state.pattern.rows[idx].setup = target.value as Setup;
    state.selection = null;
    markCustom();
    renderOutputsOnly();
  } else if (field === 'row-mirror') {
    const idx = Number(target.dataset.index);
    state.pattern.rows[idx].mirror = (target as HTMLInputElement).checked;
    state.activeRowIndex = idx;
    state.repairRowIndex = idx;
    state.selection = null;
    target.closest('.toggle-chip')?.classList.toggle('active', state.pattern.rows[idx].mirror);
    markCustom();
    renderOutputsOnly();
  } else if (field === 'row-edge') {
    const idx = Number(target.dataset.index);
    state.pattern.rows[idx].edge = (target as HTMLInputElement).checked;
    state.activeRowIndex = idx;
    state.repairRowIndex = idx;
    state.selection = null;
    target.closest('.toggle-chip')?.classList.toggle('active', state.pattern.rows[idx].edge);
    markCustom();
    renderOutputsOnly();
  } else if (field === 'repair-row') {
    state.repairRowIndex = Number(target.value);
    renderOutputsOnly();
  } else if (field === 'repair-preserve') {
    state.preserve = target.value as Side;
    renderOutputsOnly();
  }
});

appEl.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!button) return;
  const action = button.dataset.action;

  if (action === 'add-row') {
    state.pattern.rows.push({ ...emptyRow(), setup: 'uncounted' });
    state.activeRowIndex = state.pattern.rows.length - 1;
    state.repairRowIndex = state.activeRowIndex;
    markCustom();
    renderFull();
  } else if (action === 'remove-row') {
    const idx = Number(button.dataset.index);
    if (state.pattern.rows.length > 1) {
      state.pattern.rows.splice(idx, 1);
      state.activeRowIndex = Math.max(0, Math.min(state.activeRowIndex, state.pattern.rows.length - 1));
      if (state.repairRowIndex > idx) state.repairRowIndex--;
      else if (state.repairRowIndex >= state.pattern.rows.length) state.repairRowIndex = state.pattern.rows.length - 1;
      state.selection = null;
      markCustom();
      renderFull();
    }
  } else if (action === 'move-row-up') {
    const idx = Number(button.dataset.index);
    if (idx > 0) {
      const [row] = state.pattern.rows.splice(idx, 1);
      state.pattern.rows.splice(idx - 1, 0, row);
      state.activeRowIndex = idx - 1;
      if (state.repairRowIndex === idx) state.repairRowIndex = idx - 1;
      else if (state.repairRowIndex === idx - 1) state.repairRowIndex = idx;
      state.selection = null;
      markCustom();
      renderFull();
    }
  } else if (action === 'move-row-down') {
    const idx = Number(button.dataset.index);
    if (idx < state.pattern.rows.length - 1) {
      const [row] = state.pattern.rows.splice(idx, 1);
      state.pattern.rows.splice(idx + 1, 0, row);
      state.activeRowIndex = idx + 1;
      if (state.repairRowIndex === idx) state.repairRowIndex = idx + 1;
      else if (state.repairRowIndex === idx + 1) state.repairRowIndex = idx;
      state.selection = null;
      markCustom();
      renderFull();
    }
  } else if (action === 'select-finding') {
    const row = Number(button.dataset.row);
    const fi = Number(button.dataset.findingIndex);
    const positions = button.dataset.positions
      ? button.dataset.positions.split(',').map(Number).filter(n => !Number.isNaN(n))
      : [];
    const instruction = button.dataset.instruction ? Number(button.dataset.instruction) : undefined;
    state.selection = { row, positions, instruction, findingIndex: fi, source: 'finding' };
    state.activeRowIndex = row - 1;
    state.repairRowIndex = row - 1;
    renderOutputsOnly();
  } else if (action === 'select-cell' || action === 'select-token') {
    const row = Number(button.dataset.row);
    const instruction = Number(button.dataset.instruction);
    const positions = button.dataset.positions
      ? button.dataset.positions.split(',').map(Number).filter(n => !Number.isNaN(n))
      : [];
    state.selection = {
      row,
      positions,
      instruction,
      source: action === 'select-cell' ? 'diagram' : 'token',
    };
    state.activeRowIndex = row - 1;
    state.repairRowIndex = row - 1;
    renderOutputsOnly();
  } else if (action === 'apply-repair') {
    const { repair } = computeState();
    if (repair?.canApply && repair.candidate) {
      state.pattern = clonePattern(repair.candidate.proposedPattern);
      state.selection = null;
      markCustom();
      renderFull();
    }
  } else if (action === 'open-print') {
    state.showPrintModal = true;
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="close-print"]')?.focus();
  } else if (action === 'close-print') {
    closePrintModal();
  } else if (action === 'close-print-backdrop' && event.target === button) {
    closePrintModal();
  } else if (action === 'trigger-print') {
    window.print();
  } else if (action === 'reset-example') {
    loadExample(state.lastLoadedExampleId || initialExample.id);
  } else if (action === 'new-swatch') {
    startNewSwatch();
  }
});

document.addEventListener('keydown', event => {
  if (!state.showPrintModal) return;
  if (event.key === 'Escape') {
    closePrintModal();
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

renderFull();
