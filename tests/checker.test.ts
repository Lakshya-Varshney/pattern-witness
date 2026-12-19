import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { EXAMPLES } from '../src/core/examples';
import { MAX_ROWS, MAX_ROW_TEXT, MAX_STITCHES, emptyRow, type PatternInput } from '../src/core/model';
import { suggestRepair } from '../src/core/repair';
import { reviewedFixtures } from './fixtures/reviewed';

function pattern(overrides: Partial<PatternInput> & Pick<PatternInput, 'width' | 'rows'>): PatternInput {
  return { marker: '', direction: 'ltr', confirmTurning: true, ...overrides };
}

describe('reviewed hand-traced fixtures', () => {
  it('traces off-center marker across turn (width 7, gap 4)', () => {
    const report = checkPattern(reviewedFixtures.offCenterTurn);
    expect(report.stopped).toBeUndefined();
    expect(report.rows).toHaveLength(2);

    const [row1, row2] = report.rows;
    expect(row1.trace.outputWidth).toBe(8);
    expect(row1.trace.outputGap).toBe(5);
    expect(row1.checks.mirror.verdict).toBe('unchecked');
    expect(row1.checks.count.verdict).toBe('pass');

    expect(row2.trace.direction).toBe('rtl');
    expect(row2.trace.inputGap).toBe(5);
    expect(row2.trace.outputWidth).toBe(10);
    const incs = row2.trace.operations.filter(op => op.stitch === 'inc').map(op => op.inputs[0]);
    expect(incs).toEqual([7, 4]);
    expect(row2.checks.mirror.verdict).toBe('pass');
    expect(row2.checks.mirror.message).toBe('Increases mirror around the marker.');
  });

  it('fails mirror shaping on unmatched decrease even without expected count', () => {
    const report = checkPattern(reviewedFixtures.unmatchedDecrease);
    expect(report.stopped).toBeUndefined();
    const [row] = report.rows;
    expect(row.trace.outputWidth).toBe(11);
    expect(row.checks.count.verdict).toBe('unchecked');
    expect(row.checks.mirror.verdict).toBe('fail');
    const decFinding = row.findings.find(f => f.rule === 'mirror' && f.positions?.includes(1));
    expect(decFinding).toBeDefined();
    expect(decFinding?.positions).toEqual([1, 2]);
    expect(decFinding?.message).toContain('9–10');
  });

  it('blocks locally valid edit that breaks the next row mirror check', () => {
    const result = suggestRepair(reviewedFixtures.localEditBreaksNextRow, 0, 'left');
    expect(result.status).toBe('blocked');
    expect(result.canApply).toBe(false);
    expect(result.candidate).toBeDefined();
    const c = result.candidate!;
    expect(c.move.fromPosition).toBe(6);
    expect(c.move.toPosition).toBe(8);
    expect(c.proposedText).toBe('inc 6sc inc');
    expect(c.beforeReport.rows[0].trace.outputGap).toBe(9);
    expect(c.afterReport.rows[0].trace.outputGap).toBe(8);
    expect(c.afterReport.rows[1].trace.outputWidth).toBe(12);
    expect(c.beforeReport.rows[1].checks.mirror.verdict).toBe('pass');
    expect(c.afterReport.rows[1].checks.mirror.verdict).toBe('fail');
    expect(c.regressions[0].row).toBe(2);
    expect(c.regressions[0].rule).toBe('mirror');
    expect(result.reason).toContain('row 2');
  });

  it('blocks repair that causes downstream marker loss across three rows', () => {
    const result = suggestRepair(reviewedFixtures.downstreamMarkerLoss, 0, 'left');
    expect(result.status).toBe('blocked');
    expect(result.canApply).toBe(false);
    const c = result.candidate!;
    expect(c.move.fromPosition).toBe(5);
    expect(c.move.toPosition).toBe(8);
    expect(c.proposedText).toBe('inc 6sc inc');

    expect(c.afterReport.rows.map(r => r.trace.outputWidth)).toEqual([10, 9, 11]);
    expect(c.beforeReport.rows[0].trace.outputGap).toBe(8);
    expect(c.afterReport.rows[0].trace.outputGap).toBe(7);

    expect(c.beforeReport.rows[1].checks.mirror.verdict).toBe('fail');
    expect(c.afterReport.rows[1].checks.mirror.verdict).toBe('unavailable');
    expect(c.afterReport.rows[1].trace.lostBy?.inputs.sort((a, b) => a - b)).toEqual([7, 8]);

    expect(c.beforeReport.rows[2].checks.mirror.verdict).toBe('pass');
    expect(c.afterReport.rows[2].checks.mirror.verdict).toBe('unavailable');

    expect(c.regressions[0].row).toBe(2);
    expect(c.regressions[0].kind).toBe('loss');
    expect(result.reason).toContain('row 2');
    expect(result.reason).toContain('marker');
  });

  it('generates no candidate when local mirror and edge rules conflict', () => {
    const result = suggestRepair(reviewedFixtures.conflictingLocalRules, 0, 'left');
    expect(result.status).toBe('none');
    expect(result.canApply).toBe(false);
    expect(result.candidate).toBeUndefined();
    expect(result.partialFixes).toHaveLength(2);
    const mirrorFix = result.partialFixes.find(f => f.rule === 'mirror');
    const edgeFix = result.partialFixes.find(f => f.rule === 'edge');
    expect(mirrorFix?.fromPosition).toBe(7);
    expect(mirrorFix?.toPosition).toBe(6);
    expect(edgeFix?.fromPosition).toBe(7);
    expect(edgeFix?.toPosition).toBe(8);
    expect(result.reason).toContain('6');
    expect(result.reason).toContain('8');
  });
});

