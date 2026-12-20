import { checkPattern } from './core/check';
import { buildIntentTestEnvelope, MAX_INTENT_TEST_BYTES } from './core/intent-test';
import { buildIntentTestV2Envelope } from './core/intent-test-v2';
import { buildAlternativeWitness } from './core/alternative-replay';
import { decodePatternHash, encodePatternHash, formatPlainReport, isValidSide, parsePatternJson, serializePatternJson } from './core/io';
import type { Direction, Setup } from './core/model';
import { renderBalanceAuditHtml } from './ui/balance';
import { renderBaselineHtml } from './ui/baseline';
import { renderChartStageHtml, type ChartAlternativePreview } from './ui/chart';
import type { Selection } from './ui/diagram';
import { renderEditorHtml, renderRowNavListHtml } from './ui/editor';
import { esc } from './ui/escape';
import { renderExpectedIncreasesHtml } from './ui/expected-increases';
import { ImportGuard, readBoundedUtf8File, type ImportChannel } from './ui/file-import';
import { buildIntentDownloadFilename, canSaveIntentTest, checkSaveAllTargets, evaluateCandidateIntentFile } from './ui/intent-test';
import { renderLineageHtml } from './ui/lineage';
import { MARKER_CHALLENGE_ID, evaluateMarkerChallenge, renderMarkerChallengeHtml } from './ui/marker-challenge';
import { renderMarkerJourneyHtml } from './ui/marker-journey';
import { getSelectedAlternative, renderAlternativesPanelHtml } from './ui/placement-alternatives';
import { buildLabPair } from './core/rule-lab';
import { MAX_WITNESS_FILE_BYTES, buildFocusedWitnessCase, formatWitnessMarkdown, formatWitnessReport, isWitnessCaseEnvelope, parseWitnessCaseJson, serializeWitnessCase } from './core/witness-file';
import type { OpAuditFilter } from './ui/op-audit';
import { renderOpAuditHtml } from './ui/op-audit';
import { renderBaselineWitnessHtml, renderPrintCardsHtml } from './ui/print';
import { renderRepairHtml, renderVerdictsHtml } from './ui/results';
import { normalizeRuleLabState, renderRuleLabHtml } from './ui/rule-lab';
import {
  renderInspectorTabsHtml,
  renderMobileViewBarHtml,
  renderToolbarHtml,
  renderTourPanelHtml,
} from './ui/workspace';
import {
  addRowState,
  applyRepairState,
  applyReplacementState,
  cancelReplacementState,
  clearBaselineState,
  clearExpectedIncreasesState,
  clearLineageState,
  closeAlternativesState,
  createInitialState,
  evaluateState,
  findAlternativesState,
  importPatternState,
  loadExampleState,
  loadIntentTestState,
  loadLabPairState,
  loadMismatchDemoState,
  moveRowState,
  openWitnessCaseState,
  pinBaselineState,
  previewReplacementState,
  redoState,
  removeRowState,
  replayAlternativesState,
  resetExampleState,
  selectAlternativeState,
  selectRowState,
  selectStitchState,
  setExpectedIncreasesState,
  setFoundationField,
  setRowField,
  startNewSwatchState,
  switchPlacementRuleState,
  toggleAlternativeConsequenceState,
  traceStitchState,
  undoState,
  type InspectorTab,
  type MobileView,
} from './ui/state';

let state = createInitialState();
const importGuard = new ImportGuard();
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

function syncActiveRowAndPreset(): void {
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
      meta.innerHTML = '<span class="provenance-tag">Custom edit</span><span>Edited directly in the workspace.</span>';
    }
  }
}

