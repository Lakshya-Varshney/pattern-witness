import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { EXAMPLES, clonePattern } from '../src/core/examples';
import { suggestRepair } from '../src/core/repair';
import { renderDiagramHtml } from '../src/ui/diagram';
import { renderPrintCardsHtml } from '../src/ui/print';
import { renderRepairHtml, renderVerdictsHtml } from '../src/ui/results';

describe('end-to-end judge workflow and rendered outputs', () => {
  it('starts on 8-stitch 2 & 7 example and flips verdict when switching mirror to exact-edge', () => {
    const start = clonePattern(EXAMPLES[0].pattern);
    expect(EXAMPLES[0].id).toBe('judge-switch-2-7');
    expect(start.width).toBe('8');
    expect(start.marker).toBe('4');

    const mirrorReport = checkPattern(start);
    expect(mirrorReport.rows[0].trace.outputWidth).toBe(10);
    expect(mirrorReport.rows[0].checks.count.verdict).toBe('pass');
    expect(mirrorReport.rows[0].checks.mirror.verdict).toBe('pass');
    expect(mirrorReport.rows[0].checks.edge.verdict).toBe('unchecked');

    const edgePattern = clonePattern(start);
    edgePattern.rows[0].mirror = false;
    edgePattern.rows[0].edge = true;

    const edgeReport = checkPattern(edgePattern);
    expect(edgeReport.rows[0].trace.outputWidth).toBe(10);
    expect(edgeReport.rows[0].checks.count.verdict).toBe('pass');
    expect(edgeReport.rows[0].checks.mirror.verdict).toBe('unchecked');
    expect(edgeReport.rows[0].checks.edge.verdict).toBe('fail');

    const repair = suggestRepair(edgePattern, 0, 'left');
    expect(repair.status).toBe('none');
    expect(repair.canApply).toBe(false);
  });

  it('highlights the same stitch across findings, physical diagram, and written instructions', () => {
    const rtl = EXAMPLES.find(e => e.id === 'eight-stitch-rtl')!;
    const report = checkPattern(rtl.pattern);
    const repair = suggestRepair(rtl.pattern, 0, 'left');

    const selection = { row: 1, positions: [7], instruction: 2, findingIndex: 0, source: 'finding' as const };
    const verdictHtml = renderVerdictsHtml(rtl.pattern, report, selection);
    const diagramHtml = renderDiagramHtml(rtl.pattern, report.rows, selection, repair);

    expect(verdictHtml).toContain('finding-btn selected');
    expect(diagramHtml).toContain('fabric-cell stitch-inc highlighted');
    expect(diagramHtml).toContain('token-chip highlighted');
    expect(diagramHtml).toContain('data-positions="7"');
    expect(diagramHtml).toContain('R → L');
    expect(diagramHtml).toContain('data-gap="gap 4"');
  });

  it('renders printable sampler cards for safe repair and blocked downstream marker loss', () => {
    const safeEx = EXAMPLES.find(e => e.id === 'eight-stitch-safe-repair')!;
    const safeReport = checkPattern(safeEx.pattern);
    const safeRepair = suggestRepair(safeEx.pattern, 0, 'left');
    const safeCard = renderPrintCardsHtml(safeEx.pattern, safeReport, safeRepair);

    expect(safeCard).toContain('Original sampler');
    expect(safeCard).toContain('Corrected sampler (verified safe in replay)');
    expect(safeCard).toContain('Turning chains are uncounted');
    expect(safeCard).toContain('Marker: after stitch 4');
    expect(safeCard).toContain('marker after stitch 5');
    expect(safeCard).toContain('left to right');
    expect(safeCard).toContain('2sc inc 2sc inc 2sc');
    expect(safeCard).toContain('sc 2, inc 1, sc 2, inc 1, sc 2');

    const lossEx = EXAMPLES.find(e => e.id === 'downstream-marker-loss')!;
    const lossReport = checkPattern(lossEx.pattern);
    const lossRepair = suggestRepair(lossEx.pattern, 0, 'left');
    const lossCard = renderPrintCardsHtml(lossEx.pattern, lossReport, lossRepair);
    const repairHtml = renderRepairHtml(lossReport, 0, 'left', lossRepair);

    expect(lossCard).toContain('BLOCKED — do not apply');
    expect(lossCard).toContain('marker consumed by decrease');
    expect(repairHtml).toContain('Apply blocked');
    expect(repairHtml).toContain('disabled');
    expect(repairHtml).toContain('Row 2 mirror shaping');
    expect(repairHtml).toContain('Row 3 mirror shaping');
    expect(repairHtml).toContain('8</code> → <code>7');
  });

  it('validates all curated examples match their category expectations', () => {
    for (const ex of EXAMPLES) {
      const report = checkPattern(ex.pattern);
      if (ex.category === 'invalid') {
        expect(report.stopped, `Expected invalid example ${ex.id} to stop`).toBeDefined();
      } else {
        expect(report.stopped, `Unexpected stop on example ${ex.id}`).toBeUndefined();
      }
    }
  });

  it('escapes HTML characters inside malformed tokens', () => {
    const bad = clonePattern(EXAMPLES[0].pattern);
    bad.rows[0].text = '<script>alert(1)</script>';
    const report = checkPattern(bad);
    const html = renderVerdictsHtml(bad, report, null);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