describe('worked acceptance examples and judge rule-switching experiment', () => {
  it('passes symmetric 3 & 6 and fails shifted 3 & 7 with same output count 10', () => {
    const passReport = checkPattern(reviewedFixtures.eightStitchSymmetric);
    const failReport = checkPattern(reviewedFixtures.eightStitchShifted);
    expect(passReport.rows[0].trace.outputWidth).toBe(10);
    expect(passReport.rows[0].checks.count.verdict).toBe('pass');
    expect(passReport.rows[0].checks.mirror.verdict).toBe('pass');

    expect(failReport.rows[0].trace.outputWidth).toBe(10);
    expect(failReport.rows[0].checks.count.verdict).toBe('pass');
    expect(failReport.rows[0].checks.mirror.verdict).toBe('fail');

    const repair = suggestRepair(reviewedFixtures.eightStitchShifted, 0, 'left');
    expect(repair.status).toBe('safe');
    expect(repair.canApply).toBe(true);
    expect(repair.candidate?.proposedText).toBe('2sc inc 2sc inc 2sc');
    expect(repair.candidate?.move.fromPosition).toBe(7);
    expect(repair.candidate?.move.toPosition).toBe(6);
  });

  it('tracks physical stitch positions accurately on right-to-left row', () => {
    const report = checkPattern(reviewedFixtures.eightStitchShiftedRtl);
    const incs = report.rows[0].trace.operations.filter(op => op.stitch === 'inc');
    expect(incs.map(op => ({ inst: op.instruction, pos: op.inputs[0] }))).toEqual([
      { inst: 2, pos: 7 },
      { inst: 6, pos: 3 },
    ]);
    const repair = suggestRepair(reviewedFixtures.eightStitchShiftedRtl, 0, 'left');
    expect(repair.status).toBe('safe');
    expect(repair.candidate?.move.fromInstruction).toBe(2);
    expect(repair.candidate?.move.fromPosition).toBe(7);
    expect(repair.candidate?.move.toInstruction).toBe(3);
    expect(repair.candidate?.move.toPosition).toBe(6);
    expect(repair.candidate?.proposedText).toBe('2sc inc 2sc inc 2sc');
  });

  it('switches verdict on 8-stitch judge matrix (1&8, 2&7, 1&7, 3&6)', () => {
    const cases = [
      { text: 'inc 6sc inc', mirror: 'pass', edge: 'pass' },
      { text: 'sc inc 4sc inc sc', mirror: 'pass', edge: 'fail' },
      { text: 'inc 5sc inc sc', mirror: 'fail', edge: 'fail' },
      { text: '2sc inc 2sc inc 2sc', mirror: 'pass', edge: 'fail' },
    ] as const;

    for (const c of cases) {
      const r = checkPattern(pattern({
        width: '8',
        marker: '4',
        rows: [{ ...emptyRow(), text: c.text, expected: '10', mirror: true, edge: true, setup: 'uncounted' }],
      }));
      expect(r.rows[0].trace.outputWidth).toBe(10);
      expect(r.rows[0].checks.mirror.verdict).toBe(c.mirror);
      expect(r.rows[0].checks.edge.verdict).toBe(c.edge);
    }

    // 2 & 7 with exact-edge has no single-move fix.
    const twoSeven = suggestRepair(pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: 'sc inc 4sc inc sc', expected: '10', mirror: false, edge: true, setup: 'uncounted' }],
    }), 0, 'left');
    expect(twoSeven.status).toBe('none');
    expect(twoSeven.canApply).toBe(false);

    // 1 & 7 with both rules has a safe single-move fix (7 -> 8).
    const oneSeven = suggestRepair(pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: 'inc 5sc inc sc', expected: '10', mirror: true, edge: true, setup: 'uncounted' }],
    }), 0, 'left');
    expect(oneSeven.status).toBe('safe');
    expect(oneSeven.candidate?.move.fromPosition).toBe(7);
    expect(oneSeven.candidate?.move.toPosition).toBe(8);
    expect(oneSeven.candidate?.proposedText).toBe('inc 6sc inc');
  });

  it('handles harder 6-stitch exact-edge cases and direction reversal', () => {
    const tripleInc = checkPattern(pattern({
      width: '6',
      rows: [{ ...emptyRow(), text: 'inc sc inc 2sc inc', expected: '9', edge: true, setup: 'uncounted' }],
    }));
    expect(tripleInc.rows[0].checks.edge.verdict).toBe('fail');
    expect(suggestRepair(pattern({
      width: '6',
      rows: [{ ...emptyRow(), text: 'inc sc inc 2sc inc', edge: true, setup: 'uncounted' }],
    }), 0, 'left').status).toBe('none');

    for (const [direction, text] of [['ltr', 'inc 3sc inc sc'], ['rtl', 'sc inc 3sc inc']] as const) {
      const p = pattern({
        width: '6',
        direction,
        rows: [{ ...emptyRow(), text, edge: true, setup: 'uncounted' }],
      });
      const r = suggestRepair(p, 0, 'left');
      expect(r.status).toBe('safe');
      expect(r.candidate?.move.fromPosition).toBe(5);
      expect(r.candidate?.move.toPosition).toBe(6);
      expect(r.candidate?.proposedText).toBe('inc 4sc inc');
    }
  });

  it('supports odd-width exact-edge control without a marker and rejects displaced error', () => {
    const control = checkPattern(pattern({
      width: '3',
      rows: [{ ...emptyRow(), text: 'inc sc inc', expected: '5', edge: true, setup: 'uncounted' }],
    }));
    expect(control.rows[0].checks.edge.verdict).toBe('pass');
    expect(control.rows[0].checks.count.verdict).toBe('pass');

    const bad = checkPattern(pattern({
      width: '3',
      rows: [{ ...emptyRow(), text: 'inc inc sc', expected: '5', edge: true, setup: 'uncounted' }],
    }));
    expect(bad.rows[0].trace.outputWidth).toBe(5);
    expect(bad.rows[0].checks.edge.verdict).toBe('fail');
  });

  it('distinguishes mirrored decreases control and interior mirrored decreases', () => {
    for (const text of ['dec 4sc dec', 'sc dec 2sc dec sc']) {
      const r = checkPattern(pattern({
        width: '8',
        marker: '4',
        rows: [{ ...emptyRow(), text, expected: '6', mirror: true, edge: false, setup: 'uncounted' }],
      }));
      expect(r.rows[0].checks.mirror.verdict).toBe('pass');
      expect(r.rows[0].checks.mirror.message).toBe('Decreases mirror around the marker.');
    }

    const withEdge = checkPattern(pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: 'dec 4sc dec', edge: true, setup: 'uncounted' }],
    }));
    expect(withEdge.rows[0].checks.edge.verdict).toBe('fail');
  });

  it('reports combined increases and decreases mirror verdict accurately', () => {
    const r = checkPattern(pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: 'inc dec sc sc dec inc', mirror: true, setup: 'uncounted' }],
    }));
    expect(r.rows[0].checks.mirror.verdict).toBe('pass');
    expect(r.rows[0].checks.mirror.message).toBe('Increases and decreases mirror around the marker.');
  });

  it('leaves placement unchecked on negative control row', () => {
    const r = checkPattern(pattern({
      width: '4',
      rows: [
        { ...emptyRow(), text: 'inc 3sc', expected: '5', setup: 'uncounted' },
        { ...emptyRow(), text: '4sc inc', expected: '6', setup: 'uncounted' },
      ],
    }));
    expect(r.rows[0].checks.mirror.verdict).toBe('unchecked');
    expect(r.rows[0].checks.edge.verdict).toBe('unchecked');
    expect(r.rows[0].checks.count.verdict).toBe('pass');
    expect(r.rows[1].checks.count.verdict).toBe('pass');
  });
});

