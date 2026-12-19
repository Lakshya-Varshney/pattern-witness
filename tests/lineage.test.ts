import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { traceStitchBack } from '../src/core/lineage';
import { emptyRow, type PatternInput } from '../src/core/model';
import { renderDiagramHtml } from '../src/ui/diagram';
import { clearLineageState, createInitialState, evaluateState, setRowField, traceStitchState } from '../src/ui/state';

function sharedAncestorPattern(): PatternInput {
  return {
    width: '4',
    marker: '',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { ...emptyRow(), text: 'inc 3sc', setup: 'uncounted' },
      { ...emptyRow(), text: '3sc dec', setup: 'uncounted' },
      { ...emptyRow(), text: '4sc', setup: 'uncounted' },
    ],
  };
}

function distinctAncestorsPattern(): PatternInput {
  return {
    width: '4',
    marker: '',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { ...emptyRow(), text: '4sc', setup: 'uncounted' },
      { ...emptyRow(), text: '2sc dec', setup: 'uncounted' },
      { ...emptyRow(), text: '3sc', setup: 'uncounted' },
    ],
  };
}

describe('trace a stitch back', () => {
  it('traces row 3 output 1 through a decrease and shared increase to foundation stitch 1', () => {
    const pattern = sharedAncestorPattern();
    const report = checkPattern(pattern);
    const lineage = traceStitchBack(report.rows, 3, 1);
    expect(lineage).not.toBeNull();
    if (!lineage) return;

    expect(lineage.foundationPositions).toEqual([1]);
    expect(lineage.rows.map(row => row.row)).toEqual([3, 2, 1]);

    // Row 3: single crochet output 1 from input 1.
    expect(lineage.rows[0].direction).toBe('ltr');
    expect(lineage.rows[0].steps).toHaveLength(1);
    expect(lineage.rows[0].steps[0]).toMatchObject({
      inputs: [1],
      outputs: [1],
      tracedOutputs: [1],
      relation: 'single',
      operation: { stitch: 'sc', instruction: 1, source: { token: '4sc' } },
    });

    // Row 2 (R -> L): decrease consumes physical inputs 1–2 and outputs 1.
    expect(lineage.rows[1].direction).toBe('rtl');
    expect(lineage.rows[1].steps).toHaveLength(1);
    expect(lineage.rows[1].steps[0]).toMatchObject({
      inputs: [1, 2],
      outputs: [1],
      tracedOutputs: [1],
      relation: 'split',
      operation: { stitch: 'dec', instruction: 4, source: { token: 'dec' } },
    });

    // Row 1 (L -> R): shared increase appears once with both outgoing paths visible.
    expect(lineage.rows[2].direction).toBe('ltr');
    expect(lineage.rows[2].steps).toHaveLength(1);
    expect(lineage.rows[2].steps[0]).toMatchObject({
      inputs: [1],
      outputs: [1, 2],
      tracedOutputs: [1, 2],
      relation: 'shared',
      operation: { stitch: 'inc', instruction: 1, source: { token: 'inc' } },
      consumers: [
        { row: 2, input: 1, instruction: 4, token: 'dec' },
        { row: 2, input: 2, instruction: 4, token: 'dec' },
      ],
    });

    const html = renderDiagramHtml(pattern, report.rows, null, null, { row: 3, output: 1 }, lineage);
    expect(html).toContain('traces back to');
    expect(html).toContain('foundation stitch 1');
    expect(html).toContain('2 sources');
    expect(html).toContain('shared source (2 paths)');
    expect(html).toContain('Path to row 2 input #1 (dec #4)');
    expect(html).toContain('Path to row 2 input #2 (dec #4)');
    expect(html).toContain('in #1–2 → out #1');
    expect(html).toContain('in #1 → out #1–2');
    expect(html).toContain('lineage-hit');
  });

  it('traces a decrease to two distinct foundation stitches when its inputs have separate sources', () => {
    const pattern = distinctAncestorsPattern();
    const report = checkPattern(pattern);
    const lineage = traceStitchBack(report.rows, 3, 1);
    expect(lineage).not.toBeNull();
    if (!lineage) return;

    expect(lineage.foundationPositions).toEqual([1, 2]);
    expect(lineage.rows[1].steps[0]).toMatchObject({
      relation: 'split',
      inputs: [1, 2],
      outputs: [1],
      operation: { stitch: 'dec', instruction: 3, source: { token: 'dec' } },
    });
    expect(lineage.rows[2].steps).toHaveLength(2);
    expect(lineage.rows[2].steps.map(step => [step.operation.instruction, step.inputs, step.outputs])).toEqual([
      [1, [1], [1]],
      [2, [2], [2]],
    ]);

    const html = renderDiagramHtml(pattern, report.rows, null, null, { row: 3, output: 1 }, lineage);
    expect(html).toContain('foundation stitches 1, 2');
    expect(html).toContain('2 sources');
  });

  it('rejects out-of-range outputs and clears selections invalidated by edits', () => {
    const base = { ...createInitialState(), pattern: sharedAncestorPattern() };
    const invalid = traceStitchState(base, 3, '9');
    expect(invalid.lineageTarget).toBeNull();
    expect(invalid.lineageNotice).toBe('Enter an output stitch from 1 to 4.');

    const zero = traceStitchState(base, 3, '0');
    expect(zero.lineageTarget).toBeNull();

    const selected = traceStitchState(base, 3, '1');
    expect(selected.lineageTarget).toEqual({ row: 3, output: 1 });
    expect(evaluateState(selected).lineage?.foundationPositions).toEqual([1]);

    // Breaking row 2 stops row 3, so the stale trace selection clears immediately.
    const broken = setRowField(selected, 1, 'text', '2sc');
    expect(broken.lineageTarget).toBeNull();
    expect(evaluateState(broken).lineage).toBeNull();

    const cleared = clearLineageState(selected);
    expect(cleared.lineageTarget).toBeNull();
  });
});
