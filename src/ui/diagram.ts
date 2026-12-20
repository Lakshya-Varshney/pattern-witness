import type { StitchLineage } from '../core/lineage';
import type { MarkerPlacementJourney } from '../core/marker-journey';
import type { CheckedRow, PatternInput, Stitch } from '../core/model';
import type { RepairResult } from '../core/repair';
import type { ReplacementPreview, ReplacementPreviewTarget } from '../core/replacement-preview';
import { dirLabel, esc } from './escape';
import { renderLineageHtml, type LineageTarget } from './lineage';
import { renderMarkerJourneyHtml } from './marker-journey';

export interface Selection {
  row: number;
  positions: number[];
  instruction?: number;
  findingIndex?: number;
  source?: 'finding' | 'diagram' | 'token' | 'expected-missing';
}

export interface FabricRowRenderOptions {
  prominent?: boolean;
  missingPositions?: number[];
}

const SYMBOLS: Record<Stitch, string> = {
  sc: '×',
  inc: '∨',
  inc3: '∨3',
  dec: '∧',
};

function groupWrittenTokens(row: CheckedRow): {
  token: string;
  start: number;
  end: number;
  instructions: number[];
  positions: number[];
  stitch: Stitch;
}[] {
  const groups: {
    token: string;
    start: number;
    end: number;
    instructions: number[];
    positions: number[];
    stitch: Stitch;
  }[] = [];

  for (const op of row.trace.operations) {
    const last = groups[groups.length - 1];
    if (last && last.start === op.source.start && last.end === op.source.end) {
      last.instructions.push(op.instruction);
      last.positions.push(...op.inputs);
    } else {
      groups.push({
        token: op.source.token,
        start: op.source.start,
        end: op.source.end,
        instructions: [op.instruction],
        positions: [...op.inputs],
        stitch: op.stitch,
      });
    }
  }
  return groups;
}

export function renderFabricRowHtml(
  pattern: PatternInput,
  row: CheckedRow,
  selection: Selection | null,
  repair: RepairResult | null,
  lineageOps: Set<string>,
  options: FabricRowRenderOptions = {},
): string {
  const swapRow = repair?.candidate?.row;
  const swapFrom = repair?.candidate?.move.fromPosition;
  const swapTo = repair?.candidate?.move.toPosition;
  const input = pattern.rows[row.number - 1];
  const gapSet = new Set(row.trace.inputGaps);
  const opsPhysical = [...row.trace.operations].sort(
    (a, b) => Math.min(...a.inputs) - Math.min(...b.inputs),
  );
  const errorPositions = new Set<number>();
  for (const f of row.findings) {
    if (f.kind === 'fail' && f.positions) {
      for (const p of f.positions) errorPositions.add(p);
    }
  }

  const isMissingSelection = selection?.row === row.number && selection.source === 'expected-missing';
  const selectedPositions = new Set(selection && selection.row === row.number && !isMissingSelection ? selection.positions : []);
  const missingSet = new Set([
    ...(options.missingPositions ?? []),
    ...(isMissingSelection ? selection.positions : []),
  ]);

  let cells = '';
  for (const op of opsPhysical) {
    const sortedInputs = [...op.inputs].sort((a, b) => a - b);
    const minPos = sortedInputs[0];
    const maxPos = sortedInputs[sortedInputs.length - 1];
    const isSelected = !isMissingSelection && (
      sortedInputs.some(p => selectedPositions.has(p))
      || (selection?.row === row.number && selection.instruction === op.instruction)
    );
    const isError = !isSelected && sortedInputs.some(p => errorPositions.has(p));
    const isSwapFrom = swapRow === row.number && minPos === swapFrom;
    const isSwapTo = swapRow === row.number && minPos === swapTo;
    const isLineageHit = lineageOps.has(`${row.number}:${op.instruction}`);
    const isMissing = sortedInputs.some(p => missingSet.has(p));

    const classes = [
      'fabric-cell',
      options.prominent ? 'fabric-cell-lg' : '',
      `stitch-${op.stitch}`,
      sortedInputs.length === 2 ? 'span-2' : '',
      isSelected ? 'highlighted' : '',
      isError ? 'error-highlight' : '',
      isMissing ? 'missing-highlight' : '',
      isLineageHit ? 'lineage-hit' : '',
      isSwapFrom ? 'swap-from' : '',
      isSwapTo ? 'swap-to' : '',
    ].filter(Boolean).join(' ');

    const posLabel = sortedInputs.length === 2 ? `${minPos}–${maxPos}` : `${minPos}`;
    const outputsLabel = op.outputs.length === 3 ? '→3' : op.outputs.length === 2 ? '→2' : '';
    const flag = isMissing
      ? '<span class="cell-flag cell-flag-miss">MISS</span>'
      : isSelected
        ? '<span class="cell-flag cell-flag-sel">●</span>'
        : isError
          ? '<span class="cell-flag cell-flag-err">!</span>'
          : '';
    const missingNote = isMissing ? ' · Expected inc missing here' : '';

    cells += `
      <button
        type="button"
        class="${classes}"
        aria-pressed="${isSelected}"
        data-action="select-cell"
        data-row="${row.number}"
        data-instruction="${op.instruction}"
        data-positions="${sortedInputs.join(',')}"
        title="Physical ${posLabel}: ${op.stitch} (written instruction #${op.instruction} from token ${esc(op.source.token)})${missingNote}"
      >
        ${flag}
        <div class="fabric-pos">#${posLabel}</div>
        <div class="fabric-sym">${SYMBOLS[op.stitch]}</div>
        <div class="fabric-label">${op.stitch}${outputsLabel}</div>
      </button>
    `;

    // Render every surviving input marker divider after its stitch (decreases spanning a gap hide it).
    if (gapSet.has(maxPos)) {
      cells += `<div class="gap-divider" data-gap="gap ${maxPos}" aria-label="Marker after stitch ${maxPos}"></div>`;
    }
  }

  const tokenGroups = groupWrittenTokens(row);
  const tokensHtml = tokenGroups.map(g => {
    const isSelected = selection?.row === row.number && (
      (selection.instruction !== undefined && g.instructions.includes(selection.instruction))
      || g.positions.some(p => selectedPositions.has(p))
    );
    const isError = !isSelected && g.positions.some(p => errorPositions.has(p));
    const isLineageHit = g.instructions.some(inst => lineageOps.has(`${row.number}:${inst}`));
    const classes = [
      'token-chip',
      isSelected ? 'highlighted' : '',
      isError ? 'error-highlight' : '',
      isLineageHit ? 'lineage-hit' : '',
    ].filter(Boolean).join(' ');
    const uniquePos = [...new Set(g.positions)].sort((a, b) => a - b);

    return `
      <button
        type="button"
        class="${classes}"
        aria-pressed="${isSelected}"
        data-action="select-token"
        data-row="${row.number}"
        data-instruction="${g.instructions[0]}"
        data-positions="${uniquePos.join(',')}"
        title="Maps to physical stitch ${uniquePos.join(', ')}"
      >${esc(g.token)}</button>
    `;
  }).join('');

  const lostTags = row.trace.lostGaps.map(l => (
    `<span class="gap-lost-tag">▲ Marker ${l.gap} lost across ${[...l.operation.inputs].sort((a, b) => a - b).join('–')}</span>`
  )).join(' ');
  const outGapsText = row.trace.outputGaps.length === 0
    ? 'none'
    : `after ${row.trace.outputGaps.join(', ')}`;
  const gapInfo = row.trace.lostGaps.length
    ? `${lostTags}${row.trace.outputGaps.length ? ` · Output gap: <strong>${outGapsText}</strong>` : ''}`
    : `Output gap: <strong>${outGapsText}</strong>`;

  const replacementNote = input?.replacement.trim()
    ? ` · Replacement input marker: after ${esc(input.replacement.trim())}`
    : '';

  return `
    <div class="diagram-row ${options.prominent ? 'diagram-row-stage' : ''}" data-diagram-row="${row.number}">
      <div class="diagram-row-head">
        <div>
          <strong>Row ${row.number}</strong>
          <span class="dir-pill">${dirLabel(row.trace.direction)}</span>
          <span class="panel-note tabular">In: ${row.trace.inputWidth} → Out: <strong>${row.trace.outputWidth}</strong>${replacementNote}</span>
        </div>
        <div class="tabular">${gapInfo}</div>
      </div>
      <div class="diagram-scroll">
        <div class="fabric-strip ${options.prominent ? 'fabric-strip-lg' : ''}" role="group" aria-label="Row ${row.number} physical fabric order">
          ${cells}
        </div>
      </div>
      <div class="written-tokens">
        <span class="written-tokens-label">Written (${dirLabel(row.trace.direction)}):</span>
        ${tokensHtml}
      </div>
    </div>
  `;
}

