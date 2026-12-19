import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { emptyRow, type Direction, type PatternInput } from '../src/core/model';
import { suggestRepair } from '../src/core/repair';
import { enumerateLegalRows, simulateRow } from './reference';

describe('exhaustive small-row equivalence against independent simulator', () => {
  it('matches token-strip simulator for every legal row on widths 1–6 across directions and all gaps', () => {
    let totalChecks = 0;

    for (let width = 1; width <= 6; width++) {
      const sequences = enumerateLegalRows(width);
      for (const direction of ['ltr', 'rtl'] as Direction[]) {
        // Test every interior gap, plus no marker (null) for edge-only checking.
        const gaps: (number | null)[] = [null];
        for (let g = 1; g < width; g++) gaps.push(g);

        for (const gap of gaps) {
          for (const ops of sequences) {
            const text = ops.join(' ');
            const expected = simulateRow(ops, direction, width, gap, true, true);
            const report = checkPattern({
              width: String(width),
              marker: gap === null ? '' : String(gap),
              direction,
              confirmTurning: true,
              rows: [{ ...emptyRow(), text, mirror: true, edge: true, setup: 'uncounted' }],
            });

            expect(report.stopped, `Unexpected stop on w=${width} g=${gap} d=${direction} "${text}"`).toBeUndefined();
            const row = report.rows[0];
            expect(row.trace.outputWidth).toBe(expected.outputWidth);
            expect(row.trace.outputGap).toBe(expected.outputGap);
            expect(Boolean(row.trace.lostBy)).toBe(expected.lostMarker);
            expect(row.checks.mirror.verdict).toBe(expected.mirror);
            expect(row.checks.edge.verdict).toBe(expected.edge);

            const actualOps = row.trace.operations.map(op => ({ stitch: op.stitch, inputs: op.inputs }));
            expect(actualOps).toEqual(expected.opInputs);
            totalChecks++;
          }
        }
      }
    }

    // Sanity check that we actually checked a large exhaustive space.
    expect(totalChecks).toBeGreaterThan(2500);
  });

  it('preserves all promised invariants whenever repair reports safe to apply', () => {
    let safeCount = 0;
    const widths = [4, 5, 6];

    for (const width of widths) {
      const sequences = enumerateLegalRows(width).filter(ops => ops.includes('inc') && ops.includes('sc') && !ops.includes('dec'));
      for (const direction of ['ltr', 'rtl'] as Direction[]) {
        for (let gap = 1; gap < width; gap++) {
          for (const ops of sequences) {
            const p: PatternInput = {
              width: String(width),
              marker: String(gap),
              direction,
              confirmTurning: true,
              rows: [{ ...emptyRow(), text: ops.join(' '), expected: String(ops.reduce((n, s) => n + (s === 'inc' ? 2 : 1), 0)), mirror: true, edge: false, setup: 'uncounted' }],
            };

            const before = checkPattern(p);
            if (before.rows[0].checks.mirror.verdict === 'pass') continue;

            for (const preserve of ['left', 'right'] as const) {
              const res = suggestRepair(p, 0, preserve);
              if (!res.canApply) continue;
              safeCount++;

              const c = res.candidate!;
              const after = checkPattern(c.proposedPattern);
              expect(after.stopped).toBeUndefined();
              expect(after.rows[0].trace.outputWidth).toBe(before.rows[0].trace.outputWidth);
              expect(after.rows[0].checks.mirror.verdict).toBe('pass');
              expect(after.rows[0].checks.count.verdict).toBe('pass');

              // Verify preserved side is completely unchanged.
              const beforePreserved = before.rows[0].trace.operations
                .filter(op => (preserve === 'left' ? op.inputs[0] <= gap : op.inputs[0] > gap))
                .map(op => `${op.inputs[0]}:${op.stitch}`)
                .sort();
              const afterPreserved = after.rows[0].trace.operations
                .filter(op => (preserve === 'left' ? op.inputs[0] <= gap : op.inputs[0] > gap))
                .map(op => `${op.inputs[0]}:${op.stitch}`)
                .sort();
              expect(afterPreserved).toEqual(beforePreserved);
            }
          }
        }
      }
    }

    expect(safeCount).toBeGreaterThan(20);
  });
});