describe('marker loss and replacement', () => {
  it('requires replacement marker after decrease consumes gap and resumes checking after', () => {
    const lossExample = EXAMPLES.find(e => e.id === 'marker-loss-and-replace')!;
    const r = checkPattern(lossExample.pattern);
    expect(r.stopped).toBeUndefined();
    expect(r.rows[0].trace.lostBy?.inputs).toEqual([4, 5]);
    expect(r.rows[0].checks.mirror.verdict).toBe('unavailable');
    expect(r.rows[0].findings.some(f => f.code === 'marker-loss')).toBe(true);

    expect(r.rows[1].trace.inputGap).toBeNull();
    expect(r.rows[1].checks.mirror.verdict).toBe('unavailable');
    expect(r.rows[1].checks.edge.verdict).toBe('pass');
    expect(r.rows[1].checks.count.verdict).toBe('pass');

    expect(r.rows[2].trace.inputGap).toBe(4);
    expect(r.rows[2].checks.mirror.verdict).toBe('pass');
  });

  it('handles preserve right side on mirror repair', () => {
    const r = suggestRepair(reviewedFixtures.eightStitchShifted, 0, 'right');
    expect(r.status).toBe('safe');
    expect(r.candidate?.move.fromPosition).toBe(3);
    expect(r.candidate?.move.toPosition).toBe(2);
    expect(r.candidate?.proposedText).toBe('sc inc 4sc inc sc');
  });
});

