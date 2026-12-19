import type { StitchLineage } from '../core/lineage';
import type { CheckedRow } from '../core/model';
import { formatToken } from '../core/parse';
import { dirLabel, esc } from './escape';

export interface LineageTarget {
  row: number;
  output: number;
}

function formatSpan(values: number[]): string {
  if (values.length <= 1) return values.join('');
  if (values.length === 2 && values[1] === values[0] + 1) return `${values[0]}–${values[1]}`;
  return values.join(', ');
}

export function renderLineageHtml(
  rows: CheckedRow[],
  target: LineageTarget | null,
  lineage: StitchLineage | null,
  notice = '',
): string {
  const selectedRow = target ? Math.min(Math.max(1, target.row), rows.length) : rows.length;
  const maxOutput = rows[selectedRow - 1]?.trace.outputWidth ?? 1;
  const rowOptions = rows.map(row => (
    `<option value="${row.number}" data-output-width="${row.trace.outputWidth}"
      ${row.number === selectedRow ? 'selected' : ''}>Row ${row.number} (${row.trace.outputWidth} out)</option>`
  )).join('');

  const statusHtml = notice
    ? `<p id="lineage-notice" class="lineage-notice" role="status">${esc(notice)}</p>`
    : '';

  let bodyHtml = '';
  if (lineage) {
    const fLabel = lineage.foundationPositions.length === 1 ? 'foundation stitch' : 'foundation stitches';
    const rowsHtml = lineage.rows.map(row => {
      const stepsHtml = row.steps.map(step => {
        const op = step.operation;
        const repeat = op.repeatCount > 1 ? `, #${op.repeatIndex} of ${op.repeatCount}` : '';
        const tokenLabel = formatToken(op.source.token);
        const roleTag = step.relation === 'split'
          ? '<span class="lineage-tag">2 sources</span>'
          : step.relation === 'shared'
            ? `<span class="lineage-tag">shared source (${step.tracedOutputs.length} paths)</span>`
            : op.outputs.length > 1
              ? `<span class="lineage-tag">1 of ${op.outputs.length} outputs</span>`
              : '';
        const pathNote = step.consumers.length
          ? `<div class="lineage-paths">${step.consumers.map(c => (
              `<span>Path to row ${c.row} input #${c.input} (${esc(formatToken(c.token))} #${c.instruction})</span>`
            )).join('')}</div>`
          : '';
        const outDetail = step.tracedOutputs.length < step.outputs.length
          ? `out #${formatSpan(step.outputs)} (traced #${formatSpan(step.tracedOutputs)})`
          : `out #${formatSpan(step.outputs)}`;
        return `
          <li>
            <button
              type="button"
              class="lineage-step-btn"
              data-action="select-cell"
              data-row="${row.row}"
              data-instruction="${op.instruction}"
              data-positions="${step.inputs.join(',')}"
            >
              <span class="lineage-step-main">
                <strong>${esc(op.stitch)}</strong>
                ${tokenLabel !== op.stitch ? `<code>${esc(tokenLabel)}</code>` : ''}
                <span class="lineage-meta">instr #${op.instruction}${esc(repeat)}</span>
                ${roleTag}
              </span>
              <span class="lineage-coords">in #${formatSpan(step.inputs)} → ${outDetail}</span>
            </button>
            ${pathNote}
          </li>
        `;
      }).join('');

      return `
        <div class="lineage-row" data-lineage-row="${row.row}">
          <div class="lineage-row-head">
            <strong>Row ${row.row}</strong>
            <span class="dir-pill">${dirLabel(row.direction)}</span>
          </div>
          <ul class="lineage-step-list">${stepsHtml}</ul>
        </div>
      `;
    }).join('');

    bodyHtml = `
      <div class="lineage-result" data-lineage-result>
        <p class="lineage-summary" role="status">
          Row ${lineage.startRow} output stitch #${lineage.outputPosition} traces back to
          <strong>${fLabel} ${lineage.foundationPositions.join(', ')}</strong>.
        </p>
        ${rowsHtml}
        <div class="lineage-foundation" data-lineage-foundation="${lineage.foundationPositions.join(',')}">
          <strong>Foundation:</strong> physical ${fLabel} <strong>#${lineage.foundationPositions.join(', #')}</strong>
        </div>
      </div>
    `;
  }

  return `
    <div class="lineage-panel" aria-label="Trace a stitch back">
      <div class="lineage-head">
        <strong>Trace a stitch back</strong>
        <span class="panel-note" style="margin:0">Pick an output stitch to trace its physical sources to the foundation.</span>
      </div>
      <div class="lineage-controls">
        <label for="lineage-row-select">Output row</label>
        <select id="lineage-row-select" data-field="lineage-row">${rowOptions}</select>
        <label for="lineage-output-input">Output stitch</label>
        <input
          id="lineage-output-input"
          type="number"
          min="1"
          max="${maxOutput}"
          step="1"
          inputmode="numeric"
          data-field="lineage-output"
          value="${target ? target.output : ''}"
          placeholder="1–${maxOutput}"
          ${notice ? 'aria-invalid="true" aria-describedby="lineage-notice"' : ''}
        />
        <button type="button" class="btn btn-small" data-action="trace-back">Trace back</button>
        ${target ? '<button type="button" class="btn btn-small" data-action="clear-trace">Clear trace</button>' : ''}
      </div>
      ${statusHtml}
      ${bodyHtml}
    </div>
  `;
}
