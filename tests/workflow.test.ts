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

  it('prints a later decrease correction even when an earlier row has an unrelated failure', () => {
    const excerpt = clonePattern(EXAMPLES.find(e => e.id === 'dec-shift-repair')!.pattern);
    const narrowing = excerpt.rows[0];
    excerpt.direction = 'rtl';
    excerpt.rows = [
      { ...narrowing, text: `${excerpt.width}sc`, expected: '1', edgeDec: false },
      narrowing,
    ];
    const report = checkPattern(excerpt);
    const repair = suggestRepair(excerpt, 1, 'left');
    expect(report.rows[0].checks.count.verdict).toBe('fail');
    expect(repair.status).toBe('safe');
    const [original, corrected] = renderPrintCardsHtml(excerpt, report, repair).split('Corrected sampler');
    expect(original).toContain('Through row 2');
    expect(original).toContain(narrowing.text);
    expect(corrected).toContain('Move decrease from physical');
    expect(corrected).toContain('Row 2 (left to right)');
    expect(corrected).toContain(repair.candidate!.proposedText);
    expect(renderRepairHtml(report, 1, 'left', repair)).toContain('Row 2 exact-edge narrowing');
  });

  it('escapes HTML characters inside malformed tokens', () => {
    const bad = clonePattern(EXAMPLES[0].pattern);
    bad.rows[0].text = '<script>alert(1)</script>';
    const report = checkPattern(bad);
    const html = renderVerdictsHtml(bad, report, null);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('shows stopped errors, replacement markers, and missing-marker warnings on print cards', () => {
    const stoppedPattern = {
      width: '8',
      marker: '4',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: '2sc inc 2sc inc 2sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const },
        { text: '2sc dc 7sc', expected: '', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const },
      ],
    };
    const stoppedReport = checkPattern(stoppedPattern);
    const stoppedCard = renderPrintCardsHtml(stoppedPattern, stoppedReport, null);
    expect(stoppedCard).toContain('Tracing stopped at Row 2');
    expect(stoppedCard).toContain('dc');

    const replacePattern = {
      width: '8',
      marker: '',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: 'inc 6sc inc', expected: '10', replacement: '', mirror: false, edge: true, setup: 'uncounted' as const },
        { text: '2sc inc 4sc inc 2sc', expected: '12', replacement: '5', mirror: true, edge: false, setup: 'uncounted' as const },
      ],
    };
    const replaceCard = renderPrintCardsHtml(replacePattern, checkPattern(replacePattern), null);
    expect(replaceCard).toContain('Place replacement marker after stitch 5 before working.');

    const noMarker = {
      width: '6',
      marker: '',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [{ text: 'inc 4sc inc', expected: '8', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const }],
    };
    const noMarkerCard = renderPrintCardsHtml(noMarker, checkPattern(noMarker), null);
    expect(noMarkerCard).toContain('Mirror check unavailable');

    const lossEx = EXAMPLES.find(e => e.id === 'downstream-marker-loss')!;
    const lossReport = checkPattern(lossEx.pattern);
    const lossRepair = suggestRepair(lossEx.pattern, 0, 'left');
    const lossCard = renderPrintCardsHtml(lossEx.pattern, lossReport, lossRepair);
    expect(lossCard).toContain('Through row 2');
  });

  it('shows new downstream findings count and singular partial-move heading in repair view', () => {
    const worseFail = {
      width: '8',
      marker: '7',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: 'inc 4sc inc 2sc', expected: '', replacement: '', mirror: false, edge: true, setup: 'uncounted' as const },
        { text: 'inc inc 2sc inc 5sc', expected: '', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const },
      ],
    };
    const report = checkPattern(worseFail);
    const repair = suggestRepair(worseFail, 0, 'left');
    const html = renderRepairHtml(report, 0, 'left', repair);
    expect(html).toContain('New downstream findings introduced by replay');
    expect(html).toContain('Apply blocked');

    const singlePartial = {
      width: '8',
      marker: '4',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [{ text: 'sc inc 3sc inc 2sc', expected: '', replacement: '', mirror: true, edge: true, setup: 'uncounted' as const }],
    };
    const pReport = checkPattern(singlePartial);
    const pRepair = suggestRepair(singlePartial, 0, 'left');
    const pHtml = renderRepairHtml(pReport, 0, 'left', pRepair);
    expect(pHtml).toContain('Partial single-rule move (not applied):');
  });

  it('formats bidi and invisible characters as U+XXXX inside stopped banners and print cards', () => {
    const bidiPattern = {
      width: '4',
      marker: '2',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: '4sc', expected: '4', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const },
        { text: '\u202E4sc', expected: '', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const },
      ],
    };
    const report = checkPattern(bidiPattern);
    const verdictHtml = renderVerdictsHtml(bidiPattern, report, null);
    const printHtml = renderPrintCardsHtml(bidiPattern, report, null);

    expect(verdictHtml).not.toContain('\u202E');
    expect(verdictHtml).toContain('U+202E');
    expect(printHtml).not.toContain('\u202E');
    expect(printHtml).toContain('U+202E');
  });

  it('renders visual before/after replay strips highlighting shifted gaps and marker loss', () => {
    const lossEx = EXAMPLES.find(e => e.id === 'downstream-marker-loss')!;
    const report = checkPattern(lossEx.pattern);
    const repair = suggestRepair(lossEx.pattern, 0, 'left');
    const html = renderRepairHtml(report, 0, 'left', repair);

    expect(html).toContain('replay-visual-diff');
    expect(html).toContain('Marker consumed');
    expect(html).toContain('mini-lost');
    expect(html).toContain('mark-loss');
    expect(html).toContain('out gap: 8');
    expect(html).toContain('out gap: 7');

    const verdictHtml = renderVerdictsHtml(lossEx.pattern, report, null);
    expect(verdictHtml).toContain('Copy report');
    expect(verdictHtml).toContain('Switch to mirror');

    const switchEx = EXAMPLES.find(e => e.id === 'judge-switch-2-7')!;
    const switchHtml = renderVerdictsHtml(switchEx.pattern, checkPattern(switchEx.pattern), null);
    expect(switchHtml).toContain('Switch to exact-edge');

    expect(html).toContain('Audit log:');
    expect(html).toContain('candidate swap pairs scanned');

    // Cascading shift across 7 rows shows the truncation notice instead of silently dropping rows.
    const cascade = {
      width: '8',
      marker: '7',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: 'inc 4sc inc 2sc', expected: '', replacement: '', mirror: false, edge: true, setup: 'uncounted' as const },
        ...Array.from({ length: 6 }, () => ({ text: '10sc', expected: '', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const })),
      ],
    };
    const cascadeHtml = renderRepairHtml(checkPattern(cascade), 0, 'left', suggestRepair(cascade, 0, 'left'));
    expect(cascadeHtml).toContain('and 2 more affected rows shifted downstream.');
  });

  it('renders inc3 symbols, multi-marker dividers, edgeDec/singleEdge pills, and dec shift repair', () => {
    const inc3Ex = EXAMPLES.find(e => e.id === 'modern-grace-inc3')!;
    const inc3Report = checkPattern(inc3Ex.pattern);
    expect(renderDiagramHtml(inc3Ex.pattern, inc3Report.rows, null, null)).toContain('∨3');
    expect(renderPrintCardsHtml(inc3Ex.pattern, inc3Report, null)).toContain('3 sc in 1 stitch');

    const multiEx = EXAMPLES.find(e => e.id === 'multi-marker-raglan')!;
    const multiReport = checkPattern(multiEx.pattern);
    const multiDiag = renderDiagramHtml(multiEx.pattern, multiReport.rows, null, null);
    expect(multiDiag).toContain('Marker 2 lost');
    expect(multiDiag).toContain('Output gap: <strong>after 5</strong>');

    const decEx = EXAMPLES.find(e => e.id === 'dec-shift-repair')!;
    const decReport = checkPattern(decEx.pattern);
    const decRepair = suggestRepair(decEx.pattern, 0, 'left');
    expect(renderVerdictsHtml(decEx.pattern, decReport, null)).toContain('Edge decrease');
    expect(renderRepairHtml(decReport, 0, 'left', decRepair)).toContain('move dec #6–7 → #7–8');

    const singleEx = EXAMPLES.find(e => e.id === 'one-edge-asymmetric')!;
    expect(renderVerdictsHtml(singleEx.pattern, checkPattern(singleEx.pattern), null)).toContain('Single edge');

    const singlePartial = {
      width: '6',
      marker: '3',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [{ text: 'sc inc 4sc', expected: '', replacement: '', mirror: true, edge: false, singleEdge: 'left' as const, setup: 'uncounted' as const }],
    };
    const spHtml = renderRepairHtml(checkPattern(singlePartial), 0, 'right', suggestRepair(singlePartial, 0, 'right'));
    expect(spHtml).toContain('Single-edge widening alone:');
    expect(spHtml).not.toContain('Exact-edge alone:');
  });
});