describe('empty, malformed, oversized, and ambiguous inputs', () => {
  it('stops when turning chain is unconfirmed, counted, or unknown', () => {
    const unconfirmed = checkPattern(pattern({
      width: '4',
      confirmTurning: false,
      rows: [{ ...emptyRow(), text: '4sc' }],
    }));
    expect(unconfirmed.stopped?.code).toBe('turning');

    for (const setup of ['counted', 'unknown'] as const) {
      const r = checkPattern(pattern({
        width: '4',
        rows: [{ ...emptyRow(), text: '4sc', setup }],
      }));
      expect(r.stopped?.code).toBe('row-turning');
      expect(r.stopped?.row).toBe(1);
    }
  });

  it('rejects empty row, missing rows, and invalid foundation width', () => {
    expect(checkPattern(pattern({ width: '4', rows: [] })).stopped?.code).toBe('missing-rows');
    expect(checkPattern(pattern({ width: '4', rows: [{ ...emptyRow(), text: '   ' }] })).stopped?.code).toBe('empty-row');
    for (const width of ['', '0', '-1', '04', '201', '4.5', '1e1', '99999999999']) {
      expect(checkPattern(pattern({ width, rows: [{ ...emptyRow(), text: '4sc' }] })).stopped?.code).toBe('width');
    }
  });

  it('rejects invalid foundation and replacement markers', () => {
    for (const marker of ['0', '4', '5', '-2', '02', 'abc']) {
      expect(checkPattern(pattern({ width: '4', marker, rows: [{ ...emptyRow(), text: '4sc' }] })).stopped?.code).toBe('marker');
    }
    expect(checkPattern(pattern({ width: '1', marker: '1', rows: [{ ...emptyRow(), text: 'sc' }] })).stopped?.code).toBe('marker');
    expect(checkPattern(pattern({
      width: '4',
      rows: [{ ...emptyRow(), text: '4sc', replacement: '4' }],
    })).stopped?.code).toBe('replacement');
  });

  it('rejects unknown tokens, zero/leading-zero/huge repeats, and oversized row text', () => {
    const badTokens: [string, string][] = [
      ['2sc dc 5sc', 'token'],
      ['0sc', 'repeat'],
      ['01sc', 'repeat'],
      ['201sc', 'repeat'],
      ['999999999999sc', 'repeat'],
      ['SC', 'token'],
      ['sc,', 'token'],
      ['2 sc', 'token'],
    ];
    for (const [text, expectedCode] of badTokens) {
      const r = checkPattern(pattern({ width: '8', rows: [{ ...emptyRow(), text }] }));
      expect(r.stopped?.code, `Expected ${expectedCode} for "${text}"`).toBe(expectedCode);
    }

    const hugeText = 'sc '.repeat(Math.ceil(MAX_ROW_TEXT / 2));
    expect(checkPattern(pattern({ width: '8', rows: [{ ...emptyRow(), text: hugeText }] })).stopped?.code).toBe('row-length');
  });

  it('enforces max row count and max stitch width limits', () => {
    const hundredRows = Array.from({ length: MAX_ROWS }, () => ({ ...emptyRow(), text: 'sc' }));
    expect(checkPattern(pattern({ width: '1', rows: hundredRows })).stopped).toBeUndefined();

    const tooManyRows = [...hundredRows, { ...emptyRow(), text: 'sc' }];
    expect(checkPattern(pattern({ width: '1', rows: tooManyRows })).stopped?.code).toBe('row-limit');

    const maxRow = checkPattern(pattern({
      width: String(MAX_STITCHES),
      rows: [{ ...emptyRow(), text: `${MAX_STITCHES}sc`, expected: String(MAX_STITCHES) }],
    }));
    expect(maxRow.stopped).toBeUndefined();
    expect(maxRow.rows[0].checks.count.verdict).toBe('pass');

    const overMaxProduced = checkPattern(pattern({
      width: String(MAX_STITCHES),
      rows: [{ ...emptyRow(), text: `${MAX_STITCHES - 1}sc inc` }],
    }));
    expect(overMaxProduced.stopped?.code).toBe('row-width');
  });

  it('rejects over-consumed and under-consumed rows with source locations', () => {
    const over = checkPattern(pattern({
      width: '4',
      rows: [{ ...emptyRow(), text: '3sc dec' }],
    }));
    expect(over.stopped?.code).toBe('over-consumed');
    expect(over.stopped?.source?.token).toBe('dec');

    const under = checkPattern(pattern({
      width: '4',
      rows: [{ ...emptyRow(), text: '2sc' }],
    }));
    expect(under.stopped?.code).toBe('under-consumed');
    expect(under.stopped?.positions).toEqual([3, 4]);
  });

  it('requires two distinct edges on width-1 input', () => {
    const r = checkPattern(pattern({
      width: '1',
      rows: [{ ...emptyRow(), text: 'inc', expected: '2', edge: true, setup: 'uncounted' }],
    }));
    expect(r.rows[0].checks.edge.verdict).toBe('fail');
    expect(r.rows[0].findings[0].code).toBe('distinct-edges');
  });

  it('rejects Unicode BOM, NBSP, ZWSP, and prototype-pollution tokens cleanly', () => {
    for (const text of ['sc\uFEFFinc', 'sc\u00A0inc', '\u200B4sc', '__proto__', 'constructor', 'toString', '２sc']) {
      const r = checkPattern(pattern({ width: '8', rows: [{ ...emptyRow(), text }] }));
      expect(r.stopped?.code, `Expected token rejection for ${JSON.stringify(text)}`).toBe('token');
    }
    const zwsp = checkPattern(pattern({ width: '8', rows: [{ ...emptyRow(), text: '\u200B4sc' }] }));
    expect(zwsp.stopped?.message).toContain('U+200B');

    const bidi = checkPattern(pattern({ width: '8', rows: [{ ...emptyRow(), text: '\u202E4sc\u2060\u034F' }] }));
    expect(bidi.stopped?.message).toContain('U+202E');
    expect(bidi.stopped?.message).toContain('U+2060');
    expect(bidi.stopped?.message).toContain('U+034F');

    const nnbsp = checkPattern(pattern({ width: '8', rows: [{ ...emptyRow(), text: '2sc\u202F2sc' }] }));
    expect(nnbsp.stopped?.message).toContain('U+202F');

    for (const width of ['\uFEFF4', '\u00A04\u00A0', '+4']) {
      const r = checkPattern(pattern({ width, rows: [{ ...emptyRow(), text: '4sc' }] }));
      expect(r.stopped?.code).toBe('width');
    }
  });
});

