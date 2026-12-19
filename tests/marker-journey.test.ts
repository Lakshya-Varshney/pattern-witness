import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { EXAMPLES, clonePattern } from '../src/core/examples';
import { traceMarkerJourneys } from '../src/core/marker-journey';
import { renderMarkerJourneyHtml } from '../src/ui/marker-journey';

describe('marker journey provenance', () => {
  it('traces manual-edit marker loss directly to the consuming 2dec repeat and stitches 7–8', () => {
    const edited = clonePattern(EXAMPLES.find(ex => ex.id === 'baseline-manual-edit')!.pattern);
    edited.rows[0].text = 'sc inc 5sc inc';
    const journeys = traceMarkerJourneys(edited, checkPattern(edited));
    expect(journeys).toHaveLength(1);
    expect(journeys[0]).toMatchObject({
      originRow: 0,
      originGap: 6,
      outcome: 'consumed',
      endNote: 'Consumed at row 2.',
    });
    expect(journeys[0].steps).toMatchObject([
      { row: 1, direction: 'ltr', inputGap: 6, outputGap: 7, status: 'survived' },
      {
        row: 2,
        direction: 'rtl',
        inputGap: 7,
        outputGap: null,
        status: 'consumed',
        lostBy: { instruction: 2, repeatIndex: 2, repeatCount: 2, source: { token: '2dec' }, inputs: [8, 7] },
      },
    ]);
    const html = renderMarkerJourneyHtml(journeys, journeys[0].id);
    expect(html).toContain('Consumed by dec');
    expect(html).toContain('2dec');
    expect(html).toContain('instr #2, #2 of 2');
    expect(html).toContain('physical 7–8');
  });

  it('tracks replacement at the same numeric gap as a separate placement', () => {
    const replaced = clonePattern(EXAMPLES.find(ex => ex.id === 'marker-loss-and-replace')!.pattern);
    const journeys = traceMarkerJourneys(replaced, checkPattern(replaced));
    expect(journeys).toHaveLength(2);
    expect(journeys[0]).toMatchObject({ id: 'r0:g4', originRow: 0, originGap: 4, outcome: 'consumed' });
    expect(journeys[1]).toMatchObject({ id: 'r3:g4', originRow: 3, originGap: 4, outcome: 'active' });
    expect(journeys[1].endNote).toBe('No more traced rows follow this marker.');

    // Replacing a still-surviving marker at the exact same gap 4 also creates two distinct placements.
    const activeReplace = {
      width: '8',
      marker: '4',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: '8sc', expected: '', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const },
        { text: '8sc', expected: '', replacement: '4', mirror: false, edge: false, setup: 'uncounted' as const },
      ],
    };
    const two = traceMarkerJourneys(activeReplace, checkPattern(activeReplace));
    expect(two).toHaveLength(2);
    expect(two[0]).toMatchObject({ outcome: 'replaced', replacedAtRow: 2 });
    expect(two[0].endNote).toContain('Replaced before row 2');
    expect(two[1]).toMatchObject({ originRow: 2, originGap: 4, outcome: 'active' });
    expect(two[1].endNote).toBe('No more traced rows follow this marker.');
  });

  it('distinguishes which marker was consumed and which survived in multi-marker rows', () => {
    const multi = clonePattern(EXAMPLES.find(ex => ex.id === 'multi-marker-raglan')!.pattern);
    const journeys = traceMarkerJourneys(multi, checkPattern(multi));
    expect(journeys).toHaveLength(2);
    expect(journeys[0]).toMatchObject({ originGap: 2, outcome: 'consumed' });
    expect(journeys[0].steps[0]).toMatchObject({ inputGap: 2, outputGap: null, status: 'consumed' });
    expect(journeys[1]).toMatchObject({ originGap: 6, outcome: 'active' });
    expect(journeys[1].steps[0]).toMatchObject({ inputGap: 6, outputGap: 5, status: 'survived' });
    expect(journeys[1].endNote).toBe('No more traced rows follow this marker.');
  });
});
