import { describe, expect, it } from 'vitest';
import { buildLabPair, evaluateRuleLab } from '../src/core/rule-lab';
import { createInitialRuleLabState, renderRuleLabHtml } from '../src/ui/rule-lab';
import { createInitialState, loadLabPairState, pinBaselineState, setRowField } from '../src/ui/state';

function independentTwoIncCounts(width: number, gap: number): {
  pairs: number;
  mirrorPass: number;
  edgePass: number;
  both: number;
} {
  let pairs = 0;
  let mirrorPass = 0;
  let edgePass = 0;
  let both = 0;
  for (let a = 1; a < width; a++) {
    for (let b = a + 1; b <= width; b++) {
      pairs++;
      // Stitch i mirrors to 2*gap+1-i across gap; two distinct inc pass mirror iff a+b === 2*gap+1.
      const mirror = a + b === 2 * gap + 1;
      const edge = a === 1 && b === width;
      if (mirror) mirrorPass++;
      if (edge) edgePass++;
      if (mirror && edge) both++;
    }
  }
  return { pairs, mirrorPass, edgePass, both };
}

describe('Rule Lab classification', () => {
  it('matches independent expectations for width 8 gap 4 and width 7 gap 3', () => {
    const w8 = evaluateRuleLab(8, 4, 'ltr');
    const exp8 = independentTwoIncCounts(8, 4);
    expect(w8.totals).toMatchObject({
      pairs: exp8.pairs,
      mirrorPass: exp8.mirrorPass,
      edgePass: exp8.edgePass,
      both: exp8.both,
    });
    expect(w8.totals.pairs).toBe(28);
    expect(w8.totals.mirrorPass).toBe(4);
    expect(w8.totals.edgePass).toBe(1);
    expect(w8.totals.both).toBe(1);
    expect(w8.pairs.every(p => p.outputWidth === 10)).toBe(true);
    expect(w8.pairs.find(p => p.a === 2 && p.b === 7)?.classification).toBe('mirror-only');
    expect(w8.pairs.find(p => p.a === 1 && p.b === 8)?.classification).toBe('both');

    const w7 = evaluateRuleLab(7, 3, 'ltr');
    const exp7 = independentTwoIncCounts(7, 3);
    expect(w7.totals).toMatchObject({
      pairs: exp7.pairs,
      mirrorPass: exp7.mirrorPass,
      edgePass: exp7.edgePass,
      both: exp7.both,
    });
    expect(w7.totals.pairs).toBe(21);
    expect(w7.totals.mirrorPass).toBe(3);
    expect(w7.totals.edgePass).toBe(1);
    expect(w7.totals.both).toBe(0);

    const w7Html = renderRuleLabHtml({ ...createInitialRuleLabState(), width: 7, gap: 3, selectedA: 1, selectedB: 7 });
    expect(w7Html).toContain('Conflict in this setup:');
    expect(w7Html).toContain('Stitch 1 reflects to 6');
  });

  it('agrees with independent counts across widths 2–12 and all interior gaps', () => {
    for (let width = 2; width <= 12; width++) {
      for (let gap = 1; gap < width; gap++) {
        const grid = evaluateRuleLab(width, gap, 'ltr');
        expect(grid.totals).toMatchObject(independentTwoIncCounts(width, gap));
      }
    }
  });

  it('keeps physical positions 2 and 6 fixed while reversing written order', () => {
    const ltr = buildLabPair(8, 4, 'ltr', 2, 6);
    const rtl = buildLabPair(8, 4, 'rtl', 2, 6);
    expect(ltr.text).toBe('sc inc 3sc inc 2sc');
    expect(rtl.text).toBe('2sc inc 3sc inc sc');
    expect([ltr.a, ltr.b]).toEqual([2, 6]);
    expect([rtl.a, rtl.b]).toEqual([2, 6]);
    expect(ltr.report.rows[0].trace.operations.filter(op => op.stitch === 'inc').map(op => op.inputs[0]).sort()).toEqual([2, 6]);
    expect(rtl.report.rows[0].trace.operations.filter(op => op.stitch === 'inc').map(op => op.inputs[0]).sort()).toEqual([2, 6]);
  });

  it('keeps lab exploration separate from editor draft and makes loading undoable', () => {
    const pinned = pinBaselineState(createInitialState('baseline-manual-edit'));
    const edited = setRowField(pinned, 0, 'text', 'sc inc 5sc inc');
    const html = renderRuleLabHtml(createInitialRuleLabState());
    expect(html).toContain('MIR');
    expect(html).toContain('BOTH');
    expect(html).toContain('Predict the verdict');
    expect(edited.pattern.rows[0].text).toBe('sc inc 5sc inc');
    expect(edited.baseline).not.toBeNull();

    const loaded = loadLabPairState(edited, buildLabPair(8, 4, 'ltr', 2, 6).pattern);
    expect(loaded.pattern.rows[0].text).toBe('sc inc 3sc inc 2sc');
    expect(loaded.past[loaded.past.length - 1].pattern.rows[0].text).toBe('sc inc 5sc inc');
    expect(loaded.baseline).toBeNull();
  });
});