describe('judge-discovered edge cases and repair regressions', () => {
  it('blocks repair when an already-failing downstream row gains new fail findings', () => {
    const p = pattern({
      width: '8',
      marker: '7',
      rows: [
        { ...emptyRow(), text: 'inc 4sc inc 2sc', edge: true, setup: 'uncounted' },
        { ...emptyRow(), text: 'inc inc 2sc inc 5sc', mirror: true, setup: 'uncounted' },
      ],
    });
    const res = suggestRepair(p, 0, 'left');
    expect(res.status).toBe('blocked');
    expect(res.canApply).toBe(false);
    expect(res.candidate?.beforeReport.rows[1].checks.mirror.verdict).toBe('fail');
    expect(res.candidate?.afterReport.rows[1].checks.mirror.verdict).toBe('fail');
    expect(res.candidate?.newDownstreamFindings.length).toBeGreaterThanOrEqual(2);
    expect(res.candidate?.regressions.length).toBeGreaterThanOrEqual(2);
    expect(res.reason).toContain('row 2');
  });

  it('reports count mismatch directly instead of contradictory conflict message on repair', () => {
    const p = pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: 'inc 5sc inc sc', expected: '9', mirror: true, edge: true, setup: 'uncounted' }],
    });
    const res = suggestRepair(p, 0, 'left');
    expect(res.status).toBe('none');
    expect(res.canApply).toBe(false);
    expect(res.reason).toContain('Expected 9');
    expect(res.reason).not.toContain('satisfies mirror shaping; moving increase');
    expect(res.partialFixes).toHaveLength(0);
  });

  it('explains single partial fix accurately when both mirror and edge are enabled', () => {
    const p = pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: 'sc inc 3sc inc 2sc', mirror: true, edge: true, setup: 'uncounted' }],
    });
    const res = suggestRepair(p, 0, 'left');
    expect(res.status).toBe('none');
    expect(res.partialFixes).toHaveLength(1);
    expect(res.reason).toContain('alone');

    // When the other rule already passes, report that the move breaks it.
    const breaksMirror = suggestRepair(pattern({
      width: '4',
      marker: '1',
      direction: 'rtl',
      rows: [{ ...emptyRow(), text: 'sc sc 2inc', mirror: true, edge: true, setup: 'uncounted' }],
    }), 0, 'left');
    expect(breaksMirror.status).toBe('none');
    expect(breaksMirror.reason).toContain('breaks mirror shaping (which currently passes)');

    const breaksEdge = suggestRepair(pattern({
      width: '5',
      marker: '2',
      direction: 'rtl',
      rows: [{ ...emptyRow(), text: 'inc sc sc sc inc', mirror: true, edge: true, setup: 'uncounted' }],
    }), 0, 'left');
    expect(breaksEdge.status).toBe('none');
    expect(breaksEdge.reason).toContain('breaks exact-edge widening (which currently passes)');
  });

  it('notes independent exact-edge option when mirror is unavailable after marker loss', () => {
    const p = pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: '3sc dec 3sc', mirror: true, edge: true, setup: 'uncounted' }],
    });
    const res = suggestRepair(p, 0, 'left');
    expect(res.status).toBe('unavailable');
    expect(res.reason).toContain('Exact-edge widening');
  });

  it('updates lostAt when a replacement marker is immediately consumed by a decrease on the same row', () => {
    const p = pattern({
      width: '6',
      marker: '3',
      rows: [
        { ...emptyRow(), text: '2sc dec 2sc', mirror: true, setup: 'uncounted' },
        { ...emptyRow(), text: '2sc dec sc', replacement: '2', mirror: true, setup: 'uncounted' },
      ],
    });
    const r = checkPattern(p);
    expect(r.rows[0].checks.mirror.verdict).toBe('unavailable');
    expect(r.rows[0].checks.mirror.message).toContain('row 1');
    expect(r.rows[1].checks.mirror.verdict).toBe('unavailable');
    expect(r.rows[1].checks.mirror.message).toContain('row 2');
  });

  it('handles width-2 mirror and exact-edge combinations', () => {
    const bothPass = checkPattern(pattern({
      width: '2',
      marker: '1',
      rows: [{ ...emptyRow(), text: 'inc inc', expected: '4', mirror: true, edge: true, setup: 'uncounted' }],
    }));
    expect(bothPass.rows[0].checks.mirror.verdict).toBe('pass');
    expect(bothPass.rows[0].checks.edge.verdict).toBe('pass');

    const decLoss = checkPattern(pattern({
      width: '2',
      marker: '1',
      rows: [{ ...emptyRow(), text: 'dec', mirror: true, edge: true, setup: 'uncounted' }],
    }));
    expect(decLoss.rows[0].checks.mirror.verdict).toBe('unavailable');
    expect(decLoss.rows[0].checks.edge.verdict).toBe('fail');
  });
});

