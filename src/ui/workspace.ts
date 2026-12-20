import { EXAMPLES, type PatternExample } from '../core/examples';
import { esc } from './escape';
import type { InspectorTab, MobileView } from './state';

export const CATEGORY_LABELS: Record<string, string> = {
  demo: 'Judge demos',
  repair: 'Repairs & conflicts',
  'multi-row': 'Multi-row & marker loss',
  'edge-cases': 'Controls & edge cases',
  invalid: 'Invalid inputs',
};

export const JUDGE_STEPS = [
  { id: 'judge-switch-2-7', label: '1. Switch rule (2 & 7)' },
  { id: 'eight-stitch-safe-repair', label: '2. Safe repair (3 & 7)' },
  { id: 'downstream-marker-loss', label: '3. Blocked marker loss' },
  { id: 'conflicting-local-rules', label: '4. Conflicting rules' },
  { id: 'baseline-manual-edit', label: '5. Compare manual edit' },
];

export const INSPECTOR_TABS: { id: InspectorTab; label: string }[] = [
  { id: 'checks', label: 'Checks' },
  { id: 'compare', label: 'Compare' },
  { id: 'repair', label: 'Repair' },
  { id: 'marker', label: 'Marker' },
  { id: 'audit', label: 'Audit' },
];

export const MOBILE_VIEWS: { id: MobileView; label: string }[] = [
  { id: 'inspect', label: 'Inspect' },
  { id: 'edit', label: 'Edit' },
  { id: 'compare', label: 'Compare' },
];

export function renderPresetOptionsHtml(exampleId: string): string {
  const groups = new Map<string, PatternExample[]>();
  for (const ex of EXAMPLES) {
    const list = groups.get(ex.category) ?? [];
    list.push(ex);
    groups.set(ex.category, list);
  }
  const customOption = exampleId === ''
    ? '<option value="" selected disabled>Custom edit</option>'
    : '';
  const grouped = [...groups.entries()].map(([cat, list]) => (
    `<optgroup label="${esc(CATEGORY_LABELS[cat] ?? cat)}">${list.map(ex => (
      `<option value="${ex.id}" ${ex.id === exampleId ? 'selected' : ''}>${esc(ex.label)}</option>`
    )).join('')}</optgroup>`
  )).join('');
  return customOption + grouped;
}

export function renderTourPanelHtml(exampleId: string, tourOpen: boolean): string {
  const currentExample = EXAMPLES.find(e => e.id === exampleId);
  const metaHtml = currentExample
    ? `
      <span class="provenance-tag ${currentExample.provenance.startsWith('Published') ? 'sourced' : ''}">${esc(currentExample.provenance)}</span>
      <span>${esc(currentExample.summary)}</span>
    `
    : '<span class="provenance-tag">Custom edit</span><span>Edited directly in the workspace.</span>';
  const judgeStepsHtml = JUDGE_STEPS.map(step => (
    `<button type="button" class="judge-step ${step.id === exampleId ? 'active' : ''}" data-action="jump-example" data-example-id="${step.id}">${esc(step.label)}</button>`
  )).join('');

  return `
    <section id="judge-tour-panel" class="judge-drawer" aria-label="Opt-in judge tour" ${tourOpen ? '' : 'hidden'}>
      <div class="preset-meta">${metaHtml}</div>
      <nav class="judge-bar" aria-label="60-second judge tour">
        <span class="judge-bar-label">60s judge tour</span>
        ${judgeStepsHtml}
        <button type="button" class="judge-step judge-step-challenge" data-action="open-challenge">30s marker-loss challenge</button>
      </nav>
    </section>
  `;
}

export function renderToolbarHtml(
  exampleId: string,
  tourOpen: boolean,
  canUndo: boolean,
  canRedo: boolean,
): string {
  return `
    <header class="toolbar">
      <div class="toolbar-brand">
        <h1>Pattern Witness</h1>
        <span class="toolbar-tag">Flat sc placement checker</span>
      </div>
      <div class="toolbar-example">
        <label for="example-select" class="toolbar-label">Example</label>
        <select id="example-select" data-field="example">${renderPresetOptionsHtml(exampleId)}</select>
      </div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-small" data-action="toggle-tour" aria-expanded="${tourOpen}" aria-controls="judge-tour-panel">Judge tour</button>
        <button type="button" class="btn btn-small" data-action="undo" ${canUndo ? '' : 'disabled'} title="Undo last change">Undo</button>
        <button type="button" class="btn btn-small" data-action="redo" ${canRedo ? '' : 'disabled'} title="Redo change">Redo</button>
        <button type="button" class="btn btn-small" data-action="open-rule-lab">Rule Lab</button>
        <button type="button" class="btn btn-small" data-action="open-json">Import / export JSON</button>
        <button type="button" class="btn btn-small" data-action="open-print">Print sampler card</button>
        <button type="button" class="btn btn-small" data-action="new-swatch">New swatch</button>
        <button type="button" class="btn btn-small" data-action="reset-example">Reset example</button>
      </div>
    </header>
  `;
}

export function renderMobileViewBarHtml(active: MobileView): string {
  return `
    <div class="mobile-view-bar" role="group" aria-label="Workspace view">
      ${MOBILE_VIEWS.map(v => (
        `<button type="button" class="mobile-view-btn ${v.id === active ? 'active' : ''}" aria-pressed="${v.id === active}" data-action="mobile-view" data-view="${v.id}">${v.label}</button>`
      )).join('')}
    </div>
  `;
}

export function renderInspectorTabsHtml(active: InspectorTab): string {
  return `
    <div class="inspector-tabs" role="tablist" aria-label="Inspector panels">
      ${INSPECTOR_TABS.map(tab => {
        const selected = tab.id === active;
        return `<button
          type="button"
          role="tab"
          id="inspector-tab-${tab.id}"
          class="inspector-tab ${selected ? 'active' : ''}"
          aria-selected="${selected}"
          aria-controls="tab-panel-${tab.id}"
          tabindex="${selected ? '0' : '-1'}"
          data-action="switch-tab"
          data-tab="${tab.id}"
        >${tab.label}</button>`;
      }).join('')}
    </div>
  `;
}