function syncWorkspaceChrome(): void {
  const grid = appEl!.querySelector<HTMLElement>('.workspace-grid');
  if (grid) grid.dataset.mobileView = state.mobileView;
  for (const btn of appEl!.querySelectorAll<HTMLButtonElement>('[data-action="mobile-view"]')) {
    const active = btn.dataset.view === state.mobileView;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  for (const btn of appEl!.querySelectorAll<HTMLButtonElement>('[data-action="switch-tab"]')) {
    const active = btn.dataset.tab === state.inspectorTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
    const panel = appEl!.querySelector<HTMLElement>(`#tab-panel-${btn.dataset.tab}`);
    if (panel) panel.hidden = !active;
  }
}

function syncRowNavigator(report: ReturnType<typeof evaluateState>['report']): void {
  const navList = appEl!.querySelector<HTMLDivElement>('#row-nav-list');
  if (navList) navList.innerHTML = renderRowNavListHtml(state.pattern, state.activeRowIndex, report);
}

function renderAuditSlotHtml(
  report: ReturnType<typeof evaluateState>['report'],
  lineage: ReturnType<typeof evaluateState>['lineage'],
): string {
  if (!report.rows.length) {
    return `<div class="panel"><h2 class="panel-title">Audit &amp; trace</h2><p class="panel-note">Trace at least one valid row to inspect stitch lineage, balance math, and operation spans.</p></div>`;
  }
  return `
    <div class="panel">
      ${renderLineageHtml(report.rows, state.lineageTarget, lineage, state.lineageNotice)}
      ${renderBalanceAuditHtml(report.rows, balanceAuditOpen)}
      ${renderOpAuditHtml(state.pattern, report.rows, opAuditRowIndex, opAuditFilter, opAuditOpen)}
    </div>
  `;
}

function renderMarkerSlotHtml(
  report: ReturnType<typeof evaluateState>['report'],
  journeys: ReturnType<typeof evaluateState>['journeys'],
  replacementPreview: ReturnType<typeof evaluateState>['replacementPreview'],
): string {
  if (!journeys.length) {
    return `<div class="panel"><h2 class="panel-title">Marker journey</h2><p class="panel-note">Add a marker gap in Setup or a replacement marker on a row to trace its path across turns.</p></div>`;
  }
  return `
    <div class="panel">
      ${renderMarkerJourneyHtml(journeys, state.selectedMarkerId, report.rows, state.replacementTarget, replacementPreview)}
    </div>
  `;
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
  const chartSlot = appEl!.querySelector<HTMLElement>('#chart-slot');
  const challengeSlot = appEl!.querySelector<HTMLDivElement>('#challenge-slot');
  const expectedSlot = appEl!.querySelector<HTMLDivElement>('#expected-inc-slot');
  const alternativesSlot = appEl!.querySelector<HTMLDivElement>('#alternatives-slot');
  const baselineSlot = appEl!.querySelector<HTMLDivElement>('#baseline-slot');
  const verdictSlot = appEl!.querySelector<HTMLDivElement>('#verdicts-slot');
  const repairSlot = appEl!.querySelector<HTMLDivElement>('#repair-slot');
  const markerSlot = appEl!.querySelector<HTMLDivElement>('#marker-slot');
  const auditSlot = appEl!.querySelector<HTMLDivElement>('#audit-slot');
  const printSlot = appEl!.querySelector<HTMLDivElement>('#print-area');

  const idx = Math.min(Math.max(0, state.activeRowIndex), Math.max(0, state.pattern.rows.length - 1));
  const selectedAlt = getSelectedAlternative(state.alternativesResult, state.selectedAlternativeIndex);
  const selectedReplay = state.selectedAlternativeIndex !== null && state.alternativeReplays
    ? state.alternativeReplays[state.selectedAlternativeIndex]
    : undefined;
  const altPreview: ChartAlternativePreview | null = selectedAlt && state.alternativesResult?.status === 'ready'
    ? {
        row: state.alternativesResult.row,
        alternative: selectedAlt,
        replay: selectedReplay,
        consequenceFocused: state.alternativeConsequenceFocused,
      }
    : null;

  if (chartSlot) {
    chartSlot.innerHTML = renderChartStageHtml(
      state.pattern,
      report,
      state.activeRowIndex,
      state.selection,
      repair,
      lineage,
      [],
      altPreview,
    );
  }
  if (challengeSlot) {
    challengeSlot.innerHTML = renderMarkerChallengeHtml(
      state.challengeOpen,
      state.challengePredictions,
      state.challengeRevealed,
      state.exampleId === MARKER_CHALLENGE_ID,
    );
  }
  if (expectedSlot) {
    expectedSlot.innerHTML = renderExpectedIncreasesHtml(
      idx + 1,
      report.rows[idx],
      state.expectedIncreases[idx] ?? null,
      state.expectedIncreaseDraftRaw[idx],
      state.expectedIncreaseErrors[idx] ?? '',
      state.selection,
      Boolean(report.stopped),
      state.pendingIntentPreview,
      report.rows,
      state.expectedIncreases,
      state.expectedIncreaseDraftRaw,
      state.expectedIncreaseErrors,
    );
  }
  if (alternativesSlot) {
    alternativesSlot.innerHTML = renderAlternativesPanelHtml(
      idx + 1,
      state.alternativesResult,
      state.selectedAlternativeIndex,
      state.expectedIncreases[idx] ?? null,
      state.alternativeReplays,
      state.alternativeConsequenceFocused,
    );
  }
  if (baselineSlot) {
    const scrollOffsets = new Map(
      [...baselineSlot.querySelectorAll<HTMLElement>('[data-ruler-scroll]')].map(ruler => (
        [ruler.dataset.rulerScroll, ruler.scrollLeft] as const
      )),
    );
    baselineSlot.innerHTML = renderBaselineHtml(
      comparison,
      !report.stopped,
      state.selection,
      state.baselineNotice,
      state.pattern.rows.length,
      state.baseline,
      report,
    );
    for (const ruler of baselineSlot.querySelectorAll<HTMLElement>('[data-ruler-scroll]')) {
      ruler.scrollLeft = scrollOffsets.get(ruler.dataset.rulerScroll) ?? 0;
    }
  }
  if (verdictSlot) {
    verdictSlot.innerHTML = renderVerdictsHtml(state.pattern, report, state.selection, state.copyNotice, {
      balanceOpen: balanceAuditOpen,
      opOpen: opAuditOpen,
      opRowIndex: opAuditRowIndex,
      opFilter: opAuditFilter,
      includeAudits: false,
    });
  }
  if (markerSlot) {
    markerSlot.innerHTML = renderMarkerSlotHtml(report, journeys, replacementPreview);
  }
  if (auditSlot) {
    auditSlot.innerHTML = renderAuditSlotHtml(report, lineage);
  }
  if (repairSlot) repairSlot.innerHTML = renderRepairHtml(report, effectiveRepairIndex, state.preserve, repair);
  if (printSlot) {
    printSlot.innerHTML = state.showWitnessModal
      ? renderBaselineWitnessHtml(state.baseline, state.pattern, report, comparison)
      : renderPrintCardsHtml(state.pattern, report, repair);
  }
  syncRowNavigator(report);
  syncWorkspaceChrome();
  syncActiveRowAndPreset();
  syncHistoryButtons();
  renderModals(report, repair, comparison);
}

function renderFull(): void {
  const { report } = evaluateState(state);
  appEl!.innerHTML = `
    <div class="app-shell">
      <a class="skip-link" href="#chart-slot">Skip to stitch chart</a>
      ${renderToolbarHtml(state.exampleId, state.tourOpen, state.past.length > 0, state.future.length > 0)}
      ${renderTourPanelHtml(state.exampleId, state.tourOpen)}
      ${renderMobileViewBarHtml(state.mobileView)}

      <main class="workspace-grid" data-mobile-view="${state.mobileView}">
        <section id="editor-slot" class="col-editor" aria-label="Pattern setup and row editor">
          ${renderEditorHtml(state.pattern, state.activeRowIndex, report)}
        </section>
        <section id="chart-slot" class="col-chart" tabindex="-1" aria-label="Physical stitch chart"></section>
        <section id="inspector-slot" class="col-inspector" aria-label="Inspector">
          ${renderInspectorTabsHtml(state.inspectorTab)}
          <div id="tab-panel-checks" class="inspector-panel" role="tabpanel" aria-labelledby="inspector-tab-checks" ${state.inspectorTab === 'checks' ? '' : 'hidden'}>
            <div id="challenge-slot"></div>
            <div id="expected-inc-slot"></div>
            <div id="alternatives-slot"></div>
            <div id="verdicts-slot"></div>
          </div>
          <div id="tab-panel-compare" class="inspector-panel" role="tabpanel" aria-labelledby="inspector-tab-compare" ${state.inspectorTab === 'compare' ? '' : 'hidden'}>
            <div id="baseline-slot"></div>
          </div>
          <div id="tab-panel-repair" class="inspector-panel" role="tabpanel" aria-labelledby="inspector-tab-repair" ${state.inspectorTab === 'repair' ? '' : 'hidden'}>
            <div id="repair-slot"></div>
          </div>
          <div id="tab-panel-marker" class="inspector-panel" role="tabpanel" aria-labelledby="inspector-tab-marker" ${state.inspectorTab === 'marker' ? '' : 'hidden'}>
            <div id="marker-slot"></div>
          </div>
          <div id="tab-panel-audit" class="inspector-panel" role="tabpanel" aria-labelledby="inspector-tab-audit" ${state.inspectorTab === 'audit' ? '' : 'hidden'}>
            <div id="audit-slot"></div>
          </div>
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
    importGuard.cancel('json');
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
  } else if (field === 'expected-inc') {
    const idx = Math.min(Math.max(0, state.activeRowIndex), Math.max(0, state.pattern.rows.length - 1));
    state = { ...state, expectedIncreaseDraftRaw: { ...state.expectedIncreaseDraftRaw, [idx]: target.value } };
    const saveBtn = appEl!.querySelector<HTMLButtonElement>('[data-action="save-intent-test"]');
    if (saveBtn) {
      const report = checkPattern(state.pattern);
      saveBtn.disabled = !canSaveIntentTest(
        report.rows[idx],
        state.expectedIncreases[idx] ?? null,
        target.value,
        state.expectedIncreaseErrors[idx] ?? '',
        Boolean(report.stopped),
      );
    }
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
  } else if (field === 'challenge-pred' && target.dataset.pair) {
    const pair = target.dataset.pair;
    state = {
      ...state,
      challengePredictions: { ...state.challengePredictions, [pair]: (target as HTMLInputElement).checked },
    };
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>(`[data-field="challenge-pred"][data-pair="${pair}"]`)?.focus({ preventScroll: true });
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
    void handleFileImport(
      target as HTMLInputElement,
      'witness',
      MAX_WITNESS_FILE_BYTES,
      (_file, text) => {
        const parsed = parseWitnessCaseJson(text);
        if ('error' in parsed) {
          state = { ...state, baselineNotice: parsed.error };
          renderOutputsOnly();
          return;
        }
        state = openWitnessCaseState(state, parsed.baseline, parsed.draft);
        renderFull();
        appEl!.querySelector<HTMLButtonElement>('[data-action="open-witness"]')?.focus({ preventScroll: true });
      },
      (_file, error) => {
        state = { ...state, baselineNotice: error };
        renderOutputsOnly();
      },
    );
  } else if (field === 'json-file') {
    void handleFileImport(
      target as HTMLInputElement,
      'json',
      262_144,
      (_file, text) => {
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
      },
      (_file, error) => {
        state = { ...state, jsonError: error };
        const { report, repair, comparison } = evaluateState(state);
        renderModals(report, repair, comparison);
      },
    );
  } else if (field === 'intent-file') {
    void handleFileImport(
      target as HTMLInputElement,
      'intent',
      MAX_INTENT_TEST_BYTES,
      (file, text) => {
        state = { ...state, pendingIntentPreview: evaluateCandidateIntentFile(file.name, text) };
        renderOutputsOnly();
        const focusBtn = appEl!.querySelector<HTMLButtonElement>('[data-action="confirm-load-intent"], [data-action="cancel-load-intent"]');
        focusBtn?.focus({ preventScroll: true });
      },
      (file, error) => {
        state = { ...state, pendingIntentPreview: { filename: file.name, status: 'error', error } };
        renderOutputsOnly();
        appEl!.querySelector<HTMLButtonElement>('[data-action="cancel-load-intent"]')?.focus({ preventScroll: true });
      },
    );
  }
});

async function handleFileImport(
  input: HTMLInputElement,
  channel: ImportChannel,
  maxBytes: number,
  onText: (file: File, text: string) => void,
  onError: (file: File, error: string) => void,
): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;
  const token = importGuard.begin(channel, state.draftEpoch);
  try {
    const read = await readBoundedUtf8File(file, maxBytes, channel === 'intent' ? 'preserve-bom' : 'strip-bom');
    if (!importGuard.isCurrent(channel, token, state.draftEpoch)) return;
    if ('error' in read) onError(file, read.error);
    else onText(file, read.text);
  } finally {
    input.value = '';
  }
}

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

function inspectStitch(selection: Selection, originSelector: string): void {
  const chart = appEl!.querySelector<HTMLElement>('#chart-slot');
  const revealChart = state.mobileView === 'compare' && chart?.getClientRects().length === 0;
  const previousRow = state.activeRowIndex;
  state = selectStitchState(state, selection);
  if (revealChart) state = { ...state, mobileView: 'inspect', inspectorTab: 'checks' };
  if (previousRow !== state.activeRowIndex) {
    const { report } = evaluateState(state);
    const editorSlot = appEl!.querySelector<HTMLElement>('#editor-slot');
    if (editorSlot) editorSlot.innerHTML = renderEditorHtml(state.pattern, state.activeRowIndex, report);
  }
  renderOutputsOnly();

  const highlight = selection.source === 'expected-missing' ? 'missing-highlight' : 'highlighted';
  const cell = chart?.querySelector<HTMLElement>(`[data-diagram-row="${selection.row}"] .fabric-cell.${highlight}`);
  const strip = cell?.closest<HTMLElement>('.diagram-scroll');
  if (cell && strip) {
    const left = cell.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    if (left < 0 || left + cell.offsetWidth > strip.clientWidth) {
      strip.scrollLeft += left - (strip.clientWidth - cell.offsetWidth) / 2;
    }
  }
  if (revealChart) {
    (cell ?? chart)?.focus();
  } else {
    const origin = appEl!.querySelector<HTMLElement>(originSelector);
    (origin ?? cell ?? chart)?.focus({ preventScroll: true });
  }
}

appEl.addEventListener('keydown', event => {
  const target = event.target as HTMLElement;
  if (target.getAttribute('role') === 'tab' && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    const tabs = [...appEl!.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const current = tabs.indexOf(target as HTMLButtonElement);
    if (current !== -1) {
      event.preventDefault();
      const nextIdx = event.key === 'Home' ? 0
        : event.key === 'End' ? tabs.length - 1
          : event.key === 'ArrowRight' ? (current + 1) % tabs.length
            : (current - 1 + tabs.length) % tabs.length;
      const nextTab = tabs[nextIdx];
      state = { ...state, inspectorTab: nextTab.dataset.tab as InspectorTab };
      syncWorkspaceChrome();
      nextTab.focus();
    }
    return;
  }
  if (event.key === 'Escape' && state.tourOpen && target.closest('#judge-tour-panel')) {
    state = { ...state, tourOpen: false };
    const panel = appEl!.querySelector<HTMLElement>('#judge-tour-panel');
    const toggle = appEl!.querySelector<HTMLButtonElement>('[data-action="toggle-tour"]');
    if (panel) panel.hidden = true;
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.focus();
    }
    return;
  }
  if (event.key === 'Enter' && target.id === 'lineage-output-input') {
    event.preventDefault();
    runLineageTrace();
  } else if (event.key === 'Enter' && target.id === 'replacement-gap-input') {
    event.preventDefault();
    runReplacementPreview();
  } else if (event.key === 'Enter' && target.id === 'expected-inc-input') {
    event.preventDefault();
    const idx = Math.min(Math.max(0, state.activeRowIndex), Math.max(0, state.pattern.rows.length - 1));
    state = setExpectedIncreasesState(state, idx, (target as HTMLInputElement).value);
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>('#expected-inc-input')?.focus({ preventScroll: true });
  }
});

appEl.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!button) return;
  const action = button.dataset.action;

  if (action === 'toggle-tour') {
    state = { ...state, tourOpen: !state.tourOpen };
    const panel = appEl!.querySelector<HTMLElement>('#judge-tour-panel');
    if (panel) panel.hidden = !state.tourOpen;
    button.setAttribute('aria-expanded', String(state.tourOpen));
  } else if (action === 'switch-tab' && button.dataset.tab) {
    state = { ...state, inspectorTab: button.dataset.tab as InspectorTab };
    syncWorkspaceChrome();
    appEl!.querySelector<HTMLButtonElement>(`#inspector-tab-${state.inspectorTab}`)?.focus({ preventScroll: true });
  } else if (action === 'mobile-view' && button.dataset.view) {
    const view = button.dataset.view as MobileView;
    const inspectorTab = view === 'compare' ? 'compare' : state.inspectorTab === 'compare' ? 'checks' : state.inspectorTab;
    state = { ...state, mobileView: view, inspectorTab };
    syncWorkspaceChrome();
  } else if (action === 'select-row') {
    state = selectRowState(state, Number(button.dataset.index));
    const idx = state.activeRowIndex;
    renderFull();
    const rowBtn = appEl!.querySelector<HTMLButtonElement>(`#row-nav-list [data-action="select-row"][data-index="${idx}"]`);
    if (button.closest('#chart-slot')) {
      appEl!.querySelector<HTMLButtonElement>(`#chart-slot [data-action="select-row"]:not(:disabled)`)?.focus({ preventScroll: true });
    } else {
      rowBtn?.focus({ preventScroll: true });
    }
  } else if (action === 'undo') {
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
    importGuard.cancel('witness');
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
    inspectStitch(
      { row, positions, instruction, findingIndex: fi, source: 'finding' },
      `${slot} [data-action="select-finding"][data-row="${row}"][data-finding-index="${fi}"]`,
    );
  } else if (action === 'select-cell' || action === 'select-token') {
    if (button.closest('.alt-chart-preview')) return;
    const row = Number(button.dataset.row);
    const instruction = Number(button.dataset.instruction);
    const positions = button.dataset.positions
      ? button.dataset.positions.split(',').map(Number).filter(n => !Number.isNaN(n))
      : [];
    const slot = button.closest<HTMLElement>('[id$="-slot"]')?.id;
    const origin = `${slot ? `#${slot} ` : ''}.${button.classList[0]}[data-action="${action}"][data-row="${row}"][data-instruction="${instruction}"]`;
    inspectStitch({ row, positions, instruction, source: action === 'select-cell' ? 'diagram' : 'token' }, origin);
  } else if (action === 'trace-back') {
    runLineageTrace();
  } else if (action === 'set-expected-inc') {
    const idx = Math.min(Math.max(0, state.activeRowIndex), Math.max(0, state.pattern.rows.length - 1));
    const input = appEl!.querySelector<HTMLInputElement>('#expected-inc-input');
    state = setExpectedIncreasesState(state, idx, input?.value ?? '');
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>('#expected-inc-input')?.focus({ preventScroll: true });
  } else if (action === 'clear-expected-inc') {
    const idx = Math.min(Math.max(0, state.activeRowIndex), Math.max(0, state.pattern.rows.length - 1));
    state = clearExpectedIncreasesState(state, idx);
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>('#expected-inc-input')?.focus({ preventScroll: true });
  } else if (action === 'select-missing-inc') {
    const row = Number(button.dataset.row);
    const position = Number(button.dataset.position);
    inspectStitch(
      { row, positions: [position], source: 'expected-missing' },
      `[data-action="select-missing-inc"][data-row="${row}"][data-position="${position}"]`,
    );
  } else if (action === 'save-intent-test') {
    const idx = Math.min(Math.max(0, state.activeRowIndex), Math.max(0, state.pattern.rows.length - 1));
    const target = state.expectedIncreases[idx] ?? null;
    const draftRaw = state.expectedIncreaseDraftRaw[idx];
    const error = state.expectedIncreaseErrors[idx] ?? '';
    const { report } = evaluateState(state);
    if (!canSaveIntentTest(report.rows[idx], target, draftRaw, error, Boolean(report.stopped)) || !target) return;
    const built = buildIntentTestEnvelope(state.pattern, idx + 1, target.positions);
    if ('error' in built) {
      state = { ...state, expectedIncreaseErrors: { ...state.expectedIncreaseErrors, [idx]: built.error } };
      renderOutputsOnly();
      return;
    }
    const blob = new Blob([built.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildIntentDownloadFilename(state.exampleId, idx + 1);
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } else if (action === 'save-all-intent-tests') {
    const { report } = evaluateState(state);
    const check = checkSaveAllTargets(
      report.rows,
      state.expectedIncreases,
      state.expectedIncreaseDraftRaw,
      state.expectedIncreaseErrors,
      Boolean(report.stopped),
    );
    if (!check.canSave) return;
    const built = buildIntentTestV2Envelope(state.pattern, check.targets);
    if ('error' in built) {
      state = { ...state, pendingIntentPreview: { filename: 'Save all targets', status: 'error', error: built.error } };
      renderOutputsOnly();
      return;
    }
    const blob = new Blob([built.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${state.exampleId || 'pattern-witness'}-multi-intent-v2.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } else if (action === 'confirm-load-intent') {
    const preview = state.pendingIntentPreview;
    if (!preview) return;
    if (preview.status === 'ready-v2') {
      const { report, targetOutcomes, envelope } = preview.v2Result;
      if (report.stopped || !targetOutcomes.some(o => o.status === 'match' || o.status === 'mismatch')) return;
      importGuard.cancel('intent');
      state = loadIntentTestState(state, envelope);
      renderFull();
      appEl!.querySelector<HTMLInputElement>('#expected-inc-input')?.focus({ preventScroll: true });
      return;
    }
    if (preview.status !== 'ready') return;
    const { status } = preview.result.outcome;
    if (status !== 'match' && status !== 'mismatch') return;
    importGuard.cancel('intent');
    state = loadIntentTestState(state, preview.result.envelope);
    renderFull();
    appEl!.querySelector<HTMLInputElement>('#expected-inc-input')?.focus({ preventScroll: true });
  } else if (action === 'cancel-load-intent') {
    importGuard.cancel('intent');
    state = { ...state, pendingIntentPreview: null };
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>('[data-field="intent-file"]')?.focus({ preventScroll: true });
  } else if (action === 'load-mismatch-demo') {
    importGuard.cancel('intent');
    state = loadMismatchDemoState(state);
    renderFull();
    appEl!.querySelector<HTMLInputElement>('#expected-inc-input')?.focus({ preventScroll: true });
  } else if (action === 'find-alternatives') {
    state = findAlternativesState(state);
    renderOutputsOnly();
    const firstAlt = appEl!.querySelector<HTMLButtonElement>('#alternatives-slot [data-action="replay-alternatives"], #alternatives-slot [data-action="select-alternative"]');
    (firstAlt ?? appEl!.querySelector<HTMLButtonElement>('#alternatives-slot [data-action="close-alternatives"]'))?.focus({ preventScroll: true });
  } else if (action === 'replay-alternatives') {
    state = replayAlternativesState(state);
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('#alternatives-slot [data-action="select-alternative"], #alternatives-slot [data-action="replay-alternatives"]')?.focus({ preventScroll: true });
  } else if (action === 'inspect-alt-consequence') {
    state = toggleAlternativeConsequenceState(state);
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('#alternatives-slot [data-action="inspect-alt-consequence"]')?.focus({ preventScroll: true });
  } else if (action === 'download-alt-witness') {
    const idx = state.selectedAlternativeIndex;
    const outcome = idx !== null ? state.alternativeReplays?.[idx] : undefined;
    if (!outcome) return;
    const built = buildAlternativeWitness(state.pattern, outcome);
    if ('error' in built) {
      state = { ...state, alternativeNotice: built.error };
      renderOutputsOnly();
      return;
    }
    const blob = new Blob([built.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = built.filename;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } else if (action === 'select-alternative') {
    const altIndex = Number(button.dataset.altIndex);
    state = selectAlternativeState(state, altIndex);
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>(`#alternatives-slot [data-action="select-alternative"][data-alt-index="${altIndex}"]`)?.focus({ preventScroll: true });
  } else if (action === 'open-challenge') {
    state = { ...state, challengeOpen: true, inspectorTab: 'checks', mobileView: 'inspect' };
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>('#marker-challenge-panel input[data-field="challenge-pred"]')?.focus({ preventScroll: true });
  } else if (action === 'close-challenge') {
    state = { ...state, challengeOpen: false };
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="open-challenge"]')?.focus({ preventScroll: true });
  } else if (action === 'challenge-reveal') {
    state = { ...state, challengeRevealed: true };
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('[data-action="challenge-reveal"]')?.focus({ preventScroll: true });
  } else if (action === 'challenge-reset') {
    state = { ...state, challengePredictions: {}, challengeRevealed: false };
    renderOutputsOnly();
    appEl!.querySelector<HTMLInputElement>('#marker-challenge-panel input[data-field="challenge-pred"]')?.focus({ preventScroll: true });
  } else if (action === 'challenge-load-fixture') {
    state = loadExampleState(state, MARKER_CHALLENGE_ID);
    state = { ...state, challengeOpen: true, inspectorTab: 'checks', mobileView: 'inspect' };
    renderFull();
    appEl!.querySelector<HTMLButtonElement>('[data-action="challenge-reveal"]')?.focus({ preventScroll: true });
  } else if (action === 'challenge-inspect-pair') {
    const altIndex = Number(button.dataset.altIndex);
    const { pattern: challengePattern, altResult, replays } = evaluateMarkerChallenge();
    const alt = altResult.alternatives[altIndex];
    const replay = replays[altIndex];
    if (!alt || !replay) return;
    // Load the challenge fixture explicitly ONLY if user asked via inspect-pair when not already on it,
    // wait: spec says preview has zero side effects on unrelated work! So render read-only in challenge chart preview via state?
    // If already on the 2-row fixture, open its read-only replay preview directly; otherwise load read-only preview on challengePattern in chart without touching draft!
    if (JSON.stringify(state.pattern) === JSON.stringify(challengePattern)) {
      state = {
        ...state,
        activeRowIndex: 0,
        repairRowIndex: 0,
        alternativesResult: altResult,
        alternativeReplays: replays,
        selectedAlternativeIndex: altIndex,
        alternativeConsequenceFocused: replay.status === 'regression',
        inspectorTab: 'checks',
        mobileView: 'inspect',
      };
      renderOutputsOnly();
      appEl!.querySelector<HTMLButtonElement>(`[data-action="challenge-inspect-pair"][data-alt-index="${altIndex}"]`)?.focus({ preventScroll: true });
    } else {
      const chartSlot = appEl!.querySelector<HTMLElement>('#chart-slot');
      if (chartSlot) {
        const { report, repair, lineage } = evaluateState(state);
        chartSlot.innerHTML = renderChartStageHtml(
          state.pattern, report, state.activeRowIndex, state.selection, repair, lineage, [],
          { row: 1, alternative: alt, replay, consequenceFocused: replay.status === 'regression' },
        );
      }
      appEl!.querySelector<HTMLButtonElement>(`[data-action="challenge-inspect-pair"][data-alt-index="${altIndex}"]`)?.focus({ preventScroll: true });
    }
  } else if (action === 'challenge-download-witness') {
    const altIndex = Number(button.dataset.altIndex);
    const { pattern: challengePattern, replays } = evaluateMarkerChallenge();
    const outcome = replays[altIndex];
    if (!outcome) return;
    const built = buildAlternativeWitness(challengePattern, outcome);
    if ('error' in built) return;
    const blob = new Blob([built.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = built.filename;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } else if (action === 'close-alternatives') {
    state = closeAlternativesState(state);
    renderOutputsOnly();
    appEl!.querySelector<HTMLButtonElement>('#alternatives-slot [data-action="find-alternatives"]')?.focus({ preventScroll: true });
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