describe('extended rules, inc3, decrease shift repair, and multiple markers', () => {
  it('verifies exact-edge narrowing (edgeDec) separately from mirrored decreases', () => {
    const control = checkPattern(pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: 'dec 4sc dec', expected: '6', mirror: true, edgeDec: true, setup: 'uncounted' }],
    }));
    expect(control.rows[0].checks.mirror.verdict).toBe('pass');
    expect(control.rows[0].checks.edgeDec.verdict).toBe('pass');

    const inward = checkPattern(pattern({
      width: '8',
      marker: '4',
      rows: [{ ...emptyRow(), text: 'sc dec 2sc dec sc', expected: '6', mirror: true, edgeDec: true, setup: 'uncounted' }],
    }));
    expect(inward.rows[0].checks.mirror.verdict).toBe('pass');
    expect(inward.rows[0].checks.edgeDec.verdict).toBe('fail');

    const tooNarrow = checkPattern(pattern({
      width: '3',
      rows: [{ ...emptyRow(), text: 'dec sc', edgeDec: true, setup: 'uncounted' }],
    }));
    expect(tooNarrow.rows[0].checks.edgeDec.verdict).toBe('fail');
    expect(tooNarrow.rows[0].findings[0].code).toBe('distinct-edge-decreases');
  });

  it('tracks single-edge asymmetric shaping across alternating turns', () => {
    const leftEdge = checkPattern(pattern({
      width: '4',
      direction: 'ltr',
      rows: [
        { ...emptyRow(), text: 'inc 3sc', expected: '5', singleEdge: 'left', setup: 'uncounted' },
        { ...emptyRow(), text: '4sc inc', expected: '6', singleEdge: 'left', setup: 'uncounted' },
        { ...emptyRow(), text: 'inc 5sc', expected: '7', singleEdge: 'left', setup: 'uncounted' },
      ],
    }));
    expect(leftEdge.rows.map(r => r.checks.singleEdge.verdict)).toEqual(['pass', 'pass', 'pass']);

    const wrongTurn = checkPattern(pattern({
      width: '4',
      direction: 'ltr',
      rows: [
        { ...emptyRow(), text: 'inc 3sc', singleEdge: 'left', setup: 'uncounted' },
        { ...emptyRow(), text: 'inc 4sc', singleEdge: 'left', setup: 'uncounted' },
      ],
    }));
    expect(wrongTurn.rows[1].checks.singleEdge.verdict).toBe('fail');

    // Single-edge repair moves the increase to the right physical edge.
    const repaired = suggestRepair(pattern({
      width: '5',
      rows: [{ ...emptyRow(), text: '2sc inc 2sc', singleEdge: 'right', setup: 'uncounted' }],
    }), 0, 'left');
    expect(repaired.status).toBe('safe');
    expect(repaired.candidate?.proposedText).toBe('4sc inc');
  });

  it('supports inc3 (3-in-1 increase) and mirrors it only against inc3', () => {
    const mgRow2 = checkPattern(pattern({
      width: '1',
      rows: [{ ...emptyRow(), text: 'inc3', expected: '3', setup: 'uncounted' }],
    }));
    expect(mgRow2.rows[0].trace.outputWidth).toBe(3);
    expect(mgRow2.rows[0].checks.count.verdict).toBe('pass');

    const mirroredInc3 = checkPattern(pattern({
      width: '4',
      marker: '2',
      rows: [{ ...emptyRow(), text: 'inc3 2sc inc3', expected: '8', mirror: true, edge: true, setup: 'uncounted' }],
    }));
    expect(mirroredInc3.rows[0].checks.mirror.verdict).toBe('pass');
    expect(mirroredInc3.rows[0].checks.edge.verdict).toBe('fail');

    const mismatched = checkPattern(pattern({
      width: '4',
      marker: '2',
      rows: [{ ...emptyRow(), text: 'inc3 2sc inc', mirror: true, setup: 'uncounted' }],
    }));
    expect(mismatched.rows[0].checks.mirror.verdict).toBe('fail');
    expect(mismatched.rows[0].findings[0].message).toContain('inc3');
  });

  it('repairs misplaced decreases via single dec shift for edgeDec and mirror', () => {
    const edgeDecFix = suggestRepair(pattern({
      width: '8',
      rows: [{ ...emptyRow(), text: 'dec 3sc dec sc', expected: '6', edgeDec: true, setup: 'uncounted' }],
    }), 0, 'left');
    expect(edgeDecFix.status).toBe('safe');
    expect(edgeDecFix.canApply).toBe(true);
    expect(edgeDecFix.candidate?.move.kind).toBe('dec');
    expect(edgeDecFix.candidate?.move.fromPosition).toBe(6);
    expect(edgeDecFix.candidate?.move.toPosition).toBe(7);
    expect(edgeDecFix.candidate?.proposedText).toBe('dec 4sc dec');

    const mirrorDecFix = suggestRepair(pattern({
      width: '10',
      marker: '5',
      rows: [{ ...emptyRow(), text: 'sc dec 5sc dec', mirror: true, setup: 'uncounted' }],
    }), 0, 'right');
    expect(mirrorDecFix.status).toBe('safe');
    expect(mirrorDecFix.candidate?.move.kind).toBe('dec');
    expect(mirrorDecFix.candidate?.proposedText).toBe('dec 6sc dec');

    // Verify decrease shift works cleanly on RTL rows as well.
    const rtlEdgeDec = suggestRepair(pattern({
      width: '8',
      direction: 'rtl',
      rows: [{ ...emptyRow(), text: 'sc dec 3sc dec', edgeDec: true, setup: 'uncounted' }],
    }), 0, 'left');
    expect(rtlEdgeDec.status).toBe('safe');
    expect(rtlEdgeDec.candidate?.proposedText).toBe('dec 4sc dec');
  });

  it('tracks multiple simultaneous markers and loses only the spanned marker', () => {
    const multi = checkPattern(pattern({
      width: '8',
      marker: '2, 6',
      rows: [{ ...emptyRow(), text: 'sc dec 5sc', expected: '7', setup: 'uncounted' }],
    }));
    expect(multi.stopped).toBeUndefined();
    expect(multi.rows[0].trace.inputGaps).toEqual([2, 6]);
    expect(multi.rows[0].trace.lostGaps.map(l => l.gap)).toEqual([2]);
    expect(multi.rows[0].trace.outputGaps).toEqual([5]);
    expect(multi.rows[0].findings).toHaveLength(1);
    expect(multi.rows[0].findings[0].message).toContain('marker after stitch 2');

    for (const badMarker of ['2, 2', '2, ', '2, 8', '0, 4']) {
      expect(checkPattern(pattern({ width: '8', marker: badMarker, rows: [{ ...emptyRow(), text: '8sc' }] })).stopped?.code).toBe('marker');
    }
  });

  it('does not promote a surviving secondary marker to mirror axis after primary marker loss', () => {
    const r = checkPattern(pattern({
      width: '10',
      marker: '2, 6',
      rows: [
        { ...emptyRow(), text: 'sc dec 7sc', mirror: true, setup: 'uncounted' },
        { ...emptyRow(), text: '2sc inc 3sc inc 2sc', mirror: true, setup: 'uncounted' },
      ],
    }));
    expect(r.rows[0].checks.mirror.verdict).toBe('unavailable');
    expect(r.rows[0].trace.outputGaps).toEqual([5]);
    expect(r.rows[1].trace.inputGaps).toEqual([5]);
    expect(r.rows[1].trace.inputGap).toBeNull();
    expect(r.rows[1].checks.mirror.verdict).toBe('unavailable');
    expect(r.rows[1].checks.mirror.message).toContain('row 1');
  });

  it('reports secondary marker shifts and blocks dec shifts that consume a marker on the target row', () => {
    const secondaryShift = suggestRepair(pattern({
      width: '10',
      marker: '2, 8',
      rows: [
        { ...emptyRow(), text: 'inc 4sc inc 4sc', edge: true, setup: 'uncounted' },
        { ...emptyRow(), text: '12sc', mirror: true, setup: 'uncounted' },
      ],
    }), 0, 'left');
    expect(secondaryShift.candidate?.markerChanges.length).toBeGreaterThanOrEqual(1);
    expect(secondaryShift.candidate?.markerChanges.some(mc => mc.row === 1 && mc.label === '3,10 → 3,9')).toBe(true);

    const targetLoss = suggestRepair(pattern({
      width: '8',
      marker: '5, 7',
      rows: [{ ...emptyRow(), text: 'dec 3sc dec sc', edgeDec: true, setup: 'uncounted' }],
    }), 0, 'left');
    expect(targetLoss.status).toBe('blocked');
    expect(targetLoss.canApply).toBe(false);
    expect(targetLoss.candidate?.regressions.some(reg => reg.row === 1 && reg.kind === 'loss')).toBe(true);
  });

  it('labels singleEdge partial fixes accurately instead of exact-edge widening', () => {
    const res = suggestRepair(pattern({
      width: '5',
      marker: '2',
      rows: [{ ...emptyRow(), text: '3sc inc sc', expected: '6', mirror: true, edge: true, singleEdge: 'right', setup: 'uncounted' }],
    }), 0, 'left');
    expect(res.status).toBe('none');
    expect(res.partialFixes.some(pf => pf.rule === 'singleEdge')).toBe(true);
    expect(res.reason).toContain('single-edge widening');
    expect(res.reason).not.toContain('fixes exact-edge widening');
  });

  it('blocks a repair that changes which marker a downstream decrease consumes', () => {
    const res = suggestRepair(pattern({
      width: '8',
      marker: '6, 7',
      rows: [
        { ...emptyRow(), text: 'inc 3sc inc 3sc', edge: true, expected: '10' },
        { ...emptyRow(), text: 'sc dec 7sc', expected: '9' },
      ],
    }), 0, 'left');

    expect(res.status).toBe('blocked');
    expect(res.canApply).toBe(false);
    const candidate = res.candidate!;
    expect(candidate.beforeReport.rows[1].trace.inputGaps).toEqual([8, 9]);
    expect(candidate.afterReport.rows[1].trace.inputGaps).toEqual([7, 8]);
    expect(candidate.beforeReport.rows[1].findings[0].markerOrigin).toEqual({ row: 0, gap: 6 });
    expect(candidate.afterReport.rows[1].findings[0].markerOrigin).toEqual({ row: 0, gap: 7 });
    expect(candidate.regressions[0]).toMatchObject({ row: 2, kind: 'loss', positions: [9, 8] });
    expect(res.reason).toContain('placed after stitch 7 on the foundation');
  });
});
