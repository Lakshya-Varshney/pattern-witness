import { describe, expect, it } from 'vitest';
import { summarizeRowBalances } from '../src/core/balance';
import { checkPattern } from '../src/core/check';
import { EXAMPLES, clonePattern } from '../src/core/examples';
import { renderBalanceAuditHtml } from '../src/ui/balance';

describe('shaping count and marker balance audit', () => {
  it('summarizes counts, deltas, operation breakdowns, and L|R marker sides without failing unequal widths', () => {
    const edited = clonePattern(EXAMPLES.find(ex => ex.id === 'baseline-manual-edit')!.pattern);
    edited.rows[0].text = 'sc inc 5sc inc';
    const report = checkPattern(edited);
    const balances = summarizeRowBalances(report.rows);

    expect(balances).toMatchObject([
      {
        row: 1,
        direction: 'ltr',
        inputWidth: 8,
        outputWidth: 10,
        delta: 2,
        counts: { sc: 6, inc: 2, inc3: 0, dec: 0 },
        leftIn: 6,
        rightIn: 2,
        leftOut: 7,
        rightOut: 3,
        markerLost: false,
      },
      {
        row: 2,
        direction: 'rtl',
        inputWidth: 10,
        outputWidth: 8,
        delta: -2,
        counts: { sc: 6, inc: 0, inc3: 0, dec: 2 },
        leftIn: 7,
        rightIn: 3,
        leftOut: null,
        rightOut: null,
        markerLost: true,
      },
      {
        row: 3,
        direction: 'ltr',
        inputWidth: 8,
        outputWidth: 10,
        delta: 2,
        counts: { sc: 6, inc: 2, inc3: 0, dec: 0 },
        primaryGapIn: null,
        leftIn: null,
        rightIn: null,
      },
    ]);

    const html = renderBalanceAuditHtml(report.rows);
    expect(html).toContain('Shaping &amp; count audit (3 rows · net +2 sts)');
    expect(html).toContain('in 6 | 2 → out 7 | 3 (diff 4)');
    expect(html).toContain('in 7 | 3 → marker lost');
    expect(html).toContain('no primary marker');
    expect(html).toContain('Unequal left/right counts do not fail mirror shaping.');
    expect(html).toContain('Progression:');
    expect(html).toContain('8 → 10 → 8 → 10');
  });

  it('reports even L|R counts for centered symmetric rows and handles inc3', () => {
    const centered = EXAMPLES.find(ex => ex.id === 'judge-switch-2-7')!;
    const cBal = summarizeRowBalances(checkPattern(centered.pattern).rows)[0];
    expect(cBal).toMatchObject({ leftIn: 4, rightIn: 4, leftOut: 5, rightOut: 5, delta: 2 });
    expect(renderBalanceAuditHtml(checkPattern(centered.pattern).rows)).toContain('out 5 | 5 (even)');

    const inc3 = EXAMPLES.find(ex => ex.id === 'modern-grace-inc3')!;
    const iBal = summarizeRowBalances(checkPattern(inc3.pattern).rows)[0];
    expect(iBal.counts.inc3).toBeGreaterThanOrEqual(1);
    expect(iBal.delta).toBe(iBal.outputWidth - iBal.inputWidth);
  });
});