export function renderDiagramHtml(
  pattern: PatternInput,
  rows: CheckedRow[],
  selection: Selection | null,
  repair: RepairResult | null,
  lineageTarget: LineageTarget | null = null,
  lineage: StitchLineage | null = null,
  lineageNotice = '',
  journeys: MarkerPlacementJourney[] = [],
  selectedMarkerId: string | null = null,
  replacementTarget: ReplacementPreviewTarget | null = null,
  replacementPreview: ReplacementPreview | null = null,
): string {
  if (!rows.length) {
    return `
      <div class="panel">
        <div class="panel-header"><h2 class="panel-title">Physical fabric diagram</h2></div>
        <p class="panel-note">No rows could be traced yet. Fix the input error above to inspect physical stitch positions.</p>
      </div>
    `;
  }

  const lineageOps = new Set<string>();
  if (lineage) {
    for (const row of lineage.rows) {
      for (const step of row.steps) lineageOps.add(`${row.row}:${step.operation.instruction}`);
    }
  }

  const rowsHtml = rows.map(row => renderFabricRowHtml(pattern, row, selection, repair, lineageOps)).join('');

  return `
    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Physical fabric diagram</h2>
        <span class="panel-note" style="margin:0">Fixed left-to-right stitch positions</span>
      </div>
      <div class="chart-key" aria-label="Chart symbol key">
        <span><span class="key-sym">×</span> sc (1→1)</span>
        <span><span class="key-sym">∨</span> inc (1→2)</span>
        <span><span class="key-sym">∨3</span> inc3 (1→3)</span>
        <span><span class="key-sym">∧</span> dec (2→1)</span>
        <span><span class="key-marker"></span> marker gap</span>
      </div>
      ${renderMarkerJourneyHtml(journeys, selectedMarkerId, rows, replacementTarget, replacementPreview)}
      ${renderLineageHtml(rows, lineageTarget, lineage, lineageNotice)}
      ${rowsHtml}
    </div>
  `;
}
