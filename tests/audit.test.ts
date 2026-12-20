import { describe, expect, it } from 'vitest';
import { analyzeCadence } from '../src/core/cadence';
import { checkPattern } from '../src/core/check';
import { buildRowAudit, formatNormalizedRow } from '../src/core/op-audit';
import { renderOpAuditHtml } from '../src/ui/op-audit';

describe('detailed operation audit and repeat normalization', () => {
  it('audits every operation with spans, zones, marker distances, reflected partners, and canonical repeats', () => {
    const pattern = {
      width: '8',
      marker: '4',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [{ text: 'sc inc sc sc sc sc inc sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const }],
    };
    const row = checkPattern(pattern).rows[0];
    expect(formatNormalizedRow(row)).toBe('sc inc 4sc inc sc');

    const audit = buildRowAudit(row);
    expect(audit.normalizedText).toBe('sc inc 4sc inc sc');
    expect(audit.operations[1]).toMatchObject({
      instruction: 2,
      stitch: 'inc',
      token: 'inc',
      charStart: 4,
      charEnd: 6,
      inputs: [2],
      outputs: [2, 3],
      zone: 'interior',
      markerDistance: 3,
      reflectedPartner: [7],
      partnerStatus: 'match',
    });

    const html = renderOpAuditHtml(pattern, [row], 0, 'shaping');
    expect(html).toContain('Normalize repeats');
    expect(html).toContain('sc inc 4sc inc sc');
    expect(html).toContain('7 (match)');
    expect(html).toContain('data-action="select-cell"');
  });

  it('tracks multi-row cadence, plain runs, uniform spacing, and stacked shaping notes', () => {
    const pattern = {
      width: '6',
      marker: '3',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: 'inc 4sc inc', expected: '8', replacement: '', mirror: true, edge: true, setup: 'uncounted' as const },
        { text: '8sc', expected: '8', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const },
        { text: '8sc', expected: '8', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const },
        { text: 'sc inc 4sc inc sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const },
      ],
    };
    const cadence = analyzeCadence(checkPattern(pattern).rows)!;
    expect(cadence.widths).toEqual([6, 8, 8, 8, 10]);
    expect(cadence.netDelta).toBe(4);
    expect(cadence.shapingRows).toBe(2);
    expect(cadence.plainRows).toBe(2);
    expect(cadence.plainRuns).toEqual([{ fromRow: 2, toRow: 3, length: 2 }]);
    expect(cadence.spacings).toContainEqual({ row: 1, intervals: [0, 4, 0], uniformInterior: false });

    const stackedPat = {
      width: '4',
      marker: '',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: 'inc 3sc', expected: '5', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const },
        { text: '3sc inc sc', expected: '6', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const },
      ],
    };
    const stacked = analyzeCadence(checkPattern(stackedPat).rows)!;
    expect(stacked.stacked).toEqual([
      { row: 2, position: 2, stitch: 'inc', previousRow: 1, previousStitch: 'inc' },
    ]);
  });

  it('does not imply a reflected partner for a plain stitch outside the marker span', () => {
    const pattern = {
      width: '8',
      marker: '2',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [{ text: '8sc', expected: '8', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const }],
    };
    const row = checkPattern(pattern).rows[0];
    expect(row.checks.mirror.verdict).toBe('pass');
    expect(buildRowAudit(row).operations[7]).toMatchObject({
      inputs: [8], markerDistance: 6, reflectedPartner: null, partnerStatus: 'n/a',
    });
    expect(renderOpAuditHtml(pattern, [row], 0, 'all')).not.toContain('-3 (sc)');
  });
});
