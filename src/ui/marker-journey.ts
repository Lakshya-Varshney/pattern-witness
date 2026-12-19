import type { MarkerPlacementJourney } from '../core/marker-journey';
import type { CheckedRow } from '../core/model';
import { formatToken } from '../core/parse';
import type { ReplacementPreview, ReplacementPreviewTarget } from '../core/replacement-preview';
import { dirLabel, esc } from './escape';
import { renderReplacementPreviewHtml } from './replacement-preview';

export function renderMarkerJourneyHtml(
  journeys: MarkerPlacementJourney[],
  selectedId: string | null,
  rows: CheckedRow[] = [],
  replacementTarget: ReplacementPreviewTarget | null = null,
  replacementPreview: ReplacementPreview | null = null,
): string {
  if (!journeys.length) return '';
  const selected = journeys.find(j => j.id === selectedId) ?? journeys[0];
  const options = journeys.map(j => (
    `<option value="${j.id}" ${j.id === selected.id ? 'selected' : ''}>${esc(j.label)}</option>`
  )).join('');

  const stepsHtml = selected.steps.map(step => {
    const gapText = step.status === 'consumed'
      ? `in gap ${step.inputGap} → consumed`
      : `in gap ${step.inputGap} → out gap ${step.outputGap ?? 'none'}`;
    const tag = step.status === 'consumed' ? 'CONSUMED' : 'SURVIVED';
    let linkHtml = '';
    if (step.lostBy) {
      const op = step.lostBy;
      const positions = [...op.inputs].sort((a, b) => a - b);
      const posLabel = positions.join('–');
      const repeat = op.repeatCount > 1 ? `, #${op.repeatIndex} of ${op.repeatCount}` : '';
      linkHtml = `
        <button
          type="button"
          class="lineage-step-btn"
          data-action="select-cell"
          data-row="${step.row}"
          data-instruction="${op.instruction}"
          data-positions="${positions.join(',')}"
        >
          <span class="lineage-step-main">
            <strong>Consumed by ${esc(op.stitch)}</strong>
            <code>${esc(formatToken(op.source.token))}</code>
            <span class="lineage-meta">instr #${op.instruction}${esc(repeat)}</span>
          </span>
          <span class="lineage-coords">physical ${posLabel}</span>
        </button>
      `;
    }
    return `
      <li class="journey-step" data-journey-row="${step.row}" data-journey-status="${step.status}">
        <div class="journey-step-head">
          <strong>Row ${step.row}</strong>
          <span class="dir-pill">${dirLabel(step.direction)}</span>
          <span class="lineage-coords">${gapText}</span>
          <span class="lineage-tag">${tag}</span>
        </div>
        ${linkHtml}
      </li>
    `;
  }).join('');

  return `
    <div class="lineage-panel journey-panel" data-marker-journey aria-label="Marker journey">
      <div class="lineage-head">
        <strong>Marker journey</strong>
        <span class="panel-note" style="margin:0">${journeys.length} tracked ${journeys.length === 1 ? 'placement' : 'placements'} across turns</span>
      </div>
      <div class="lineage-controls">
        <label for="marker-journey-select">Placement</label>
        <select id="marker-journey-select" data-field="marker-journey">${options}</select>
      </div>
      <ul class="journey-list">${stepsHtml}</ul>
      <p class="panel-note" style="margin:6px 0 0" data-journey-end>${esc(selected.endNote)}</p>
      ${renderReplacementPreviewHtml(rows, selected, replacementTarget, replacementPreview)}
    </div>
  `;
}
